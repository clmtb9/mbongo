"""Lecture des CSV (détection séparateur / encodage), mapping et fusion sans doublons."""
from __future__ import annotations

import csv
import hashlib
import io

import pandas as pd

import cleaning
import config

_BOMS = (b"\xef\xbb\xbf",)


def detect_encoding(data: bytes) -> str:
    """Devine l'encodage : utf-8-sig, utf-8, puis cp1252 (compatible latin-1)."""
    if data.startswith(_BOMS[0]):
        return "utf-8-sig"
    try:
        data.decode("utf-8")
        return "utf-8"
    except UnicodeDecodeError:
        pass
    try:
        data.decode("cp1252")
        return "cp1252"
    except UnicodeDecodeError:
        return "latin-1"


def detect_separator(data: bytes, encoding: str) -> str:
    """Devine le séparateur parmi « ; », « , » et tabulation."""
    sample = data[:20000].decode(encoding, errors="replace")
    try:
        return csv.Sniffer().sniff(sample, delimiters=";,\t").delimiter
    except csv.Error:
        lines = [ln for ln in sample.splitlines() if ln.strip()][:10]
        counts = {s: sum(ln.count(s) for ln in lines) for s in (";", ",", "\t")}
        return max(counts, key=counts.get)


def read_csv_bytes(data: bytes, sep: str, encoding: str) -> pd.DataFrame:
    """Lit un CSV en mémoire, toutes colonnes en texte."""
    df = pd.read_csv(
        io.BytesIO(data),
        sep=sep,
        encoding=encoding,
        dtype=str,
        skip_blank_lines=True,
        on_bad_lines="skip",
        engine="python",
    )
    df.columns = [str(c).strip() for c in df.columns]
    return df.dropna(how="all")


def guess_columns(columns: list[str]) -> dict:
    """Pré-sélectionne les colonnes d'après leur nom.

    Renvoie l'index proposé pour `date`, `amount`, `label`, et pour `debit` / `credit`
    (None si aucune colonne ne porte ce nom) ; `split` vaut True quand le fichier
    semble avoir des colonnes Débit/Crédit séparées plutôt qu'une colonne Montant.
    """
    folded = [cleaning.fold_text(c) for c in columns]
    used: set[int] = set()

    def find(field: str) -> int | None:
        for hint in config.COLUMN_HINTS[field]:
            for i, name in enumerate(folded):
                if i not in used and hint in name:
                    return i
        return None

    result: dict = {}
    for field in ("date", "debit", "credit"):
        idx = find(field)
        if idx is not None:
            used.add(idx)
        result[field] = idx
    amount = find("amount")
    if amount is not None:
        used.add(amount)
    result["split"] = amount is None and result["debit"] is not None and result["credit"] is not None
    label = find("label")
    if label is None:
        label = next((i for i in range(len(columns)) if i not in used), 0)
    used.add(label)
    if amount is None:  # pas de colonne « Montant » : simple proposition (ignorée en mode Débit/Crédit)
        amount = next((i for i in range(len(columns)) if i not in used), 0)
        if not result["split"]:
            used.add(amount)
    result["amount"], result["label"] = amount, label
    if result["date"] is None:
        result["date"] = 0
    result["bank"] = find("bank")
    result["ref"] = find("ref")
    return result


def profile_signature(columns: list[str]) -> str:
    """Empreinte du « type de fichier » : identique pour deux exports de même en-tête."""
    key = "|".join(cleaning.fold_text(c) for c in columns)
    return hashlib.sha1(key.encode("utf-8")).hexdigest()[:16]


def merge_files(frames: list[tuple[str, pd.DataFrame]]) -> tuple[pd.DataFrame, list[dict]]:
    """Fusionne plusieurs fichiers nettoyés sans doublons.

    Deux opérations sont identiques si leur référence, leur date et leur montant sont
    exactement les mêmes. Sans référence, la clé est (date, libellé, montant). Pour chaque
    clé on conserve le plus grand nombre d'occurrences observé dans un seul fichier :
    les chevauchements entre exports disparaissent sans effacer deux opérations
    identiques légitimes. Renvoie (opérations fusionnées, détail par fichier).
    """
    if not frames:
        return pd.DataFrame(columns=["date", "label", "amount", "ref", "file"]), []
    parts = []
    for key, df in frames:
        part = df.copy()
        part["file"] = key
        if "ref" not in part:
            part["ref"] = ""
        part["ref"] = part["ref"].fillna("")
        part["_key"] = part["ref"].where(part["ref"] != "", "label:" + part["label"])
        part["occ"] = part.groupby(["date", "amount", "_key"]).cumcount()
        parts.append(part)
    all_rows = pd.concat(parts, ignore_index=True)
    if "bank_category" in all_rows:
        all_rows["bank_category"] = all_rows["bank_category"].fillna("")
    dup = all_rows.duplicated(subset=["date", "amount", "_key", "occ"], keep="first")
    merged = all_rows[~dup].drop(columns=["occ", "_key"]).sort_values("date", kind="stable")
    removed = all_rows[dup].groupby("file").size()
    info = [
        {"id": key, "Lignes valides": len(df), "Doublons retirés": int(removed.get(key, 0))}
        for key, df in frames
    ]
    return merged.reset_index(drop=True), info
