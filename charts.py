"""Graphiques Plotly. En mode confidentiel, aucun montant n'apparaît (axes, étiquettes, infobulles)."""
from __future__ import annotations

import pandas as pd
import plotly.graph_objects as go

import colors
import config

_LAYOUT = dict(
    margin=dict(l=10, r=10, t=40, b=10),
    legend=dict(orientation="h", y=-0.2),
    paper_bgcolor="rgba(0,0,0,0)",
    plot_bgcolor="rgba(0,0,0,0)",
    font=dict(family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", color="#a1a1aa"),
)


def _hover(private: bool, fields: str) -> str:
    """Infobulle : sans montant si le mode confidentiel est actif."""
    shown = f"{config.HIDDEN_AMOUNT} €" if private else "%{y:,.2f} €"
    return fields.replace("{amount}", shown) + "<extra></extra>"


def _pie_hover(private: bool) -> str:
    base = "%{label}<br>%{percent}" if private else "%{label}<br>%{value:,.2f} €<br>%{percent}"
    return base + "<extra></extra>"


def _finish(fig: go.Figure, title: str, private: bool, hide_y: bool = True) -> go.Figure:
    fig.update_layout(title=title, **_LAYOUT)
    if private and hide_y:
        fig.update_yaxes(showticklabels=False)
    return fig


def pie_type(breakdown: pd.DataFrame, private: bool = False) -> go.Figure:
    """Graphique 1 : répartition Récurrent vs Unique."""
    colors_map = {config.RECURRING_LABEL: "#fafafa", config.ONESHOT_LABEL: "#71717a"}
    fig = go.Figure(
        go.Pie(
            labels=breakdown["type"],
            values=breakdown["total"],
            hole=0.45,
            marker=dict(colors=[colors_map.get(t) for t in breakdown["type"]]),
            textinfo="label+percent",
            hovertemplate=_pie_hover(private),
        )
    )
    return _finish(fig, "Récurrent vs Unique", private, hide_y=False)


def bar_monthly(summary: pd.DataFrame, private: bool = False) -> go.Figure:
    """Graphique 3 : suivi global mois par mois (dépenses et revenus)."""
    fig = go.Figure()
    fig.add_bar(x=summary["month"], y=summary["depenses"], name="Dépenses", marker_color=config.COLOR_BAD,
                hovertemplate=_hover(private, "%{x}<br>Dépenses : {amount}"))
    if summary["revenus"].sum() > 0:
        fig.add_bar(x=summary["month"], y=summary["revenus"], name="Revenus", marker_color=config.COLOR_GOOD,
                    hovertemplate=_hover(private, "%{x}<br>Revenus : {amount}"))
    fig.update_layout(barmode="group", xaxis=dict(type="category"))
    return _finish(fig, "Suivi mensuel", private)


def bar_categories(summary: pd.DataFrame, private: bool = False) -> go.Figure:
    """Montant dépensé par catégorie sur la période (une barre par catégorie, à sa couleur)."""
    data = summary[summary["Total"] > 0].sort_values("Total", ascending=False)
    fig = go.Figure(
        go.Bar(
            x=data["Catégorie"],
            y=data["Total"],
            marker_color=[colors.category_color(c) for c in data["Catégorie"]],
            text=None if private else [config.fmt_amount(v) for v in data["Total"]],
            textposition="outside",
            hovertemplate=_hover(private, "%{x}<br>{amount}"),
        )
    )
    fig.update_layout(showlegend=False, xaxis=dict(tickangle=-30), bargap=0.6)
    fig.update_traces(width=0.28, cliponaxis=False)  # barres fines, étiquettes jamais coupées
    fig.update_yaxes(visible=False)  # pas d'échelle à gauche : les montants sont écrits au-dessus des barres
    return _finish(fig, "Dépenses par catégorie", private, hide_y=False)


def stacked_categories(monthly_cat: pd.DataFrame, private: bool = False) -> go.Figure:
    """Graphique 2 : dépenses mensuelles par catégorie (barres empilées)."""
    fig = go.Figure()
    for cat, part in monthly_cat.groupby("category"):
        fig.add_bar(x=part["month"], y=part["total"], name=cat,
                    marker_color=colors.category_color(cat),
                    hovertemplate=_hover(private, "%{x}<br>" + cat + " : {amount}"))
    fig.update_layout(barmode="stack", xaxis=dict(type="category"))
    return _finish(fig, "Dépenses mensuelles par catégorie", private)


def pie_nature(kpi: dict, private: bool = False) -> go.Figure:
    """Répartition Fixes vs Variables."""
    fig = go.Figure(
        go.Pie(
            labels=[config.FIXED_LABEL, config.VARIABLE_LABEL],
            values=[kpi["fixed"], kpi["variable"]],
            hole=0.45,
            marker=dict(colors=["#fafafa", "#71717a"]),
            textinfo="label+percent",
            hovertemplate=_pie_hover(private),
        )
    )
    return _finish(fig, "Fixes vs Variables", private, hide_y=False)


def bar_nature_monthly(monthly_nature: pd.DataFrame, private: bool = False) -> go.Figure:
    """Évolution mensuelle des dépenses fixes et variables."""
    colors_map = {config.FIXED_LABEL: "#4E79A7", config.VARIABLE_LABEL: "#F28E2B"}
    fig = go.Figure()
    for nature, part in monthly_nature.groupby("nature"):
        fig.add_bar(x=part["month"], y=part["total"], name=nature, marker_color=colors_map.get(nature),
                    hovertemplate=_hover(private, "%{x}<br>" + nature + " : {amount}"))
    fig.update_layout(barmode="stack", xaxis=dict(type="category"))
    return _finish(fig, "Évolution mensuelle fixes / variables", private)


def budget_gauges(status: pd.DataFrame) -> go.Figure:
    """Jauges de budget : % d'utilisation par catégorie (orange > 80 %, rouge > 100 %)."""
    def color(p: float) -> str:
        if p > config.BUDGET_ALERT_PCT:
            return config.COLOR_BAD
        return config.COLOR_WARN if p > config.BUDGET_WARN_PCT else config.COLOR_GOOD

    pct = status["Utilisation (%)"]
    fig = go.Figure(
        go.Bar(
            x=pct,
            y=status["Catégorie"],
            orientation="h",
            marker_color=[color(p) for p in pct],
            text=[f"{p:.0f} %" for p in pct],
            textposition="outside",
            hovertemplate="%{y} : %{text}<extra></extra>",
        )
    )
    fig.add_vline(x=100, line_dash="dash", line_color="#444")
    fig.update_layout(
        height=80 + 45 * len(status),
        xaxis=dict(title="Utilisation du budget (%)", range=[0, max(130.0, float(pct.max()) * 1.2)]),
        yaxis=dict(autorange="reversed"),
        margin=dict(l=10, r=40, t=30, b=10),
        showlegend=False,
    )
    return fig


def subscription_calendar(
    enriched: pd.DataFrame,
    days_in_month: int = 31,
    month_title: str = "",
    cutoff_day: int | None = None,
    private: bool = False,
) -> go.Figure:
    """Échéancier visuel des prélèvements récurrents du 1er au dernier jour du mois."""
    fig = go.Figure()
    cal = enriched[enriched["cal_day"].notna() & enriched["cal_state"].isin(["Prélevé", "À venir"])].copy()
    cal["cal_day"] = cal["cal_day"].astype(int)

    for state, label, color in (
        ("Prélevé", "✅ Déjà prélevé", config.COLOR_GOOD),
        ("À venir", "⏳ À venir sur le mois", config.COLOR_WARN),
    ):
        part = cal[cal["cal_state"] == state]
        if part.empty:
            continue
        xs, ys, hovers, texts = [], [], [], []
        for day, grp in part.groupby("cal_day"):
            total = float(grp["Montant"].sum())
            lines = [
                f"• {r.Libellé} ({config.fmt_amount(float(r.Montant), private)})"
                for r in grp.itertuples(index=False)
            ]
            xs.append(int(day))
            ys.append(total)
            hovers.append(
                f"<b>Jour {int(day)}</b> — {label}<br>"
                + "<br>".join(lines)
                + f"<br><b>Total : {config.fmt_amount(total, private)}</b>"
            )
            texts.append("" if private else config.fmt_amount(total))
        fig.add_bar(
            x=xs,
            y=ys,
            name=label,
            marker_color=color,
            text=texts,
            textposition="outside",
            customdata=hovers,
            hovertemplate="%{customdata}<extra></extra>",
        )

    if cutoff_day is not None and 1 <= cutoff_day <= days_in_month:
        fig.add_vline(
            x=cutoff_day,
            line_dash="dash",
            line_color="#888",
            annotation_text=f"J{cutoff_day}",
            annotation_position="top",
        )

    title = f"Calendrier des prélèvements — {month_title}" if month_title else "Calendrier des prélèvements du mois"
    fig.update_layout(
        barmode="stack",
        height=300,
        xaxis=dict(
            title="Jour du mois",
            tickmode="linear",
            tick0=1,
            dtick=1,
            range=[0.4, days_in_month + 0.6],
        ),
        yaxis=dict(visible=False),
    )
    fig.update_traces(cliponaxis=False)
    return _finish(fig, title, private, hide_y=False)


def stacked_incomes(monthly_inc: pd.DataFrame, private: bool = False) -> go.Figure:
    """Évolution mensuelle des revenus par catégorie (barres empilées)."""
    fig = go.Figure()
    for cat, part in monthly_inc.groupby("category"):
        fig.add_bar(
            x=part["month"],
            y=part["total"],
            name=cat,
            marker_color=colors.category_color(cat),
            hovertemplate=_hover(private, "%{x}<br>" + cat + " : {amount}"),
        )
    fig.update_layout(barmode="stack", xaxis=dict(type="category"))
    return _finish(fig, "Évolution mensuelle des revenus par catégorie", private)


def pie_incomes(inc_summary: pd.DataFrame, private: bool = False) -> go.Figure:
    """Répartition des revenus par catégorie."""
    data = inc_summary[inc_summary["Total"] > 0]
    fig = go.Figure(
        go.Pie(
            labels=data["Catégorie"],
            values=data["Total"],
            hole=0.45,
            marker=dict(colors=[colors.category_color(c) for c in data["Catégorie"]]),
            textinfo="label+percent",
            hovertemplate=_pie_hover(private),
        )
    )
    return _finish(fig, "Répartition des revenus", private, hide_y=False)


def bar_tags(tag_df: pd.DataFrame, private: bool = False) -> go.Figure:
    """Montant total dépensé par tag."""
    data = tag_df.head(15)
    fig = go.Figure(
        go.Bar(
            x=[f"🏷️ {t}" for t in data["Tag"]],
            y=data["Total"],
            marker_color="#4E79A7",
            text=None if private else [config.fmt_amount(v) for v in data["Total"]],
            textposition="outside",
            hovertemplate=_hover(private, "%{x}<br>{amount}"),
        )
    )
    fig.update_layout(showlegend=False, xaxis=dict(tickangle=-25), bargap=0.5)
    fig.update_traces(width=0.35, cliponaxis=False)
    fig.update_yaxes(visible=False)
    return _finish(fig, "Dépenses par tag", private, hide_y=False)
