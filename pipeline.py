"""Chaîne de traitement complète : fichiers mémorisés -> dépenses / revenus enrichis (sans Streamlit)."""
from __future__ import annotations

import pandas as pd

import categorize
import cleaning
import config
import loader
import recurrence
import storage


def parse_spec(spec: dict) -> tuple[pd.DataFrame, int]:
    """Lit un CSV avec son mapping et renvoie (opérations nettoyées, nombre de lignes ignorées).

    `spec` : data (octets), sep, encoding, date_col, label_col, puis amount_col ou
    debit_col / credit_col, et éventuellement bank_col et ref_col.
    """
    raw = loader.read_csv_bytes(spec["data"], spec["sep"], spec["encoding"])
    return cleaning.clean_frame(
        raw, spec["date_col"], spec["label_col"], spec.get("amount_col"),
        spec.get("debit_col"), spec.get("credit_col"), spec.get("bank_col"), spec.get("ref_col"),
    )


def load_sources() -> tuple[list[dict], list[str]]:
    """Relit tous les fichiers mémorisés (du plus ancien au plus récent)."""
    manifest = storage.load_sources_manifest()
    sources, warnings = [], []
    for sid, meta in sorted(manifest.items(), key=lambda kv: kv[1].get("imported_at", "")):
        frame = storage.load_source_frame(sid)
        if frame is None:
            warnings.append(f"Fichier mémorisé « {meta.get('name', sid)} » illisible : ignoré.")
            continue
        sources.append({"id": sid, "name": meta.get("name", sid), "imported_at": meta.get("imported_at", ""),
                        "invalid": int(meta.get("invalid", 0)), "frame": frame})
    return sources, warnings


def build_from_store(
    rules: dict[str, list[str]],
    corrections: dict[str, str],
    tol_pct: float = config.DEFAULT_AMOUNT_TOLERANCE_PCT,
    bank_map: dict[str, str] | None = None,
    subcat_map: dict[str, str] | None = None,
    rec_flags: dict[str, bool] | None = None,
    tags_data: dict | None = None,
    income_rules: dict[str, list[str]] | None = None,
    refunds: dict[str, str] | None = None,
) -> dict:
    """Construit le jeu de données à partir de la mémoire des fichiers importés."""
    sources, warnings = load_sources()
    data = build_dataset(
        sources, rules, corrections, tol_pct, bank_map, subcat_map, rec_flags, tags_data, income_rules, refunds
    )
    data["warnings"] = warnings + data["warnings"]
    return data


def build_dataset(
    sources: list[dict],
    rules: dict[str, list[str]],
    corrections: dict[str, str],
    tol_pct: float = config.DEFAULT_AMOUNT_TOLERANCE_PCT,
    bank_map: dict[str, str] | None = None,
    subcat_map: dict[str, str] | None = None,
    rec_flags: dict[str, bool] | None = None,
    tags_data: dict | None = None,
    income_rules: dict[str, list[str]] | None = None,
    refunds: dict[str, str] | None = None,
) -> dict:
    """Fusionne (sans doublons), catégorise et étiquette les opérations des `sources`."""
    warnings: list[str] = []
    merged, info = loader.merge_files([(s["id"], s["frame"]) for s in sources])
    by_id = {s["id"]: s for s in sources}
    for row in info:
        src = by_id[row["id"]]
        row["Fichier"], row["Importé le"], row["Lignes ignorées"] = src["name"], src["imported_at"], src["invalid"]
        if src["invalid"]:
            warnings.append(f"{src['name']} : {src['invalid']} ligne(s) ignorée(s) (date ou montant invalide).")
    n_dups = sum(r["Doublons retirés"] for r in info)
    if n_dups:
        warnings.append(f"{n_dups} doublon(s) retiré(s) lors du recoupement des fichiers.")
    if merged.empty:
        empty = merged.assign(
            month="", day=0, norm="", category="", subcategory="", tx_id="", tags="",
            flow="", refund_category="", type="", nature="", recurrent=False,
        )
        return {"exp": empty, "inc": empty, "coverage": cleaning.month_coverage(merged["date"]),
                "subs": pd.DataFrame(), "files_info": info, "warnings": warnings}

    merged["norm"] = cleaning.normalize_labels(merged["label"])
    merged = cleaning.add_time_columns(merged)
    exp, inc = cleaning.split_flows(merged)
    exp = categorize.categorize(exp, rules, corrections, bank_map)
    exp = categorize.add_subcategory(exp, subcat_map)
    exp = categorize.add_tags(exp, tags_data)
    exp = recurrence.tag_recurring(exp, tol_pct, rec_flags)
    inc = categorize.categorize_incomes(inc, income_rules, corrections, subcat_map, tags_data, refunds)
    subs = recurrence.subscriptions_table(exp)

    coverage = cleaning.month_coverage(merged["date"])
    warnings += cleaning.incomplete_month_warnings(merged["date"])
    return {"exp": exp, "inc": inc, "coverage": coverage, "subs": subs,
            "files_info": info, "warnings": warnings}
