"""Onglet « Catégories et budgets »."""
from __future__ import annotations

import zlib

import pandas as pd
import streamlit as st

import analytics
import categorize
import charts
import colors
import config
import storage
from tabs import _categories
from tabs._ui import (
    NEW_COLUMN,
    chosen_categories,
    navigate_to_category,
    need_data,
    new_category_column,
    notify,
    save_corrections_update,
    show_table,
)


def _budget_form(ctx) -> None:
    """Saisie des plafonds mensuels, sauvegardés dans data/budgets.json."""
    cats = categorize.all_categories(ctx.rules, ctx.corrections)
    with st.expander("Définir les budgets mensuels", expanded=False):
        cols = st.columns(3)
        values = {
            cat: cols[i % 3].number_input(
                f"{colors.category_label(cat)} (€ / mois)", min_value=0.0, step=10.0,
                value=float(ctx.budgets.get(cat, 0.0)), key=f"budget_{cat}",
                help="Enregistré automatiquement.",
            )
            for i, cat in enumerate(cats)
        }
    new = {c: v for c, v in ctx.budgets.items() if c not in values}
    new.update({c: v for c, v in values.items() if v > 0})
    if new != ctx.budgets:  # enregistrement automatique
        if storage.save_budgets(new):
            st.rerun()
        st.error("Impossible d'enregistrer les budgets.")


def _budget_section(ctx) -> None:
    st.subheader("Budgets par catégorie")
    _budget_form(ctx)
    status = analytics.budget_status(ctx.exp, ctx.budgets, len(ctx.months), ctx.inc)
    if status.empty:
        st.info("Aucun budget défini. Ouvrez « Définir les budgets mensuels » ci-dessus.")
        return
    n = len(ctx.months)
    if n > 1:
        st.caption(
            f"Période de {n} mois : le budget de la période est le plafond mensuel × {n} "
            f"(par exemple 20 € / mois donnent {20 * n} € sur {n} mois)."
        )
    st.plotly_chart(charts.budget_gauges(status), width="stretch")
    for r in status.itertuples(index=False):
        if r.Statut == "Dépassé":
            st.error(f"**{r[0]}** : budget dépassé ({r[5]:.0f} %).")
        elif r.Statut == "Attention":
            st.warning(f"**{r[0]}** : {r[5]:.0f} % du budget consommé.")
    period_budget = f"Budget sur {n} mois" if n > 1 else "Budget du mois"
    show_table(status.rename(columns={"Budget": period_budget}), ctx.private,
               money=("Budget / mois", "Dépensé", period_budget, "Écart"), pct=("Utilisation (%)",),
               categories=("Catégorie",))


def _other_editor(ctx) -> None:
    """Table « Autre » : classement rapide en ligne ou ouverture de la fiche de détail."""
    st.subheader("Dépenses non catégorisées (« Autre »)")
    other = analytics.other_table(ctx.exp)
    if other.empty:
        st.success("Toutes les dépenses sont catégorisées.")
        return
    search = st.text_input("Rechercher un libellé", key="other_search", type="search", live=True, placeholder="Ex. tabac") or ""
    if search.strip():
        other = other[other["Libellé"].str.contains(search.strip(), case=False, regex=False)].reset_index(drop=True)
        if other.empty:
            st.info("Aucun libellé ne correspond à cette recherche.")
            return
    other_ops_pool = ctx.exp[ctx.exp["category"] == config.OTHER_CATEGORY].sort_values("date")
    by_norm = other_ops_pool.groupby("norm").tail(1).set_index("norm")
    ops = by_norm.reindex(other["norm"]).reset_index()

    st.caption(
        "💡 Choisissez directement une **Catégorie** dans le tableau pour classer immédiatement toutes les opérations "
        "ayant ce libellé, ou cochez **🔍 Détail** pour ouvrir la fiche complète d'une opération."
    )
    cats = [*categorize.all_categories(ctx.rules, ctx.corrections), config.OTHER_CATEGORY]
    table = pd.DataFrame({
        "🔍 Détail": False,
        "Libellé": other["Libellé"],
        "Dernière date": ops["date"].dt.date,
        "Occurrences": other["Occurrences"],
        "Total": config.HIDDEN_AMOUNT + " €" if ctx.private else other["Total"],
        "Catégorie": config.OTHER_CATEGORY,
        NEW_COLUMN: "",
    })
    cfg = {
        "🔍 Détail": st.column_config.CheckboxColumn("🔍", width="small", help="Ouvrir la fiche détaillée de cette opération"),
        "Dernière date": st.column_config.DateColumn("Dernière date", format="DD/MM/YYYY"),
        "Catégorie": st.column_config.SelectboxColumn("Classer dans…", options=cats, required=True),
        NEW_COLUMN: new_category_column(),
    }
    if not ctx.private:
        cfg["Total"] = st.column_config.NumberColumn("Total", format="%.2f €")
    reset_id = st.session_state.get("_tx_table_reset", 0)
    ed = st.data_editor(
        table,
        hide_index=True,
        width="stretch",
        disabled=["Libellé", "Dernière date", "Occurrences", "Total"],
        column_config=cfg,
        key=f"other_table_ed_{zlib.crc32(search.encode('utf-8'))}_{reset_id}",
    )

    chosen = chosen_categories(ctx, ed, "Catégorie")
    updates = {
        str(other.loc[idx, "norm"]): str(cat)
        for idx, cat in chosen.items()
        if pd.notna(cat) and str(cat) and str(cat) != config.OTHER_CATEGORY and str(other.loc[idx, "norm"])
    }
    if updates:
        save_corrections_update(updates)
        notify(f"{len(updates)} libellé(s) reclassé(s).")
        st.rerun()

    detail_rows = ed.index[ed["🔍 Détail"].fillna(False)].tolist()
    if detail_rows:
        st.session_state["_tx_table_reset"] = reset_id + 1
        st.session_state["_selected_tx"] = ops.iloc[int(detail_rows[0])].to_dict()
        st.rerun()


def _unusual_table(ctx, unusual: pd.DataFrame) -> None:
    """Dépenses inhabituelles cliquables (modification dans la fiche de détail)."""
    table = pd.DataFrame({
        "Date": unusual["date"].dt.date,
        "Libellé": unusual["label"],
        "Catégorie": unusual["category"],
        "Sous-catégorie": unusual["subcategory"].where(unusual["subcategory"] != "", None)
        if "subcategory" in unusual else None,
        "Montant": unusual["amount"],
        "Seuil": unusual["Seuil"],
    })
    show_table(
        table, ctx.private, money=("Montant", "Seuil"), dates=("Date",), categories=("Catégorie",),
        ops=unusual, ctx=ctx, key="unusual_expenses",
    )


SECTIONS = ["Vue d'ensemble", "Détail par catégorie", "Budgets", "À classer"]


def _overview_section(ctx) -> None:
    """Dépenses par catégorie (barres), plus grosses dépenses et dépenses inhabituelles."""
    real_exp = ctx.exp[ctx.exp["category"] != config.SAVINGS_CATEGORY]
    real_exp_all = ctx.exp_all[ctx.exp_all["category"] != config.SAVINGS_CATEGORY]
    cats = [c for c in categorize.all_categories(ctx.rules, ctx.corrections) if c != config.SAVINGS_CATEGORY]
    summary = analytics.category_summary(real_exp, cats, ctx.inc)
    reset_id = st.session_state.get("_tx_table_reset", 0)
    chart_event = st.plotly_chart(
        charts.bar_categories(summary, ctx.private),
        width="stretch",
        key=f"bar_categories_chart_{reset_id}",
        on_select="rerun",
        selection_mode="points",
    )
    st.caption("💡 Cliquez sur une barre du graphique pour ouvrir directement le détail de la catégorie.")
    pts = getattr(getattr(chart_event, "selection", None), "points", None) or []
    if pts:
        clicked_cat = pts[0].get("x")
        if clicked_cat:
            navigate_to_category(str(clicked_cat))
    st.subheader("Top 10 dépenses")
    top_ops = real_exp.nlargest(10, "amount").reset_index(drop=True)
    show_table(
        analytics.top_expenses(real_exp, 10), ctx.private, money=("Montant",), dates=("Date",),
        categories=("Catégorie",), ops=top_ops, ctx=ctx, key="top_expenses",
    )

    st.subheader("Dépenses inhabituelles")
    unusual = analytics.unusual_expenses(real_exp_all, real_exp, ctx.outlier_std)
    st.caption(
        f"Montant > moyenne de la catégorie + {ctx.outlier_std:g} écarts-types "
        f"(catégories d'au moins {config.OUTLIER_MIN_OPERATIONS} opérations)."
    )
    if unusual.empty:
        st.success("Aucune dépense inhabituelle sur la période.")
    else:
        _unusual_table(ctx, unusual)


def render(ctx) -> None:
    """Affiche l'onglet Catégories et budgets, découpé en quatre sections."""
    if not need_data(ctx):
        return
    to_classify = len(analytics.other_table(ctx.exp))
    b_status = analytics.budget_status(ctx.exp, ctx.budgets, len(ctx.months), ctx.inc)
    n_alerts = int(b_status["Statut"].isin(["Dépassé", "Attention"]).sum()) if not b_status.empty else 0
    labels = {
        "Vue d'ensemble": "Vue d'ensemble",
        "Détail par catégorie": "Détail par catégorie",
        "Budgets": f"Budgets (⚠️ {n_alerts})" if n_alerts else "Budgets",
        "À classer": f"À classer ({to_classify})" if to_classify else "À classer",
    }
    if st.session_state.get("categories_section") not in SECTIONS:
        st.session_state["categories_section"] = SECTIONS[0]
    section = st.segmented_control(
        "Section", SECTIONS, key="categories_section",
        format_func=labels.get, label_visibility="collapsed",
    ) or SECTIONS[0]
    if section == "Vue d'ensemble":
        _overview_section(ctx)
    elif section == "Détail par catégorie":
        _categories.render_section(ctx)
    elif section == "Budgets":
        _budget_section(ctx)
    else:
        _other_editor(ctx)
