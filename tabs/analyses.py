"""Onglet « Analyses » : fixes vs variables, frais bancaires, suivi des revenus & épargne, et analyse par tags."""
from __future__ import annotations

import pandas as pd
import streamlit as st

import analytics
import categorize
import charts
import colors
import config
import queries
from tabs._ui import csv_download, kpi, need_data, show_table

ANALYSES_SECTIONS = [
    "Fixes vs Variables & Frais",
    "Revenus, Épargne & Remboursements",
    "Analyse par Tags",
]


def _fixed_variable(ctx) -> None:
    st.subheader("Dépenses fixes vs variables")
    k = analytics.kpis(ctx.exp, ctx.inc)
    p = ctx.private
    c1, c2 = st.columns(2)
    kpi(c1, f"Fixes (récurrents + {config.HOUSING_CATEGORY})", config.fmt_amount(k["fixed"], p), config.fmt_pct(k["fixed_pct"]))
    kpi(c2, "Variables", config.fmt_amount(k["variable"], p), config.fmt_pct(k["variable_pct"]))
    left, right = st.columns([1, 2])
    left.plotly_chart(charts.pie_nature(k, p), width="stretch")
    right.plotly_chart(charts.bar_nature_monthly(queries.monthly_by_nature(ctx.exp), p), width="stretch")


def _bank_fees(ctx) -> None:
    st.subheader("Frais bancaires")
    fees = analytics.bank_fees(ctx.exp)
    c1, c2, c3 = st.columns(3)
    kpi(c1, "Total des frais", config.fmt_amount(fees["total"], ctx.private))
    kpi(c2, "Nombre d'opérations", str(fees["count"]))
    kpi(c3, "Part des dépenses", config.fmt_pct(fees["share_pct"]))
    if fees["count"] == 0:
        st.success("Aucun frais bancaire détecté sur la période.")
        return
    detail = fees["detail"].rename(columns={"date": "Date", "label": "Libellé", "amount": "Montant"}).reset_index(drop=True)
    show_table(
        detail, ctx.private, money=("Montant",), dates=("Date",),
        ops=fees["ops"], ctx=ctx, key="bank_fees",
    )


def _incomes_and_savings_section(ctx) -> None:
    """Suivi des revenus dans la durée, des remboursements déduits et des virements d'épargne."""
    st.subheader("Suivi des revenus, remboursements et virements d'épargne")
    s = analytics.income_stats(ctx.inc, ctx.exp)
    p = ctx.private

    c1, c2, c3, c4 = st.columns(4)
    kpi(c1, "Revenus nets (hors remb.)", config.fmt_amount(s["income"], p), f"{len(ctx.inc)} entrée(s) au total")
    kpi(
        c2, "Remboursements déduits", config.fmt_amount(s["refunds_total"], p),
        help="Entrées d'argent rattachées à une catégorie de dépense (déduites automatiquement du total dépensé).",
    )
    kpi(
        c3, f"Virements d'épargne ({config.SAVINGS_CATEGORY})", config.fmt_amount(s["savings_transfers"], p),
        help="Virements vers vos comptes d'épargne (Livret A, LDDS, Livret Jeune, PEL…), exclus des dépenses de consommation.",
    )
    kpi(
        c4, "Capacité d'épargne (Solde)", config.fmt_amount(s["balance"], p, signed=True),
        config.fmt_pct(s["savings_rate"]) if s["savings_rate"] is not None else "—",
    )

    if not ctx.inc.empty:
        inc_cats = categorize.all_income_categories(ctx.income_rules)
        inc_sum = analytics.income_summary(ctx.inc, inc_cats)
        monthly_inc = queries.monthly_incomes_by_category(ctx.inc)
        left, right = st.columns([1, 2])
        if (inc_sum["Total"] > 0).any():
            left.plotly_chart(charts.pie_incomes(inc_sum, p), width="stretch")
        if not monthly_inc.empty:
            right.plotly_chart(charts.stacked_incomes(monthly_inc, p), width="stretch")

        st.markdown("#### 📥 Détail des entrées d'argent (revenus & remboursements)")
        st.caption(
            "💡 Cliquez sur une ligne pour modifier sa catégorie de revenu ou la **rattacher comme remboursement** "
            "à une catégorie de dépense (Santé, Alimentation, etc.)."
        )
        inc_sorted = ctx.inc.sort_values("date", ascending=False).reset_index(drop=True)
        inc_tbl = pd.DataFrame({
            "Date": inc_sorted["date"].dt.date,
            "Libellé": inc_sorted["label"],
            "Catégorie de revenu": inc_sorted["category"],
            "Sous-catégorie": inc_sorted["subcategory"].where(inc_sorted["subcategory"] != "", config.NO_SUBCATEGORY),
            "Déduit de (Remboursement)": inc_sorted["refund_category"].replace("", "—")
            if "refund_category" in inc_sorted else "—",
            "Montant": inc_sorted["amount"],
        })
        show_table(
            inc_tbl, p, money=("Montant",), dates=("Date",), categories=("Catégorie de revenu",),
            ops=inc_sorted, ctx=ctx, key="analyses_incomes_tbl",
        )
    else:
        st.info("Aucun revenu (montant positif) sur la période sélectionnée.")

    sav_ops = ctx.exp[ctx.exp["category"] == config.SAVINGS_CATEGORY].sort_values("date", ascending=False).reset_index(drop=True)
    if not sav_ops.empty:
        st.markdown(f"#### 🏦 Virements d'épargne et flux internes ({len(sav_ops)})")
        st.caption(
            f"Opérations classées dans « {config.SAVINGS_CATEGORY} » : elles ne sont pas comptées comme des dépenses "
            "de consommation ni comme des abonnements."
        )
        sav_tbl = pd.DataFrame({
            "Date": sav_ops["date"].dt.date,
            "Libellé": sav_ops["label"],
            "Sous-catégorie": sav_ops["subcategory"].where(sav_ops["subcategory"] != "", config.NO_SUBCATEGORY),
            "Montant": sav_ops["amount"],
        })
        show_table(
            sav_tbl, p, money=("Montant",), dates=("Date",),
            ops=sav_ops, ctx=ctx, key="analyses_savings_tbl",
        )


def _tags_section(ctx) -> None:
    """Analyse transversale des dépenses par tag (#vacances, #cadeau, #travaux…)."""
    c_title, c_scope = st.columns([2.5, 1.5], vertical_alignment="center")
    c_title.subheader("Analyse par Tags")
    all_periods = c_scope.toggle(
        "Analyser sur toutes les périodes (projets multi-mois)",
        value=True,
        key="tags_all_periods",
    )
    pool = ctx.exp_all if all_periods else ctx.exp
    tag_df = analytics.tags_summary(pool)
    if tag_df.empty:
        st.info(
            "Aucun tag n'est encore associé aux transactions sur cette période. "
            "Cliquez sur n'importe quelle opération dans l'application pour lui ajouter des tags (ex. `vacances`, `cadeau`, `remboursable`)."
        )
        return

    p = ctx.private
    c1, c2, c3 = st.columns(3)
    kpi(c1, "Tags actifs", str(len(tag_df)))
    tagged_mask = pool["tags"].fillna("") != ""
    kpi(c2, "Opérations taguées", str(int(tagged_mask.sum())))
    kpi(c3, "Total des opérations taguées", config.fmt_amount(float(pool.loc[tagged_mask, "amount"].sum()), p))

    st.plotly_chart(charts.bar_tags(tag_df, p), width="stretch")

    display_tags = tag_df.copy()
    display_tags["Dernière date"] = display_tags["Dernière date"].dt.date
    show_table(
        display_tags, p, money=("Total", "Moyenne"), pct=("Part (%)",), dates=("Dernière date",),
        categories=("Catégorie principale",), key=f"tags_summary_tbl_{int(all_periods)}",
    )

    tag_list = tag_df["Tag"].tolist()
    picked_tag = st.selectbox(
        "🔍 Voir les opérations d'un tag",
        tag_list,
        format_func=lambda t: f"🏷️ {t} ({config.fmt_amount(float(tag_df.loc[tag_df['Tag'] == t, 'Total'].iloc[0]), p)})",
        key="analyses_picked_tag",
    )
    if picked_tag:
        ops = pool[
            pool["tags"].fillna("").map(
                lambda s: picked_tag.casefold() in {t.strip().casefold() for t in str(s).split(",") if t.strip()}
            )
        ].sort_values("date", ascending=False).reset_index(drop=True)
        if not ops.empty:
            ops_tbl = pd.DataFrame({
                "Date": ops["date"].dt.date,
                "Libellé": ops["label"],
                "Catégorie": ops["category"],
                "Sous-catégorie": ops["subcategory"].where(ops["subcategory"] != "", config.NO_SUBCATEGORY),
                "Tags": ops["tags"].map(lambda s: " · ".join(f"🏷️ {t.strip()}" for t in str(s).split(",") if t.strip())),
                "Montant": ops["amount"],
            })
            show_table(
                ops_tbl, p, money=("Montant",), dates=("Date",), categories=("Catégorie",),
                ops=ops, ctx=ctx, key=f"tag_ops_{picked_tag}_{int(all_periods)}",
            )
            csv_download(ops_tbl, f"Exporter les opérations #{picked_tag} en CSV", f"tag_{picked_tag}.csv", f"dl_tag_{picked_tag}")


def render(ctx) -> None:
    """Affiche l'onglet Analyses découpé en trois sous-onglets."""
    if not need_data(ctx):
        return
    if st.session_state.get("analyses_section") not in ANALYSES_SECTIONS:
        st.session_state["analyses_section"] = ANALYSES_SECTIONS[0]
    section = st.segmented_control(
        "Section analyses",
        ANALYSES_SECTIONS,
        key="analyses_section",
        label_visibility="collapsed",
    ) or ANALYSES_SECTIONS[0]

    if section == "Fixes vs Variables & Frais":
        _fixed_variable(ctx)
        _bank_fees(ctx)
    elif section == "Revenus, Épargne & Remboursements":
        _incomes_and_savings_section(ctx)
    else:
        _tags_section(ctx)
