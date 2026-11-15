"""Requêtes analytiques exécutées en mémoire sur des DataFrames Pandas (100 % local).

Utilise DuckDB lorsqu'il est disponible (exécution locale PC), avec repli automatique
100 % Pandas lorsque l'application tourne dans le navigateur via WebAssembly (PWA / Stlite).
"""
from __future__ import annotations

import pandas as pd

import config

try:
    import duckdb as _duckdb
except ImportError:
    _duckdb = None


def _run(sql: str, **tables: pd.DataFrame) -> pd.DataFrame:
    """Exécute une requête SQL DuckDB sur des DataFrames enregistrés sous les noms donnés."""
    con = _duckdb.connect(database=":memory:")
    try:
        for name, frame in tables.items():
            con.register(name, frame)
        return con.execute(sql).df()
    finally:
        con.close()


def _real_exp(expenses: pd.DataFrame) -> pd.DataFrame:
    if "category" in expenses:
        return expenses[expenses["category"] != config.SAVINGS_CATEGORY]
    return expenses


def monthly_summary(expenses: pd.DataFrame, incomes: pd.DataFrame) -> pd.DataFrame:
    """Suivi mois par mois : dépenses (hors épargne, nettes de remboursements), revenus et solde."""
    exp = _real_exp(expenses)
    if "refund_category" in incomes and not incomes.empty:
        ref_mask = incomes["refund_category"].fillna("") != ""
        inc = incomes[~ref_mask]
        refs = incomes[ref_mask]
    else:
        inc = incomes
        refs = pd.DataFrame(columns=["month", "amount"])

    if _duckdb is None:
        all_months = sorted(
            set(exp["month"].dropna() if not exp.empty else [])
            | set(inc["month"].dropna() if not inc.empty else [])
            | set(refs["month"].dropna() if not refs.empty else [])
        )
        if not all_months:
            return pd.DataFrame(columns=["month", "depenses", "recurrentes", "ponctuelles", "revenus", "solde"])
        e_tot = exp.groupby("month")["amount"].sum() if not exp.empty else pd.Series(dtype=float)
        e_rec = (
            exp[exp["recurrent"].astype(bool)].groupby("month")["amount"].sum()
            if not exp.empty and "recurrent" in exp else pd.Series(dtype=float)
        )
        r_tot = refs.groupby("month")["amount"].sum() if not refs.empty else pd.Series(dtype=float)
        i_tot = inc.groupby("month")["amount"].sum() if not inc.empty else pd.Series(dtype=float)
        rows = []
        for m in all_months:
            brut = float(e_tot.get(m, 0.0))
            rec = float(e_rec.get(m, 0.0))
            remb = float(r_tot.get(m, 0.0))
            rev = float(i_tot.get(m, 0.0))
            dep = max(brut - remb, 0.0)
            ponct = max(brut - remb - rec, 0.0)
            rows.append({
                "month": m,
                "depenses": dep,
                "recurrentes": rec,
                "ponctuelles": ponct,
                "revenus": rev,
                "solde": rev - dep,
            })
        return pd.DataFrame(rows)

    sql = """
        WITH e AS (
            SELECT month,
                   SUM(amount) AS depenses_brut,
                   SUM(CASE WHEN recurrent THEN amount ELSE 0 END) AS recurrentes
            FROM expenses GROUP BY month
        ),
        r AS (SELECT month, SUM(amount) AS remb FROM refunds GROUP BY month),
        i AS (SELECT month, SUM(amount) AS revenus FROM incomes GROUP BY month)
        SELECT COALESCE(e.month, i.month, r.month) AS month,
               GREATEST(COALESCE(e.depenses_brut, 0) - COALESCE(r.remb, 0), 0) AS depenses,
               COALESCE(e.recurrentes, 0) AS recurrentes,
               GREATEST(COALESCE(e.depenses_brut, 0) - COALESCE(r.remb, 0) - COALESCE(e.recurrentes, 0), 0) AS ponctuelles,
               COALESCE(i.revenus, 0) AS revenus,
               COALESCE(i.revenus, 0) - GREATEST(COALESCE(e.depenses_brut, 0) - COALESCE(r.remb, 0), 0) AS solde
        FROM e
        FULL OUTER JOIN i ON e.month = i.month
        FULL OUTER JOIN r ON COALESCE(e.month, i.month) = r.month
        ORDER BY month
    """
    return _run(sql, expenses=exp, incomes=inc, refunds=refs)


def monthly_by_category(expenses: pd.DataFrame) -> pd.DataFrame:
    """Dépenses par mois et par catégorie."""
    exp = _real_exp(expenses)
    if _duckdb is None:
        if exp.empty:
            return pd.DataFrame(columns=["month", "category", "total"])
        return (
            exp.groupby(["month", "category"], as_index=False)["amount"]
            .sum()
            .rename(columns={"amount": "total"})
            .sort_values(["month", "category"])
            .reset_index(drop=True)
        )
    sql = """
        SELECT month, category, SUM(amount) AS total
        FROM expenses GROUP BY month, category ORDER BY month, category
    """
    return _run(sql, expenses=exp)


def monthly_incomes_by_category(incomes: pd.DataFrame) -> pd.DataFrame:
    """Revenus par mois et par catégorie."""
    if incomes.empty or "category" not in incomes:
        return pd.DataFrame(columns=["month", "category", "total"])
    if _duckdb is None:
        return (
            incomes.groupby(["month", "category"], as_index=False)["amount"]
            .sum()
            .rename(columns={"amount": "total"})
            .sort_values(["month", "category"])
            .reset_index(drop=True)
        )
    sql = """
        SELECT month, category, SUM(amount) AS total
        FROM incomes GROUP BY month, category ORDER BY month, category
    """
    return _run(sql, incomes=incomes)


def monthly_by_nature(expenses: pd.DataFrame) -> pd.DataFrame:
    """Dépenses par mois et par nature (fixe / variable), hors virements d'épargne."""
    exp = _real_exp(expenses)
    if _duckdb is None:
        if exp.empty:
            return pd.DataFrame(columns=["month", "nature", "total"])
        return (
            exp.groupby(["month", "nature"], as_index=False)["amount"]
            .sum()
            .rename(columns={"amount": "total"})
            .sort_values(["month", "nature"])
            .reset_index(drop=True)
        )
    sql = """
        SELECT month, nature, SUM(amount) AS total
        FROM expenses GROUP BY month, nature ORDER BY month, nature
    """
    return _run(sql, expenses=exp)


def type_breakdown(expenses: pd.DataFrame) -> pd.DataFrame:
    """Répartition récurrent vs ponctuel, hors virements d'épargne."""
    exp = _real_exp(expenses)
    if _duckdb is None:
        if exp.empty:
            return pd.DataFrame(columns=["type", "total"])
        return (
            exp.groupby("type", as_index=False)["amount"]
            .sum()
            .rename(columns={"amount": "total"})
            .sort_values("type")
            .reset_index(drop=True)
        )
    sql = "SELECT type, SUM(amount) AS total FROM expenses GROUP BY type ORDER BY type"
    return _run(sql, expenses=exp)
