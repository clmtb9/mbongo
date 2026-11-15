"""Rapport mensuel PDF (ReportLab, sans graphique), généré en mémoire."""
from __future__ import annotations

import io
from datetime import datetime
from xml.sax.saxutils import escape

import pandas as pd
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

import analytics
import config
import recurrence

_BLUE = colors.HexColor("#1f4e79")
_LIGHT = colors.HexColor("#e8eef6")


def _styles() -> dict[str, ParagraphStyle]:
    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle("t", parent=base["Title"], textColor=_BLUE, fontSize=20),
        "h2": ParagraphStyle("h2", parent=base["Heading2"], textColor=_BLUE, spaceBefore=12),
        "body": base["BodyText"],
        "cell": ParagraphStyle("cell", parent=base["BodyText"], fontSize=8.5, leading=10),
    }


def _table(rows: list[list], col_widths=None, right_from: int = 1) -> Table:
    """Tableau stylé ; la première ligne est l'en-tête, les colonnes >= right_from alignées à droite."""
    tbl = Table(rows, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), _BLUE),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, _LIGHT]),
                ("GRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
                ("ALIGN", (right_from, 0), (-1, -1), "RIGHT"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )
    return tbl


def _p(text: str, style) -> Paragraph:
    return Paragraph(escape(str(text)), style)


def _summary_section(m: str, exp: pd.DataFrame, inc: pd.DataFrame, private: bool) -> list[list]:
    k = analytics.kpis(exp)
    s = analytics.income_stats(inc, exp)
    rate = config.fmt_pct(s["savings_rate"]) if s["savings_rate"] is not None else "—"
    return [
        ["Indicateur", "Valeur"],
        ["Total des dépenses", config.fmt_amount(k["total"], private)],
        ["Revenus", config.fmt_amount(s["income"], private)],
        ["Solde (revenus - dépenses)", config.fmt_amount(s["balance"], private, signed=True)],
        ["Taux d'épargne", rate],
        ["Reste à vivre (revenus - charges fixes)", config.fmt_amount(s["remaining_to_live"], private, signed=True)],
    ]


def _comparison_rows(exp_all: pd.DataFrame, month: str, private: bool) -> list[list] | None:
    if not analytics.has_previous_data(exp_all, [month]):
        return None
    cmp = analytics.compare_periods(exp_all, [month])
    rows = [["Catégorie", "Mois", "Mois précédent", "Variation", "Variation %"]]
    for r in cmp.itertuples(index=False):
        rows.append([
            r[0],
            config.fmt_amount(r[1], private),
            config.fmt_amount(r[2], private),
            config.fmt_amount(r[3], private, signed=True),
            config.fmt_pct(r[4], signed=True),
        ])
    return rows


def _budget_rows(exp: pd.DataFrame, budgets: dict, private: bool) -> list[list]:
    spent = exp.groupby("category")["amount"].sum()
    status = analytics.budget_status(exp, budgets, 1).set_index("Catégorie")
    rows = [["Catégorie", "Dépensé", "Budget", "Écart", "Statut"]]
    for cat, amount in spent.sort_values(ascending=False).items():
        if cat in status.index:
            st = status.loc[cat]
            rows.append([cat, config.fmt_amount(amount, private), config.fmt_amount(st["Budget"], private),
                         config.fmt_amount(st["Écart"], private, signed=True),
                         {"OK": "OK", "Attention": "Attention (> 80 %)", "Dépassé": "DÉPASSÉ"}[st["Statut"]]])
        else:
            rows.append([cat, config.fmt_amount(amount, private), "—", "—", "Sans budget"])
    return rows


def build_monthly_report(
    month: str,
    exp_all: pd.DataFrame,
    inc_all: pd.DataFrame,
    coverage: pd.DataFrame,
    budgets: dict[str, float],
    subs: pd.DataFrame,
    tol_pct: float = 0.0,
    private: bool = False,
) -> bytes:
    """Construit le rapport PDF du mois donné et renvoie son contenu en octets."""
    st = _styles()
    exp = exp_all[exp_all["month"] == month]
    inc = inc_all[inc_all["month"] == month]
    story: list = []

    story.append(Paragraph("Mbongo — Rapport mensuel des dépenses", st["title"]))
    story.append(Paragraph(
        f"Mois : <b>{month}</b> &nbsp;&nbsp;|&nbsp;&nbsp; Généré le {datetime.now():%d/%m/%Y à %H:%M}"
        + (" &nbsp;&nbsp;|&nbsp;&nbsp; <i>Mode confidentiel</i>" if private else ""), st["body"]))

    story += [Paragraph("Synthèse", st["h2"]),
              _table(_summary_section(month, exp, inc, private), [9 * cm, 6 * cm])]

    story.append(Paragraph("Comparaison avec le mois précédent", st["h2"]))
    comp = _comparison_rows(exp_all, month, private)
    story.append(_table(comp, [4.5 * cm, 3 * cm, 3.3 * cm, 3 * cm, 2.5 * cm]) if comp
                 else Paragraph("Pas de données pour le mois précédent.", st["body"]))

    story.append(Paragraph("Catégories et budgets", st["h2"]))
    story.append(_table(_budget_rows(exp, budgets, private), [4.5 * cm, 3 * cm, 3 * cm, 3 * cm, 3.5 * cm])
                 if not exp.empty else Paragraph("Aucune dépense ce mois-ci.", st["body"]))

    story.append(Paragraph("Abonnements et prélèvements récurrents", st["h2"]))
    story += _subscription_section(month, exp, exp_all, subs, tol_pct, private, st)

    k = analytics.kpis(exp)
    story += [Paragraph("Fixes vs variables", st["h2"]),
              _table([["Nature", "Montant", "Part"],
                      [config.FIXED_LABEL, config.fmt_amount(k["fixed"], private), config.fmt_pct(k["fixed_pct"])],
                      [config.VARIABLE_LABEL, config.fmt_amount(k["variable"], private), config.fmt_pct(k["variable_pct"])]],
                     [6 * cm, 5 * cm, 4 * cm])]

    story += _fees_section(exp, private, st)
    story += _forecast_section(month, exp_all, inc_all, coverage, budgets, private, st)

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm,
                            topMargin=2 * cm, bottomMargin=2 * cm, title=f"Rapport {month}")
    doc.build(story)
    return buf.getvalue()


def _subscription_section(month, exp, exp_all, subs, tol_pct, private, st) -> list:
    active = subs[subs["cluster"].isin(exp.loc[exp["recurrent"], "cluster"])] if not subs.empty else subs
    if active.empty:
        return [Paragraph("Aucun abonnement récurrent ce mois-ci.", st["body"])]
    rows = [["Libellé", "Fréquence", "Montant", "Coût annuel"]]
    for r in active.itertuples(index=False):
        rows.append([_p(r[2], st["cell"]), r[5], config.fmt_amount(r[4], private),
                     config.fmt_amount(r[10], private)])
    out = [_table(rows, [8 * cm, 3 * cm, 3 * cm, 3 * cm], right_from=2)]
    inc = recurrence.price_increases(exp_all, tol_pct)
    inc = inc[pd.to_datetime(inc["Date"]).dt.strftime("%Y-%m") == month] if not inc.empty else inc
    if not inc.empty:
        out.append(Paragraph("Hausses détectées", st["h2"]))
        hrows = [["Libellé", "Ancien", "Nouveau", "Hausse"]]
        for r in inc.itertuples(index=False):
            hrows.append([_p(r[0], st["cell"]), config.fmt_amount(r[1], private),
                          config.fmt_amount(r[2], private), config.fmt_pct(r[3], signed=True)])
        out.append(_table(hrows, [8 * cm, 3 * cm, 3 * cm, 3 * cm]))
    return out


def _fees_section(exp, private, st) -> list:
    fees = analytics.bank_fees(exp)
    out = [Paragraph("Frais bancaires", st["h2"]),
           Paragraph(f"Total : <b>{config.fmt_amount(fees['total'], private)}</b> "
                     f"({fees['count']} opération(s), {config.fmt_pct(fees['share_pct'])} des dépenses)", st["body"])]
    if fees["count"]:
        rows = [["Date", "Libellé", "Montant"]]
        for r in fees["detail"].itertuples(index=False):
            rows.append([f"{r.date:%d/%m/%Y}", _p(r.label, st["cell"]), config.fmt_amount(r.amount, private)])
        out.append(_table(rows, [3 * cm, 10 * cm, 3 * cm], right_from=2))
    return out


def _forecast_section(month, exp_all, inc_all, coverage, budgets, private, st) -> list:
    fc = analytics.forecast_month(exp_all, inc_all, month, coverage, sum(budgets.values()))
    if fc is None:
        return []
    rows = [["Prévision de fin de mois", "Valeur"],
            ["Charges fixes attendues", config.fmt_amount(fc["fixed_expected"], private)],
            ["Dépenses variables projetées", config.fmt_amount(fc["variable_projected"], private)],
            ["Total projeté", config.fmt_amount(fc["projected_total"], private)]]
    if fc["budget_total"] > 0:
        rows.append(["Budget total", config.fmt_amount(fc["budget_total"], private)])
    if fc["projected_balance"] is not None:
        rows.append(["Solde projeté (revenus du mois - total)",
                     config.fmt_amount(fc["projected_balance"], private, signed=True)])
    return [Paragraph("Prévision", st["h2"]), _table(rows, [9 * cm, 6 * cm])]
