"""Onglet « Vue d'ensemble »."""
from __future__ import annotations

import pandas as pd
import streamlit as st

import analytics
import charts
import colors
import config
import queries
from tabs._ui import _selected_row, kpi, navigate_to_category, need_data

RED, GREEN = config.COLOR_BAD, config.COLOR_GOOD


def _variation_color(value) -> str:
    """Hausse en rouge, baisse en vert."""
    if pd.isna(value) or value == 0:
        return ""
    return f"color: {RED if value > 0 else GREEN}; font-weight: 600"


def _comparison_styler(cmp: pd.DataFrame, private: bool):
    cmp = cmp.assign(Catégorie=cmp["Catégorie"].map(lambda v: v if v == "Total" else colors.category_label(v)))
    fa = lambda v: config.fmt_amount(v, private)
    return (
        cmp.style.hide(axis="index")
        .map(_variation_color, subset=["Variation (€)", "Variation (%)"])
        .format({
            "Période actuelle": fa,
            "Période précédente": fa,
            "Variation (€)": lambda v: config.fmt_amount(v, private, signed=True),
            "Variation (%)": lambda v: config.fmt_pct(v, signed=True),
        })
    )


def _render_kpis(ctx) -> None:
    k = analytics.kpis(ctx.exp, ctx.inc)
    p = ctx.private
    c1, c2, c3 = st.columns(3)
    tot_delta = f"{k['count']} opérations"
    if k["refunds_total"] > 0:
        tot_delta += f" · Net de {config.fmt_amount(k['refunds_total'], p)} remboursés"
    kpi(c1, "Total des dépenses", config.fmt_amount(k["total"], p), tot_delta)
    kpi(c2, "Abonnements récurrents", config.fmt_amount(k["recurring"], p), config.fmt_pct(k["recurring_pct"]))
    kpi(c3, "Dépenses uniques", config.fmt_amount(k["oneshot"], p), config.fmt_pct(k["oneshot_pct"]))

    s = analytics.income_stats(ctx.inc, ctx.exp)
    c1, c2, c3, c4 = st.columns(4)
    kpi(c1, "Revenus", config.fmt_amount(s["income"], p))
    solde_delta = (
        f"Virements d'épargne : {config.fmt_amount(s['savings_transfers'], p)}"
        if s["savings_transfers"] > 0 else None
    )
    kpi(c2, "Solde", config.fmt_amount(s["balance"], p, signed=True), solde_delta, help="Revenus - dépenses (hors virements d'épargne)")
    kpi(c3, "Taux d'épargne",
        config.fmt_pct(s["savings_rate"]) if s["savings_rate"] is not None else "—",
        help="Solde / revenus")
    kpi(c4, "Reste à vivre", config.fmt_amount(s["remaining_to_live"], p, signed=True),
        help="Revenus - charges fixes : somme disponible pour les dépenses variables")
    if s["income"] == 0:
        st.caption("Aucun revenu (montant positif) sur la période : solde et taux d'épargne non significatifs.")


def _render_forecast(ctx) -> None:
    month = ctx.months[-1]
    fc = analytics.forecast_month(ctx.exp_all, ctx.inc_all, month, ctx.coverage, sum(ctx.budgets.values()))
    if fc is None:
        return
    p = ctx.private
    st.subheader(f"Prévision de fin de mois ({month})")
    c1, c2, c3, c4 = st.columns(4)
    kpi(c1, "Charges fixes attendues", config.fmt_amount(fc["fixed_expected"], p))
    kpi(c2, "Variables projetées", config.fmt_amount(fc["variable_projected"], p),
        f"{config.fmt_amount(fc['daily_rate'], p)} / jour sur {fc['remaining']} j restants")
    kpi(c3, "Total projeté", config.fmt_amount(fc["projected_total"], p))
    if fc["budget_total"] > 0:
        gap = fc["budget_total"] - fc["projected_total"]
        kpi(c4, "Vs budget total", config.fmt_amount(gap, p, signed=True),
            "Dépassement prévu" if gap < 0 else "Sous le budget")
    if fc["projected_balance"] is not None:
        st.write(
            f"Revenus du mois : **{config.fmt_amount(fc['income'], p)}** → solde projeté "
            f"**{config.fmt_amount(fc['projected_balance'], p, signed=True)}**."
        )
        if fc["projected_balance"] < 0:
            st.warning("Les dépenses projetées dépassent les revenus du mois.")


def render(ctx) -> None:
    """Affiche l'onglet Vue d'ensemble."""
    if not need_data(ctx):
        return
    _render_kpis(ctx)
    _render_forecast(ctx)

    st.subheader("Comparaison avec la période précédente")
    if analytics.has_previous_data(ctx.exp_all, ctx.months):
        cmp = analytics.compare_periods(ctx.exp_all, ctx.months)
        reset_id = st.session_state.get("_tx_table_reset", 0)
        cmp_event = st.dataframe(
            _comparison_styler(cmp, ctx.private),
            hide_index=True,
            width="stretch",
            key=f"cmp_periods_{reset_id}",
            on_select="rerun",
            selection_mode=("single-row", "single-cell"),
        )
        row_idx = _selected_row(cmp_event)
        if row_idx is not None and 0 <= row_idx < len(cmp):
            raw_cat = cmp.iloc[row_idx]["Catégorie"]
            if pd.notna(raw_cat) and str(raw_cat) != "Total":
                navigate_to_category(str(raw_cat))
        st.caption(
            "Rouge : hausse des dépenses, vert : baisse. Période précédente = même nombre de mois juste avant la sélection. "
            "💡 Cliquez sur une catégorie pour ouvrir son détail."
        )
    else:
        st.info("Pas de données pour la période précédente.")

    left, right = st.columns([1, 2])
    left.plotly_chart(charts.pie_type(queries.type_breakdown(ctx.exp), ctx.private), width="stretch")
    right.plotly_chart(
        charts.bar_monthly(queries.monthly_summary(ctx.exp, ctx.inc), ctx.private), width="stretch"
    )
