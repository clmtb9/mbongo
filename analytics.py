"""Indicateurs : KPI, revenus, reste à vivre, prévision, comparaisons, frais, anomalies."""
from __future__ import annotations

import numpy as np
import pandas as pd

import config


def month_list(df: pd.DataFrame) -> list[str]:
    """Mois (AAAA-MM) présents dans les données, triés."""
    return sorted(df["month"].unique().tolist()) if not df.empty else []


def filter_months(df: pd.DataFrame, months: list[str]) -> pd.DataFrame:
    """Restreint un DataFrame aux mois sélectionnés."""
    return df[df["month"].isin(months)]


def _pct(part: float, total: float) -> float:
    return part / total * 100 if total else 0.0


def refunds_by_category(inc: pd.DataFrame | None) -> pd.Series:
    """Somme des remboursements rattachés à chaque catégorie de dépense."""
    if inc is None or inc.empty or "refund_category" not in inc:
        return pd.Series(dtype=float)
    valid = inc[inc["refund_category"].fillna("") != ""]
    if valid.empty:
        return pd.Series(dtype=float)
    return valid.groupby("refund_category")["amount"].sum()


def kpis(exp: pd.DataFrame, inc: pd.DataFrame | None = None) -> dict:
    """Total (hors virements d'épargne, net de remboursements), récurrent, ponctuel, fixe, variable."""
    if "category" in exp:
        is_sav = exp["category"] == config.SAVINGS_CATEGORY
        savings = float(exp.loc[is_sav, "amount"].sum())
        real_exp = exp[~is_sav]
    else:
        savings = 0.0
        real_exp = exp
    gross_total = float(real_exp["amount"].sum())
    refunds_tot = float(refunds_by_category(inc).sum())
    total = max(gross_total - refunds_tot, 0.0)
    rec = float(real_exp.loc[real_exp["recurrent"], "amount"].sum())
    oneshot = max(total - rec, 0.0)
    fixed = float(real_exp.loc[real_exp["nature"] == config.FIXED_LABEL, "amount"].sum())
    variable = max(total - fixed, 0.0)
    return {
        "total": total,
        "gross_total": gross_total,
        "refunds_total": refunds_tot,
        "savings_transfers": savings,
        "recurring": rec,
        "recurring_pct": _pct(rec, total),
        "oneshot": oneshot,
        "oneshot_pct": _pct(oneshot, total),
        "fixed": fixed,
        "fixed_pct": _pct(fixed, total),
        "variable": variable,
        "variable_pct": _pct(variable, total),
        "count": int(len(real_exp)),
    }


def income_stats(inc: pd.DataFrame, exp: pd.DataFrame) -> dict:
    """Revenus (hors remboursements déduits), solde, taux d'épargne, reste à vivre et virements d'épargne."""
    if not inc.empty and "refund_category" in inc:
        ref_mask = inc["refund_category"].fillna("") != ""
        refunds_tot = float(inc.loc[ref_mask, "amount"].sum())
        real_inc = inc[~ref_mask]
    else:
        refunds_tot = 0.0
        real_inc = inc
    income = float(real_inc["amount"].sum())
    if "category" in exp:
        is_sav = exp["category"] == config.SAVINGS_CATEGORY
        savings = float(exp.loc[is_sav, "amount"].sum())
        real_exp = exp[~is_sav]
    else:
        savings = 0.0
        real_exp = exp
    spent = max(float(real_exp["amount"].sum()) - refunds_tot, 0.0)
    fixed = float(real_exp.loc[real_exp["nature"] == config.FIXED_LABEL, "amount"].sum())
    balance = income - spent
    return {
        "income": income,
        "balance": balance,
        "savings_rate": balance / income * 100 if income > 0 else None,
        "remaining_to_live": income - fixed,
        "savings_transfers": savings,
        "refunds_total": refunds_tot,
    }


def previous_months(months: list[str]) -> list[str]:
    """Les N mois calendaires précédant la sélection (N = nombre de mois sélectionnés)."""
    if not months:
        return []
    first = pd.Period(min(months), freq="M")
    n = len(months)
    return [str(first - k) for k in range(n, 0, -1)]


def compare_periods(exp_all: pd.DataFrame, months: list[str]) -> pd.DataFrame:
    """Compare la sélection à la période précédente de même durée, au total et par catégorie (hors épargne)."""
    prev = previous_months(months)
    pool = exp_all[exp_all["category"] != config.SAVINGS_CATEGORY] if "category" in exp_all else exp_all
    cur = pool[pool["month"].isin(months)].groupby("category")["amount"].sum()
    old = pool[pool["month"].isin(prev)].groupby("category")["amount"].sum()
    table = pd.DataFrame({"Période actuelle": cur, "Période précédente": old}).fillna(0.0)
    table.loc["Total"] = table.sum()
    table["Variation (€)"] = table["Période actuelle"] - table["Période précédente"]
    table["Variation (%)"] = table["Variation (€)"] / table["Période précédente"].replace(0, np.nan) * 100
    table.index.name = "Catégorie"
    order = ["Total"] + sorted(i for i in table.index if i != "Total")
    return table.loc[order].reset_index()


def has_previous_data(exp_all: pd.DataFrame, months: list[str]) -> bool:
    """Vrai s'il existe des données dans la période précédente."""
    return bool(exp_all["month"].isin(previous_months(months)).any())


def forecast_month(
    exp_all: pd.DataFrame,
    inc_all: pd.DataFrame,
    month: str,
    coverage: pd.DataFrame,
    budget_total: float = 0.0,
) -> dict | None:
    """Prévision de fin de mois pour un mois en cours / partiel (sinon None).

    Charges fixes attendues = max(fixes déjà vues, moyenne des mois complets précédents) ;
    dépenses variables = rythme quotidien observé extrapolé sur les jours restants.
    """
    if coverage.empty or month != coverage.iloc[-1]["month"]:
        return None
    row = coverage.iloc[-1]
    if not row["partial_end"]:
        return None
    month_start = pd.Timestamp(month + "-01")
    days_in_month = (month_start + pd.offsets.MonthEnd(0)).day
    remaining = days_in_month - row["last"].day
    start = row["first"] if row["partial_start"] else month_start
    elapsed = max((row["last"] - start).days + 1, 1)

    pool = exp_all[exp_all["category"] != config.SAVINGS_CATEGORY] if "category" in exp_all else exp_all
    cur = pool[pool["month"] == month]
    fixed_so_far = float(cur.loc[cur["nature"] == config.FIXED_LABEL, "amount"].sum())
    var_so_far = float(cur.loc[cur["nature"] == config.VARIABLE_LABEL, "amount"].sum())

    complete = coverage[(coverage["month"] < month) & ~coverage["partial_start"]]["month"].tolist()[-3:]
    hist = pool[pool["month"].isin(complete) & (pool["nature"] == config.FIXED_LABEL)]
    hist_fixed = float(hist.groupby("month")["amount"].sum().mean()) if not hist.empty else 0.0
    fixed_expected = max(fixed_so_far, hist_fixed)

    daily = var_so_far / elapsed
    projected_var = var_so_far + daily * remaining
    total = fixed_expected + projected_var
    income = float(inc_all.loc[inc_all["month"] == month, "amount"].sum())
    return {
        "month": month,
        "elapsed": int(elapsed),
        "remaining": int(remaining),
        "daily_rate": daily,
        "fixed_expected": fixed_expected,
        "variable_projected": projected_var,
        "projected_total": total,
        "budget_total": budget_total,
        "income": income,
        "projected_balance": income - total if income > 0 else None,
    }


def bank_fees(exp: pd.DataFrame) -> dict:
    """Frais bancaires : total, nombre, part des dépenses et détail."""
    fees = exp[exp["category"] == config.BANK_FEES_CATEGORY].sort_values("date", ascending=False)
    total = float(fees["amount"].sum())
    return {
        "total": total,
        "count": int(len(fees)),
        "share_pct": _pct(total, float(exp["amount"].sum())),
        "detail": fees[["date", "label", "amount"]],
        "ops": fees.reset_index(drop=True),
    }


def top_expenses(exp: pd.DataFrame, n: int = 10) -> pd.DataFrame:
    """Les N plus grosses dépenses (opérations) de la période."""
    cols = ["Date", "Libellé", "Catégorie", "Sous-catégorie", "Montant"]
    if exp.empty:
        return pd.DataFrame(columns=cols)
    top = exp.nlargest(n, "amount")
    return pd.DataFrame({
        "Date": top["date"].dt.date,
        "Libellé": top["label"],
        "Catégorie": top["category"],
        "Sous-catégorie": top["subcategory"].where(top["subcategory"] != "", None),
        "Montant": top["amount"],
    }).reset_index(drop=True)


def unusual_expenses(
    exp_all: pd.DataFrame,
    exp_sel: pd.DataFrame,
    n_std: float = config.DEFAULT_OUTLIER_STD,
    min_ops: int = config.OUTLIER_MIN_OPERATIONS,
) -> pd.DataFrame:
    """Opérations dépassant la moyenne de leur catégorie de plus de `n_std` écarts-types."""
    cols = ["date", "label", "category", "amount", "Seuil", "norm"]
    stats = exp_all.groupby("category")["amount"].agg(["mean", "std", "size"])
    stats = stats[(stats["size"] >= min_ops) & stats["std"].notna()]
    stats["Seuil"] = stats["mean"] + n_std * stats["std"]
    merged = exp_sel.join(stats["Seuil"], on="category", how="inner")
    out = merged[merged["amount"] > merged["Seuil"]]
    extra = [c for c in out.columns if c not in cols]
    return out.sort_values("amount", ascending=False)[cols + extra].reset_index(drop=True)


def category_summary(
    exp: pd.DataFrame, categories: list[str], inc: pd.DataFrame | None = None
) -> pd.DataFrame:
    """Total (net de remboursements éventuels), nombre d'opérations, moyenne et part par catégorie."""
    g = exp.groupby("category")["amount"].agg(Total="sum", Opérations="size", Moyenne="mean")
    g = g.reindex(list(dict.fromkeys(categories + g.index.tolist()))).fillna(0.0)
    ref_by_cat = refunds_by_category(inc)
    if not ref_by_cat.empty:
        ded = g.index.to_series().map(ref_by_cat).fillna(0.0)
        g["Total"] = (g["Total"] - ded).clip(lower=0.0)
    total = g["Total"].sum()
    g["Part (%)"] = g["Total"] / total * 100 if total else 0.0
    g["Opérations"] = g["Opérations"].astype(int)
    g.index.name = "Catégorie"
    return g.sort_values("Total", ascending=False).reset_index()


def income_summary(inc: pd.DataFrame, categories: list[str] | None = None) -> pd.DataFrame:
    """Total, nombre d'opérations, moyenne et part par catégorie de revenu."""
    cols = ["Catégorie", "Total", "Opérations", "Moyenne", "Part (%)"]
    if inc.empty or "category" not in inc:
        return pd.DataFrame(columns=cols)
    g = inc.groupby("category")["amount"].agg(Total="sum", Opérations="size", Moyenne="mean")
    if categories:
        g = g.reindex(list(dict.fromkeys(categories + g.index.tolist()))).fillna(0.0)
    total = g["Total"].sum()
    g["Part (%)"] = g["Total"] / total * 100 if total else 0.0
    g["Opérations"] = g["Opérations"].astype(int)
    g.index.name = "Catégorie"
    return g.sort_values("Total", ascending=False).reset_index()


def tags_summary(exp: pd.DataFrame) -> pd.DataFrame:
    """Synthèse par tag sur les dépenses : opérations, total, moyenne, catégorie principale et dates."""
    cols = ["Tag", "Opérations", "Total", "Moyenne", "Part (%)", "Catégorie principale", "Dernière date"]
    if exp.empty or "tags" not in exp:
        return pd.DataFrame(columns=cols)
    tagged = exp[exp["tags"].fillna("") != ""].copy()
    if tagged.empty:
        return pd.DataFrame(columns=cols)
    tagged["_tag_list"] = tagged["tags"].map(lambda s: [t.strip() for t in str(s).split(",") if t.strip()])
    exploded = tagged.explode("_tag_list").rename(columns={"_tag_list": "Tag"})
    exploded = exploded[exploded["Tag"].notna() & (exploded["Tag"] != "")]
    if exploded.empty:
        return pd.DataFrame(columns=cols)
    grp = exploded.groupby("Tag").agg(
        Opérations=("amount", "size"),
        Total=("amount", "sum"),
        Moyenne=("amount", "mean"),
        **{
            "Catégorie principale": ("category", lambda s: s.mode().iloc[0] if not s.empty else ""),
            "Dernière date": ("date", "max"),
        },
    ).reset_index()
    grand_total = float(exp["amount"].sum())
    grp["Part (%)"] = grp["Total"] / grand_total * 100 if grand_total > 0 else 0.0
    return grp[cols].sort_values("Total", ascending=False).reset_index(drop=True)


def subcategory_summary(exp: pd.DataFrame) -> pd.DataFrame:
    """Total, opérations et part par (catégorie, sous-catégorie) ; vide = « Sans sous-catégorie »."""
    cols = ["category", "sub", "Opérations", "total", "Part (%)"]
    if exp.empty or "subcategory" not in exp:
        return pd.DataFrame(columns=cols)
    sub = exp["subcategory"].replace("", config.NO_SUBCATEGORY)
    g = exp.assign(sub=sub).groupby(["category", "sub"])["amount"].agg(total="sum", Opérations="size")
    g = g.reset_index()
    g["Part (%)"] = g["total"] / g["total"].sum() * 100 if g["total"].sum() else 0.0
    return g.sort_values(["category", "total"], ascending=[True, False])[cols].reset_index(drop=True)


def other_table(exp: pd.DataFrame) -> pd.DataFrame:
    """Dépenses « Autre » regroupées par libellé normalisé (occurrences et total)."""
    other = exp[exp["category"] == config.OTHER_CATEGORY]
    if other.empty:
        return pd.DataFrame(columns=["norm", "Libellé", "Occurrences", "Total"])
    grp = other.groupby("norm").agg(
        Libellé=("label", "last"), Occurrences=("amount", "size"), Total=("amount", "sum")
    )
    return grp.sort_values("Total", ascending=False).reset_index()


def budget_status(
    exp: pd.DataFrame, budgets: dict[str, float], n_months: int, inc: pd.DataFrame | None = None
) -> pd.DataFrame:
    """Dépenses (nettes de remboursements) vs budget cumulé (budget mensuel × nombre de mois sélectionnés)."""
    spent = exp.groupby("category")["amount"].sum()
    ref_by_cat = refunds_by_category(inc)
    rows = []
    for cat, monthly in budgets.items():
        if monthly <= 0:
            continue
        budget = monthly * max(n_months, 1)
        s = max(float(spent.get(cat, 0.0)) - float(ref_by_cat.get(cat, 0.0)), 0.0)
        pct = s / budget * 100
        status = (
            "Dépassé" if pct > config.BUDGET_ALERT_PCT
            else "Attention" if pct > config.BUDGET_WARN_PCT
            else "OK"
        )
        rows.append(
            {"Catégorie": cat, "Budget / mois": monthly, "Dépensé": s, "Budget": budget, "Écart": budget - s,
             "Utilisation (%)": pct, "Statut": status}
        )
    return pd.DataFrame(
        rows, columns=["Catégorie", "Budget / mois", "Dépensé", "Budget", "Écart", "Utilisation (%)", "Statut"]
    )
