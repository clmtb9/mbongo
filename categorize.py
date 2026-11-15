"""Catégorisation : corrections manuelles, règles par mots-clés (et conditions de montant), catégorie banque, tags."""
from __future__ import annotations

import re

import pandas as pd

import cleaning
import config

_RULE_COND_RE = re.compile(
    r"^(?P<kw>.+?)\s+(?:(?P<op><=|>=|=|<|>)\s*(?P<val>\d+(?:[.,]\d+)?)|(?:=\s*)?(?P<lo>\d+(?:[.,]\d+)?)\s*\.\.\s*(?P<hi>\d+(?:[.,]\d+)?))$"
)
_EPS = 0.01


def parse_rule_spec(raw: str) -> tuple[str, str | None, float, float, str] | None:
    """Analyse une ligne de règle : renvoie `(folded_kw, op, v1, v2, raw_clean)` ou None si vide."""
    raw_clean = str(raw).strip()
    if not raw_clean:
        return None
    m = _RULE_COND_RE.match(raw_clean)
    if m:
        kw = cleaning.fold_text(m.group("kw"))
        if kw:
            if m.group("lo") is not None and m.group("hi") is not None:
                lo = float(m.group("lo").replace(",", "."))
                hi = float(m.group("hi").replace(",", "."))
                return kw, "..", min(lo, hi), max(lo, hi), raw_clean
            op = m.group("op")
            val = float(m.group("val").replace(",", "."))
            return kw, op, val, val, raw_clean
    kw = cleaning.fold_text(raw_clean)
    if not kw:
        return None
    return kw, None, 0.0, 0.0, raw_clean


def _amount_matches(amount: float | None, op: str | None, v1: float, v2: float) -> bool:
    if op is None:
        return True
    if amount is None or pd.isna(amount):
        return False
    a = float(amount)
    if op == "=":
        return abs(a - v1) <= _EPS
    if op == "<":
        return a < v1 - _EPS
    if op == "<=":
        return a <= v1 + _EPS
    if op == ">":
        return a > v1 + _EPS
    if op == ">=":
        return a >= v1 - _EPS
    if op == "..":
        return (v1 - _EPS) <= a <= (v2 + _EPS)
    return True


def _compile_rules(rules: dict[str, list[str]]) -> list[tuple[str, list[tuple[str, str | None, float, float, str]]]]:
    """Normalise les mots-clés et conditions de montant ; l'ordre du dictionnaire fixe la priorité."""
    compiled = []
    for category, keywords in rules.items():
        specs = [s for k in keywords if (s := parse_rule_spec(k)) is not None]
        compiled.append((category, specs))
    return compiled


def _has_keyword(text: str, keywords: list[str]) -> bool:
    """Vrai si un mot-clé apparaît en début de mot dans le texte."""
    padded = f" {cleaning.fold_text(text)} "
    return any(f" {kw}" in padded for kw in keywords)


def match_rule_detail(
    norm_label: str, rules: dict[str, list[str]], amount: float | None = None
) -> tuple[str | None, str | None]:
    """Renvoie `(catégorie, règle_brute)` pour la première règle qui correspond, ou `(None, None)`."""
    padded = f" {cleaning.fold_text(norm_label)} "
    for category, specs in _compile_rules(rules):
        for kw, op, v1, v2, raw_clean in specs:
            if f" {kw}" in padded and _amount_matches(amount, op, v1, v2):
                return category, raw_clean
    return None, None


def match_category(
    norm_label: str,
    compiled: list[tuple[str, list[tuple[str, str | None, float, float, str]]]],
    amount: float | None = None,
    default_cat: str | None = None,
) -> str:
    """Première catégorie dont une règle (mot-clé + condition de montant éventuelle) correspond."""
    padded = f" {cleaning.fold_text(norm_label)} "
    for category, specs in compiled:
        for kw, op, v1, v2, _ in specs:
            if f" {kw}" in padded and _amount_matches(amount, op, v1, v2):
                return category
    return default_cat if default_cat is not None else config.OTHER_CATEGORY


def map_bank_category(
    bank_category: str, available: list[str], overrides: dict[str, str] | None = None
) -> str | None:
    """Catégorie « maison » correspondant à une catégorie de la banque (None si inconnue).

    Une correspondance saisie par l'utilisateur prime sur la table indicative.
    """
    key = cleaning.fold_text(bank_category)
    if not key:
        return None
    chosen = (overrides or {}).get(key)
    if chosen:
        return chosen
    for original, hints in config.BANK_CATEGORY_HINTS.items():
        category = config.current_name(original)  # la catégorie a pu être renommée
        if category in available and _has_keyword(key, hints):
            return category
    return None


def tx_key(date, label: str, amount: float, ref: str = "") -> str:
    """Identifiant déterministe d'une transaction individuelle."""
    dt_str = pd.Timestamp(date).strftime("%Y-%m-%d")
    ref_str = "" if ref is None or (isinstance(ref, float) and pd.isna(ref)) else str(ref).strip()
    return f"{dt_str}|{float(amount):.2f}|{str(label).strip()}|{ref_str}"


def ensure_tx_id(df: pd.DataFrame) -> pd.DataFrame:
    """Garantit la présence de la colonne `tx_id` sur `df`."""
    if "tx_id" in df:
        return df
    df = df.copy()
    if df.empty:
        df["tx_id"] = pd.Series(dtype=str)
        return df
    refs = df["ref"].fillna("") if "ref" in df else pd.Series("", index=df.index)
    dates = df["date"].dt.strftime("%Y-%m-%d")
    amounts = df["amount"].map(lambda v: f"{float(v):.2f}")
    labels = df["label"].fillna("").astype(str).str.strip()
    df["tx_id"] = dates + "|" + amounts + "|" + labels + "|" + refs.astype(str).str.strip()
    return df


def categorize(
    df: pd.DataFrame,
    rules: dict[str, list[str]],
    corrections: dict[str, str],
    bank_map: dict[str, str] | None = None,
) -> pd.DataFrame:
    """Ajoute `category` : correction par opération (`tx_id`) > correction par `norm` > règles > banque > Autre."""
    df = ensure_tx_id(df.copy())
    if df.empty:
        df["category"] = pd.Series(dtype=str)
        df["flow"] = pd.Series(dtype=str)
        df["refund_category"] = pd.Series(dtype=str)
        return df
    compiled = _compile_rules(rules)
    has_amt_cond = any(op is not None for _, specs in compiled for _, op, _, _, _ in specs)
    available = list(rules)
    if "bank_category" not in df:
        df["bank_category"] = ""

    if has_amt_cond:
        triples = df[["norm", "bank_category", "amount"]].drop_duplicates()
        mapping_3 = {}
        for norm, bank, amt in zip(triples["norm"], triples["bank_category"], triples["amount"]):
            cat = corrections.get(norm)
            if not cat:
                cat = match_category(norm, compiled, amt)
                if cat == config.OTHER_CATEGORY:
                    cat = map_bank_category(bank, available, bank_map) or config.OTHER_CATEGORY
            mapping_3[(norm, bank, amt)] = cat
        base_cats = pd.Series(
            [mapping_3[k] for k in zip(df["norm"], df["bank_category"], df["amount"])],
            index=df.index,
        )
    else:
        pairs = df[["norm", "bank_category"]].drop_duplicates()
        mapping = {}
        for norm, bank in zip(pairs["norm"], pairs["bank_category"]):
            cat = corrections.get(norm)
            if not cat:
                cat = match_category(norm, compiled)
                if cat == config.OTHER_CATEGORY:
                    cat = map_bank_category(bank, available, bank_map) or config.OTHER_CATEGORY
            mapping[(norm, bank)] = cat
        base_cats = pd.Series(
            [mapping[k] for k in zip(df["norm"], df["bank_category"])],
            index=df.index,
        )

    if corrections:
        tx_override = df["tx_id"].map(corrections)
        base_cats = base_cats.where(tx_override.isna(), tx_override)
    df["category"] = base_cats
    df["flow"] = "exp"
    df["refund_category"] = ""
    return df


def add_subcategory(df: pd.DataFrame, subcat_map: dict[str, str] | None = None) -> pd.DataFrame:
    """Ajoute `subcategory` : valeur par opération (`tx_id`) > par libellé (`norm`) > catégorie banque."""
    df = ensure_tx_id(df.copy())
    base = df["bank_category"] if "bank_category" in df else pd.Series("", index=df.index)
    if subcat_map:
        norm_override = df["norm"].map(subcat_map)
        base = base.where(norm_override.isna(), norm_override)
        tx_override = df["tx_id"].map(subcat_map)
        base = base.where(tx_override.isna(), tx_override)
    df["subcategory"] = base.fillna("").astype(str)
    return df


def resolve_tx_tags(tags_data: dict | None, tid: str, norm: str) -> list[str]:
    """Liste des tags d'une opération : tags propres à `tid` s'ils existent, sinon tags du libellé `norm`."""
    if not tags_data:
        return []
    tx_map = tags_data.get("tx", {})
    if tid in tx_map:
        return list(tx_map[tid])
    return list(tags_data.get("norm", {}).get(norm, []))


def add_tags(df: pd.DataFrame, tags_data: dict | None = None) -> pd.DataFrame:
    """Ajoute `tx_id` et `tags` (chaîne de tags séparés par « , ») à chaque opération."""
    df = ensure_tx_id(df.copy())
    if df.empty:
        df["tags"] = pd.Series(dtype=str)
        return df
    tx_map = (tags_data or {}).get("tx", {})
    norm_map = (tags_data or {}).get("norm", {})
    df["tags"] = [
        ", ".join(tx_map[tid] if tid in tx_map else norm_map.get(n, []))
        for tid, n in zip(df["tx_id"], df["norm"])
    ]
    return df


def categorize_incomes(
    inc: pd.DataFrame,
    income_rules: dict[str, list[str]] | None = None,
    corrections: dict[str, str] | None = None,
    subcat_map: dict[str, str] | None = None,
    tags_data: dict | None = None,
    refunds: dict[str, str] | None = None,
) -> pd.DataFrame:
    """Enrichit les revenus (`inc`) avec `tx_id`, `category`, `subcategory`, `tags`, `refund_category`, `type`, `nature`."""
    inc = ensure_tx_id(inc.copy())
    if inc.empty:
        for col, dtype in (
            ("category", str), ("subcategory", str), ("tags", str),
            ("refund_category", str), ("flow", str), ("type", str), ("nature", str), ("recurrent", bool),
        ):
            inc[col] = pd.Series(dtype=dtype)
        return inc
    rules = income_rules or config.DEFAULT_INCOME_RULES
    compiled = _compile_rules(rules)
    corr = corrections or {}
    inc_cats = set(rules.keys()) | {config.OTHER_INCOME_CATEGORY}

    cats = []
    for tid, norm, amt in zip(inc["tx_id"], inc["norm"], inc["amount"]):
        c = corr.get(tid) or corr.get(norm)
        if not c or c not in inc_cats:
            c = match_category(norm, compiled, amt, default_cat=config.OTHER_INCOME_CATEGORY)
        cats.append(c)
    inc["category"] = cats
    inc = add_subcategory(inc, subcat_map)
    inc = add_tags(inc, tags_data)

    ref_map = refunds or {}
    ref_norm = inc["norm"].map(ref_map)
    ref_tx = inc["tx_id"].map(ref_map)
    inc["refund_category"] = ref_tx.where(ref_tx.notna(), ref_norm).fillna("").astype(str)
    inc["flow"] = "inc"
    inc["recurrent"] = False
    inc["type"] = inc["refund_category"].map(lambda r: f"Remboursement ({r})" if r else "Revenu")
    inc["nature"] = "Revenu"
    return inc


def all_categories(rules: dict[str, list[str]], corrections: dict[str, str] | None = None) -> list[str]:
    """Liste des catégories de dépenses disponibles (règles + Autre + catégories des corrections)."""
    inc_cats = set(config.DEFAULT_INCOME_RULES.keys()) | {config.OTHER_INCOME_CATEGORY}
    cats = list(rules.keys())
    for c in (corrections or {}).values():
        if c not in cats and c not in inc_cats:
            cats.append(c)
    if config.OTHER_CATEGORY not in cats:
        cats.append(config.OTHER_CATEGORY)
    return cats


def all_income_categories(income_rules: dict[str, list[str]] | None = None) -> list[str]:
    """Liste des catégories de revenus disponibles."""
    rules = income_rules or config.DEFAULT_INCOME_RULES
    cats = list(rules.keys())
    if config.OTHER_INCOME_CATEGORY not in cats:
        cats.append(config.OTHER_INCOME_CATEGORY)
    return cats
