"""Nettoyage : dates, montants, normalisation des libellés, mois incomplets.

Module de calcul pur (sans Streamlit).
"""
from __future__ import annotations

import re
import unicodedata

import pandas as pd

# Espaces insécables, fines, etc. et signes moins typographiques
_SPACES = re.compile(r"[\s\u00a0\u202f\u2009\u2007]+")
_MINUS_CHARS = ("\u2212", "\u2013", "\u2014", "\u2012")
_DATE_RE = re.compile(r"\b\d{1,2}[/.\-]\d{1,2}(?:[/.\-]\d{2,4})?\b")
_NON_ALNUM = re.compile(r"[^a-z0-9]+")

# Tolérance (en jours) pour déclarer un mois « partiel »
PARTIAL_TOLERANCE_DAYS = 3


def strip_accents(text: str) -> str:
    """Supprime les accents d'une chaîne."""
    return "".join(
        c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn"
    )


def fold_text(text: str) -> str:
    """Minuscules, sans accents, ponctuation remplacée par des espaces, espaces condensés."""
    text = strip_accents(str(text).lower())
    return _NON_ALNUM.sub(" ", text).strip()


def normalize_label(label: str) -> str:
    """Libellé normalisé pour comparaison : sans dates, chiffres ni références."""
    text = strip_accents(str(label).lower())
    text = _DATE_RE.sub(" ", text)
    tokens = _NON_ALNUM.sub(" ", text).split()
    kept = [t for t in tokens if not any(ch.isdigit() for ch in t)]
    return " ".join(kept) or "(inconnu)"


def normalize_labels(series: pd.Series) -> pd.Series:
    """Normalise une série de libellés (calcul sur les valeurs uniques)."""
    uniques = series.astype(str).unique()
    mapping = {u: normalize_label(u) for u in uniques}
    return series.astype(str).map(mapping)


def parse_amounts(series: pd.Series) -> pd.Series:
    """Convertit une colonne de montants texte en nombres (NaN si invalide)."""
    if pd.api.types.is_numeric_dtype(series):
        return pd.to_numeric(series, errors="coerce")
    s = series.astype(str)
    for ch in _MINUS_CHARS:
        s = s.str.replace(ch, "-", regex=False)
    s = s.str.replace(_SPACES, "", regex=True)
    s = s.str.replace(r"^\((.*)\)$", r"-\1", regex=True)  # notation comptable (12,50)
    s = s.str.replace(r"(?i)€|eur(?:os?)?", "", regex=True)
    # « 1.234,56 » : le point est un séparateur de milliers quand une virgule suit
    has_both = s.str.contains(",", regex=False) & s.str.contains(".", regex=False)
    s = s.where(~has_both, s.str.replace(".", "", regex=False))
    s = s.str.replace(",", ".", regex=False).str.replace("+", "", regex=False)
    return pd.to_numeric(s, errors="coerce")


def parse_dates(series: pd.Series) -> pd.Series:
    """Convertit une colonne de dates en datetime (jour en premier)."""
    s = series.astype(str).str.strip()
    iso = s.str.match(r"^\d{4}-\d{2}-\d{2}")
    parsed = pd.to_datetime(s, dayfirst=True, errors="coerce", format="mixed")
    if iso.any():  # les dates ISO ne doivent pas être inversées par dayfirst
        parsed = parsed.where(~iso, pd.to_datetime(s.where(iso), errors="coerce", format="mixed"))
    return parsed.dt.normalize()


def split_amounts(raw: pd.DataFrame, debit_col: str | None, credit_col: str | None) -> pd.Series:
    """Montant signé à partir de colonnes Débit et Crédit séparées.

    Crédit = positif, débit = négatif, quel que soit le signe saisi dans le fichier.
    Une cellule vide compte pour 0 ; si les deux sont vides, la ligne est invalide (NaN).
    """
    nan = pd.Series(float("nan"), index=raw.index)
    debit = parse_amounts(raw[debit_col]) if debit_col else nan
    credit = parse_amounts(raw[credit_col]) if credit_col else nan
    amount = credit.abs().fillna(0.0) - debit.abs().fillna(0.0)
    return amount.where(~(debit.isna() & credit.isna()))


def clean_frame(
    raw: pd.DataFrame,
    date_col: str,
    label_col: str,
    amount_col: str | None = None,
    debit_col: str | None = None,
    credit_col: str | None = None,
    bank_col: str | None = None,
    ref_col: str | None = None,
):
    """Applique le mapping de colonnes puis convertit dates et montants.

    Le montant vient soit d'une colonne signée (`amount_col`), soit de colonnes
    `debit_col` / `credit_col`. `bank_col` (optionnel) conserve la catégorie fournie
    par la banque, `ref_col` (optionnel) la référence de l'opération. Renvoie
    (DataFrame[date, label, amount, ref(, bank_category)], nombre de lignes ignorées).
    Les lignes à montant nul sont écartées sans être comptées.
    """
    if debit_col or credit_col:
        amounts = split_amounts(raw, debit_col, credit_col)
    else:
        amounts = parse_amounts(raw[amount_col])
    amounts = amounts.round(2)
    out = pd.DataFrame(
        {
            "date": parse_dates(raw[date_col]),
            "label": raw[label_col].fillna("").astype(str).str.strip(),
            "amount": amounts,
        }
    )
    out["ref"] = raw[ref_col].fillna("").astype(str).str.strip() if ref_col else ""
    if bank_col:
        out["bank_category"] = raw[bank_col].fillna("").astype(str).str.strip()
    invalid = out["date"].isna() | out["amount"].isna()
    n_invalid = int(invalid.sum())
    out = out[~invalid & (out["amount"] != 0)].reset_index(drop=True)
    return out, n_invalid


def split_flows(ops: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Sépare dépenses (négatifs -> valeur absolue) et revenus (positifs)."""
    expenses = ops[ops["amount"] < 0].copy()
    expenses["amount"] = expenses["amount"].abs()
    incomes = ops[ops["amount"] > 0].copy()
    return expenses.reset_index(drop=True), incomes.reset_index(drop=True)


def add_time_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Ajoute les colonnes `month` (AAAA-MM) et `day` (jour du mois)."""
    df = df.copy()
    df["month"] = df["date"].dt.strftime("%Y-%m")
    df["day"] = df["date"].dt.day
    return df


def month_coverage(dates: pd.Series) -> pd.DataFrame:
    """Première/dernière date par mois et indicateurs de mois partiel."""
    if dates.empty:
        return pd.DataFrame(columns=["month", "first", "last", "partial_start", "partial_end"])
    g = dates.groupby(dates.dt.strftime("%Y-%m")).agg(["min", "max"])
    g.index.name = "month"
    cov = g.reset_index().rename(columns={"min": "first", "max": "last"})
    month_start = pd.to_datetime(cov["month"] + "-01")
    month_end = month_start + pd.offsets.MonthEnd(0)
    cov["month_end"] = month_end
    cov["partial_start"] = False
    cov["partial_end"] = False
    cov.loc[cov.index[0], "partial_start"] = (
        cov.loc[cov.index[0], "first"] - month_start.iloc[0]
    ).days > PARTIAL_TOLERANCE_DAYS
    cov.loc[cov.index[-1], "partial_end"] = (
        month_end.iloc[-1] - cov.loc[cov.index[-1], "last"]
    ).days > PARTIAL_TOLERANCE_DAYS
    return cov


def incomplete_month_warnings(dates: pd.Series) -> list[str]:
    """Messages d'avertissement pour le premier / dernier mois partiels."""
    cov = month_coverage(dates)
    msgs: list[str] = []
    if cov.empty:
        return msgs
    first, last = cov.iloc[0], cov.iloc[-1]
    if first["partial_start"]:
        msgs.append(
            f"Le premier mois ({first['month']}) est incomplet : données à partir du "
            f"{first['first']:%d/%m/%Y}."
        )
    if last["partial_end"]:
        msgs.append(
            f"Le dernier mois ({last['month']}) est incomplet : données jusqu'au "
            f"{last['last']:%d/%m/%Y}."
        )
    return msgs
