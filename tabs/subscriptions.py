"""Onglet « Abonnements » : vue d'ensemble & échéancier, simulateur d'économies et gestion de la détection."""
from __future__ import annotations

import pandas as pd
import streamlit as st

import charts
import colors
import config
import recurrence
import storage
from tabs._ui import _selected_cell, csv_download, kpi, month_label, navigate_to_category, need_data, show_table

SUB_SECTIONS = ["Vue d'ensemble & Échéancier", "Simulateur d'économies", "Gérer la détection"]


def _ops_for_clusters(exp_all: pd.DataFrame, clusters: pd.Series) -> pd.DataFrame:
    """Dernière opération connue pour chaque `cluster` fourni."""
    latest = exp_all.sort_values("date").groupby("cluster").tail(1).set_index("cluster")
    return latest.reindex(clusters).reset_index()


def _ops_for_norms(exp_all: pd.DataFrame, norms: pd.Index | pd.Series) -> pd.DataFrame:
    """Dernière opération connue (en privilégiant les opérations récurrentes) pour chaque `norm` fourni."""
    latest = exp_all.sort_values(["recurrent", "date"], kind="stable").groupby("norm").tail(1).set_index("norm")
    return latest.reindex(norms).reset_index()


def _reference_month(ctx) -> str:
    """Mois de référence pour l'échéancier : dernier mois de la période sélectionnée."""
    if ctx.months:
        return str(ctx.months[-1])
    if ctx.all_months:
        return str(ctx.all_months[-1])
    return str(ctx.exp_all["month"].max())


def _render_increases_banner(ctx) -> None:
    """Menu déroulant compact (fermé par défaut) si des hausses de tarif sont détectées."""
    inc = recurrence.price_increases(ctx.exp_all, ctx.tol_pct)
    if inc.empty:
        return
    names = ", ".join(inc["Libellé"].head(3).tolist())
    if len(inc) > 3:
        names += "…"
    with st.expander(f"⚠️ {len(inc)} hausse(s) de tarif détectée(s) ({names})", expanded=False):
        rows = []
        for r in inc.itertuples(index=False):
            match = ctx.exp_all[(ctx.exp_all["date"] == r.Date) & (ctx.exp_all["label"] == r.Libellé)]
            if match.empty:
                match = ctx.exp_all[ctx.exp_all["label"] == r.Libellé]
            rows.append(match.iloc[-1])
        inc_ops = pd.DataFrame(rows).reset_index(drop=True) if rows else None
        show_table(
            inc, ctx.private,
            money=("Ancien montant", "Nouveau montant"),
            pct=("Hausse (%)",),
            dates=("Date",),
            ops=inc_ops, ctx=ctx, key="sub_increases_top",
        )


def _render_calendar_and_kpis(ctx, enriched: pd.DataFrame, ref_month: str) -> None:
    """KPIs de pilotage et échéancier visuel du mois (du 1er au 31)."""
    active = enriched[enriched["Actif"]]
    paid = enriched[enriched["cal_state"] == "Prélevé"]
    pending = active[active["cal_state"] == "À venir"]

    annual_total = float(active["Coût annuel"].sum())
    paid_total = float(paid["Montant"].sum())
    pending_total = float(pending["Montant"].sum())
    m_lbl = month_label(ref_month)

    c1, c2, c3, c4 = st.columns(4)
    kpi(
        c1,
        "Charge mensuelle récurrente",
        config.fmt_amount(annual_total / 12, ctx.private),
        f"{len(active)} abonnement(s) actif(s)",
    )
    kpi(
        c2,
        "Projection annuelle",
        config.fmt_amount(annual_total, ctx.private),
        help="Coût annuel cumulé des abonnements encore actifs",
    )
    kpi(
        c3,
        f"Déjà prélevé ({m_lbl})",
        config.fmt_amount(paid_total, ctx.private),
        f"{len(paid)} prélèvement(s) passé(s)",
    )
    kpi(
        c4,
        f"Reste à prélever ({m_lbl})",
        config.fmt_amount(pending_total, ctx.private),
        f"{len(pending)} attendu(s) d'ici la fin du mois" if len(pending) else "Tout est prélevé ✅",
    )

    month_start = pd.Timestamp(f"{ref_month}-01")
    days_in_month = (month_start + pd.offsets.MonthEnd(0)).day
    cutoff_day = None
    if not ctx.coverage.empty and ref_month == str(ctx.coverage.iloc[-1]["month"]):
        last_row = ctx.coverage.iloc[-1]
        if bool(last_row["partial_end"]):
            cutoff_day = int(pd.Timestamp(last_row["last"]).day)

    has_cal = enriched["cal_state"].isin(["Prélevé", "À venir"]).any()
    if has_cal:
        st.plotly_chart(
            charts.subscription_calendar(enriched, days_in_month, m_lbl, cutoff_day, ctx.private),
            width="stretch",
        )


def _render_main_table(ctx, enriched: pd.DataFrame) -> None:
    """Tableau principal épuré et enrichi (sans colonnes techniques ni accordéons redondants)."""
    c_title, c_chk = st.columns([2.5, 1.5], vertical_alignment="center")
    c_title.subheader("Abonnements et prélèvements réguliers")
    show_ended = c_chk.checkbox(
        "Afficher aussi les abonnements terminés / anciens tarifs",
        key="show_ended",
    )

    shown = (enriched if show_ended else enriched[enriched["Actif"]]).reset_index(drop=True)
    if shown.empty:
        st.info("Aucun abonnement actif à afficher.")
        return

    display_df = pd.DataFrame({
        "Libellé": shown["Libellé"],
        "Catégorie": shown["Catégorie"],
        "Sous-catégorie": shown["Sous-catégorie"],
        "Fréquence": shown["Fréquence"],
        "Jour habituel": shown["Jour habituel"],
        "Statut du mois": shown["Statut du mois"],
        "Prochaine date": shown["Prochaine date"].dt.date,
        "Montant": shown["Montant"],
        "Coût annuel": shown["Coût annuel"],
        "Évolution": shown["Évolution"],
    })
    sub_ops = _ops_for_clusters(ctx.exp_all, shown["cluster"])
    show_table(
        display_df,
        ctx.private,
        money=("Montant", "Coût annuel"),
        dates=("Prochaine date",),
        categories=("Catégorie",),
        ops=sub_ops,
        ctx=ctx,
        key=f"subs_main_{int(show_ended)}",
    )
    csv_download(display_df, "Exporter les abonnements en CSV", "abonnements.csv", "dl_subs")


def _render_by_category(ctx, enriched: pd.DataFrame) -> None:
    """Répartition des abonnements actifs par catégorie (graphique cliquable + tableau)."""
    active = enriched[enriched["Actif"]]
    if active.empty:
        return
    st.subheader("Répartition par catégorie")
    by_cat = (
        active.groupby("Catégorie")
        .agg(
            Abonnements=("Libellé", "size"),
            Total=("Coût annuel", "sum"),
        )
        .sort_values("Total", ascending=False)
        .reset_index()
    )
    total_annual = float(by_cat["Total"].sum())
    by_cat["Mensuel équiv."] = by_cat["Total"] / 12.0
    by_cat["Part (%)"] = by_cat["Total"] / total_annual * 100 if total_annual else 0.0

    left, right = st.columns([1.2, 1.3], gap="large")
    with left:
        reset_id = st.session_state.get("_tx_table_reset", 0)
        chart_event = st.plotly_chart(
            charts.bar_categories(by_cat, ctx.private),
            width="stretch",
            key=f"sub_bar_cat_{reset_id}",
            on_select="rerun",
            selection_mode="points",
        )
        st.caption("💡 Cliquez sur une barre pour ouvrir le détail de la catégorie.")
        pts = getattr(getattr(chart_event, "selection", None), "points", None) or []
        if pts and pts[0].get("x"):
            navigate_to_category(str(pts[0]["x"]))

    with right:
        cat_table = pd.DataFrame({
            "Catégorie": by_cat["Catégorie"],
            "Abonnements": by_cat["Abonnements"],
            "Mensuel équiv.": by_cat["Mensuel équiv."],
            "Coût annuel": by_cat["Total"],
            "Part (%)": by_cat["Part (%)"],
        })
        show_table(
            cat_table,
            ctx.private,
            money=("Mensuel équiv.", "Coût annuel"),
            pct=("Part (%)",),
            categories=("Catégorie",),
            key="sub_by_cat_tbl",
        )


def _render_overview_section(ctx, enriched: pd.DataFrame, ref_month: str) -> None:
    """Sous-onglet 1 : alertes, KPIs, calendrier du mois, tableau principal et répartition par catégorie."""
    _render_increases_banner(ctx)
    _render_calendar_and_kpis(ctx, enriched, ref_month)
    _render_main_table(ctx, enriched)
    _render_by_category(ctx, enriched)


def _render_simulator_section(ctx, enriched: pd.DataFrame) -> None:
    """Sous-onglet 2 : simulateur de résiliation (exclut le Logement/Énergie par défaut)."""
    st.subheader("Simulateur d'économies")
    st.caption(
        "Cochez les abonnements que vous envisagez de résilier ou de renégocier pour mesurer "
        "l'impact immédiat sur votre budget mensuel, annuel et à 3 ans."
    )
    active = enriched[enriched["Actif"]].copy()
    if active.empty:
        st.info("Aucun abonnement actif à simuler.")
        return

    incl_housing = st.toggle(
        f"Inclure les charges contraintes « {config.HOUSING_CATEGORY} » (loyer, énergie…)",
        value=False,
        key="sim_incl_housing",
    )
    pool = active if incl_housing else active[active["Catégorie"] != config.HOUSING_CATEGORY].reset_index(drop=True)
    if pool.empty:
        st.info(
            f"Tous vos abonnements actifs sont dans « {config.HOUSING_CATEGORY} ». "
            "Activez l'option ci-dessus pour les afficher."
        )
        return

    sim = pd.DataFrame({
        "Libellé": pool["Libellé"],
        "Catégorie": pool["Catégorie"].map(colors.category_label),
        "Sous-catégorie": pool["Sous-catégorie"],
        "Fréquence": pool["Fréquence"],
        "Montant": config.HIDDEN_AMOUNT + " €" if ctx.private else pool["Montant"],
        "Coût annuel": config.HIDDEN_AMOUNT + " €" if ctx.private else pool["Coût annuel"],
    })
    cfg = {}
    if not ctx.private:
        cfg["Montant"] = st.column_config.NumberColumn(format="%.2f €")
        cfg["Coût annuel"] = st.column_config.NumberColumn(format="%.2f €")

    saved_key = f"_sim_rows_{int(incl_housing)}"
    saved_rows = [r for r in st.session_state.get(saved_key, []) if 0 <= r < len(pool)]
    reset_id = st.session_state.get("_tx_table_reset", 0)
    widget_key = f"sim_df_{int(incl_housing)}_{reset_id}"

    event = st.dataframe(
        sim,
        hide_index=True,
        width="stretch",
        column_config=cfg,
        key=widget_key,
        on_select="rerun",
        selection_mode=("multi-row", "single-cell"),
        selection_default={"selection": {"rows": saved_rows, "columns": [], "cells": []}},
    )
    st.caption(
        "💡 **Case à cocher à gauche** : simuler la résiliation · "
        "**Clic sur une cellule** : ouvrir la fiche de la transaction (ou le détail de la **Catégorie**)."
    )

    sel = getattr(event, "selection", None)
    chosen_rows = [int(r) for r in (getattr(sel, "rows", None) or []) if 0 <= int(r) < len(pool)]
    st.session_state[saved_key] = chosen_rows

    cell = _selected_cell(event)
    last_seen = st.session_state.setdefault("_tx_last_seen", {})
    if cell is not None and 0 <= cell[0] < len(pool):
        row_idx, col_name = cell
        if col_name == "Catégorie":
            navigate_to_category(str(pool.iloc[row_idx]["Catégorie"]))
        elif last_seen.get(widget_key) != cell:
            last_seen[widget_key] = cell
            sim_ops = _ops_for_clusters(ctx.exp_all, pool["cluster"])
            st.session_state["_selected_tx"] = sim_ops.iloc[row_idx].to_dict()
    else:
        last_seen.pop(widget_key, None)

    annual = float(pool.iloc[chosen_rows]["Coût annuel"].sum()) if chosen_rows else 0.0
    pool_total = float(pool["Coût annuel"].sum())
    saved_pct = (annual / pool_total * 100) if pool_total > 0 else 0.0
    n_chosen = len(chosen_rows)

    c1, c2, c3 = st.columns(3)
    kpi(c1, "Économie mensuelle", config.fmt_amount(annual / 12, ctx.private), f"{n_chosen} abonnement(s) coché(s)")
    kpi(c2, "Économie annuelle", config.fmt_amount(annual, ctx.private), f"{config.fmt_pct(saved_pct)} des abonnements affichés")
    kpi(c3, "Gain cumulé sur 3 ans", config.fmt_amount(annual * 3, ctx.private))


def _render_flag_section(ctx) -> None:
    """Sous-onglet 3 : gestion et correction manuelle de la détection des récurrences."""
    st.subheader("Gérer la détection des abonnements et récurrences")
    st.caption(
        "Un abonnement est détecté automatiquement lorsqu'un même libellé revient avec un montant similaire "
        "sur au moins 2 mois. Cliquez sur n'importe quelle ligne ci-dessous pour ouvrir sa fiche et forcer "
        "son statut en « Abonnement / Récurrent » ou « Ponctuel / Unique »."
    )
    if ctx.rec_flags:
        c_info, c_rst = st.columns([3.5, 1.5], vertical_alignment="center")
        c_info.info(f"📌 **{len(ctx.rec_flags)}** libellé(s) ont un statut de récurrence forcé manuellement.")
        if c_rst.button("↺ Réinitialiser tous les marquages manuels", width="stretch", key="reset_all_rec_flags"):
            storage.save_recurrence_flags({})
            st.rerun()

    c1, c2 = st.columns([2, 3])
    search = c1.text_input("Rechercher un libellé", key="flag_search", type="search", live=True, placeholder="Ex. sallesport, edf…") or ""
    scope = c2.radio(
        "Afficher",
        ["Tous", "Récurrents", "Ponctuels", "Marqués à la main"],
        horizontal=True,
        key="flag_scope",
    )

    g = ctx.exp_all.groupby("norm").agg(
        Libellé=("label", "last"),
        Catégorie=("category", "last"),
        Opérations=("amount", "size"),
        Moyenne=("amount", recurrence.reference_amount),
        part=("recurrent", "mean"),
        Dernière=("date", "max"),
    )
    labels = {True: config.RECURRING_LABEL, False: config.ONESHOT_LABEL}
    g["Statut"] = [labels[ctx.rec_flags[n]] if n in ctx.rec_flags else config.AUTO_LABEL for n in g.index]
    g["Détection"] = g["part"].map(lambda p: "Récurrent" if p == 1 else "Ponctuel" if p == 0 else "Mixte")
    if search.strip():
        g = g[g["Libellé"].str.contains(search.strip(), case=False, regex=False)]
    g = {
        "Tous": g,
        "Récurrents": g[g["part"] > 0],
        "Ponctuels": g[g["part"] < 1],
        "Marqués à la main": g[g["Statut"] != config.AUTO_LABEL],
    }[scope].sort_values(["Opérations", "Moyenne"], ascending=False).head(200)
    if g.empty:
        st.info("Aucun libellé ne correspond à ce filtre.")
        return

    table = pd.DataFrame({
        "Libellé": g["Libellé"].to_numpy(),
        "Catégorie": g["Catégorie"].to_numpy(),
        "Opérations": g["Opérations"].to_numpy(),
        "Montant de réf.": g["Moyenne"].to_numpy(),
        "Dernière date": g["Dernière"].dt.date.to_numpy(),
        "Détection": g["Détection"].to_numpy(),
        "Statut": g["Statut"].to_numpy(),
    })
    ops = _ops_for_norms(ctx.exp_all, g.index)
    show_table(
        table,
        ctx.private,
        money=("Montant de réf.",),
        dates=("Dernière date",),
        categories=("Catégorie",),
        ops=ops,
        ctx=ctx,
        key=f"flag_table_{scope}_{hash(search) & 0xFFFF}",
    )


def render(ctx) -> None:
    """Affiche l'onglet Abonnements découpé en trois sous-onglets clairs."""
    if not need_data(ctx):
        return
    subs = ctx.subs
    if subs.empty:
        st.info("Aucun abonnement détecté automatiquement (même libellé et même montant sur au moins 2 mois différents).")
        _render_flag_section(ctx)
        return

    n_manual = len(ctx.rec_flags)
    labels = {
        s: (f"{s} ({n_manual})" if s == "Gérer la détection" and n_manual else s)
        for s in SUB_SECTIONS
    }
    if st.session_state.get("subs_section") not in SUB_SECTIONS:
        st.session_state["subs_section"] = SUB_SECTIONS[0]
    section = st.segmented_control(
        "Section abonnements",
        SUB_SECTIONS,
        key="subs_section",
        format_func=labels.get,
        label_visibility="collapsed",
    ) or SUB_SECTIONS[0]

    ref_month = _reference_month(ctx)
    enriched = recurrence.enrich_subscriptions(subs, ctx.exp_all, ref_month, ctx.tol_pct)

    if section == "Vue d'ensemble & Échéancier":
        _render_overview_section(ctx, enriched, ref_month)
    elif section == "Simulateur d'économies":
        _render_simulator_section(ctx, enriched)
    else:
        _render_flag_section(ctx)
