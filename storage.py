"""Lecture / écriture des fichiers JSON locaux (règles, budgets, corrections, tags)."""
from __future__ import annotations

import copy
import hashlib
import io
import json
import zipfile
from pathlib import Path
from typing import Any

import pandas as pd

import colors
import config


def ensure_data_dir() -> None:
    """Crée le dossier data/ s'il n'existe pas."""
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)


def load_json(path, default: Any) -> Any:
    """Charge un JSON ; renvoie `default` si le fichier est absent ou corrompu."""
    try:
        with open(path, "r", encoding="utf-8-sig") as fh:  # tolère un BOM ajouté par un éditeur
            return json.load(fh)
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return copy.deepcopy(default)


def save_json(path, data: Any) -> bool:
    """Sauvegarde un JSON (écriture atomique). Renvoie False en cas d'erreur."""
    try:
        ensure_data_dir()
        tmp = path.with_suffix(path.suffix + ".tmp")
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
        tmp.replace(path)
        return True
    except OSError:
        return False


def load_rules() -> dict[str, list[str]]:
    """Règles de catégorisation (dict ordonné catégorie -> mots-clés)."""
    data = load_json(config.RULES_FILE, None)
    valid = isinstance(data, dict) and all(
        isinstance(k, str) and isinstance(v, list) for k, v in data.items()
    )
    if not valid or not data:
        return copy.deepcopy(config.DEFAULT_RULES)
    out = {k: [str(w) for w in v] for k, v in data.items()}
    origins = load_origins()
    sav_orig = config.ROLE_DEFAULTS["savings"]
    sav_curr = next((n for n, o in origins.items() if o == sav_orig), sav_orig)
    if sav_curr not in out and sav_orig not in out:
        out = {sav_curr: list(config.DEFAULT_RULES[sav_orig]), **out}
    elif sav_curr in out and not out[sav_curr]:
        out[sav_curr] = list(config.DEFAULT_RULES[sav_orig])
    return out


def save_rules(rules: dict[str, list[str]]) -> bool:
    return save_json(config.RULES_FILE, rules)


def load_income_rules() -> dict[str, list[str]]:
    """Règles de catégorisation des revenus (dict ordonné catégorie -> mots-clés)."""
    data = load_json(config.INCOME_RULES_FILE, None)
    valid = isinstance(data, dict) and all(
        isinstance(k, str) and isinstance(v, list) for k, v in data.items()
    )
    if not valid or not data:
        return copy.deepcopy(config.DEFAULT_INCOME_RULES)
    return {k: [str(w) for w in v] for k, v in data.items()}


def save_income_rules(rules: dict[str, list[str]]) -> bool:
    return save_json(config.INCOME_RULES_FILE, rules)


def reset_income_rules() -> dict[str, list[str]]:
    """Restaure les règles de revenus par défaut et les sauvegarde."""
    rules = copy.deepcopy(config.DEFAULT_INCOME_RULES)
    save_income_rules(rules)
    return rules


def load_refunds() -> dict[str, str]:
    """Remboursements rattachés à une catégorie de dépense : clé (`tx_id` ou `norm`) -> catégorie."""
    data = load_json(config.REFUNDS_FILE, {})
    if not isinstance(data, dict):
        return {}
    return {str(k): str(v) for k, v in data.items() if str(v).strip()}


def save_refunds(refunds: dict[str, str]) -> bool:
    return save_json(config.REFUNDS_FILE, {k: v for k, v in refunds.items() if v})


def load_origins() -> dict[str, str]:
    """Historique des renommages : nom actuel -> nom d'origine de la catégorie."""
    data = load_json(config.ORIGINS_FILE, {})
    out = {str(k): str(v) for k, v in data.items()} if isinstance(data, dict) else {}
    sav_orig = config.ROLE_DEFAULTS["savings"]
    if sav_orig not in out.values():
        raw_rules = load_json(config.RULES_FILE, {})
        if isinstance(raw_rules, dict) and "Mouvements" in raw_rules and sav_orig not in raw_rules:
            out["Mouvements"] = sav_orig
    return out


def save_origins(origins: dict[str, str]) -> bool:
    return save_json(config.ORIGINS_FILE, origins)


def load_colors() -> dict[str, str]:
    """Pastilles choisies par l'utilisateur : nom d'origine de la catégorie -> emoji de la palette."""
    data = load_json(config.COLORS_FILE, {})
    if not isinstance(data, dict):
        return {}
    return {str(k): v for k, v in data.items() if v in config.COLOR_PALETTE}


def save_colors(overrides: dict[str, str]) -> bool:
    return save_json(config.COLORS_FILE, overrides)


def set_category_color(category: str, emoji: str | None) -> None:
    """Change la couleur d'une catégorie (None = couleur par défaut) et l'applique aussitôt."""
    overrides = load_colors()
    key = config.origin_of(category)
    if emoji in config.COLOR_PALETTE:
        overrides[key] = emoji
    else:
        overrides.pop(key, None)
    save_colors(overrides)
    colors.apply_overrides(overrides)


def rename_category(old: str, new: str) -> None:
    """Renomme une catégorie partout : règles, corrections, budgets, sous-catégories, banque, historique.

    Le nom d'origine est conservé pour garder sa couleur, sa pastille et son rôle (catégorie par défaut,
    charges fixes, frais bancaires) ; `config.apply_origins` doit être rappelé ensuite.
    """
    rules = load_rules()
    if old in rules:
        save_rules({(new if k == old else k): v for k, v in rules.items()})
    save_corrections({k: (new if v == old else v) for k, v in load_corrections().items()})
    save_budgets({(new if k == old else k): v for k, v in load_budgets().items()})
    save_subcat_list({(new if k == old else k): v for k, v in load_subcat_list().items()})
    save_bank_map({k: (new if v == old else v) for k, v in load_bank_map().items()})
    save_refunds({k: (new if v == old else v) for k, v in load_refunds().items()})
    origins = load_origins()
    origins[new] = origins.pop(old, old)
    save_origins(origins)
    config.apply_origins(origins)


def reset_rules() -> dict[str, list[str]]:
    """Restaure les règles par défaut et les sauvegarde."""
    rules = copy.deepcopy(config.DEFAULT_RULES)
    save_rules(rules)
    save_origins({})  # les noms d'origine redeviennent les noms actuels
    config.apply_origins({})
    return rules


def load_budgets() -> dict[str, float]:
    data = load_json(config.BUDGETS_FILE, {})
    if not isinstance(data, dict):
        return {}
    out = {}
    for k, v in data.items():
        try:
            out[str(k)] = float(v)
        except (TypeError, ValueError):
            continue
    return out


def save_budgets(budgets: dict[str, float]) -> bool:
    return save_json(config.BUDGETS_FILE, budgets)


def load_corrections() -> dict[str, str]:
    data = load_json(config.CORRECTIONS_FILE, {})
    if not isinstance(data, dict):
        return {}
    return {str(k): str(v) for k, v in data.items()}


def save_corrections(corrections: dict[str, str]) -> bool:
    return save_json(config.CORRECTIONS_FILE, corrections)


def load_import_profiles() -> dict[str, dict]:
    """Derniers choix d'import (encodage, séparateur, colonnes) par type de fichier."""
    data = load_json(config.IMPORTS_FILE, {})
    if not isinstance(data, dict):
        return {}
    return {k: v for k, v in data.items() if isinstance(k, str) and isinstance(v, dict)}


def save_import_profiles(profiles: dict[str, dict]) -> bool:
    return save_json(config.IMPORTS_FILE, profiles)


def load_bank_map() -> dict[str, str]:
    """Correspondances saisies : catégorie de la banque (normalisée) -> catégorie maison."""
    data = load_json(config.BANK_MAP_FILE, {})
    if not isinstance(data, dict):
        return {}
    return {str(k): str(v) for k, v in data.items()}


def save_bank_map(bank_map: dict[str, str]) -> bool:
    return save_json(config.BANK_MAP_FILE, bank_map)


def load_subcats() -> dict[str, str]:
    """Sous-catégories modifiées à la main : libellé normalisé -> sous-catégorie."""
    data = load_json(config.SUBCATS_FILE, {})
    return {str(k): str(v) for k, v in data.items()} if isinstance(data, dict) else {}


def save_subcats(subcats: dict[str, str]) -> bool:
    return save_json(config.SUBCATS_FILE, subcats)


def load_subcat_list() -> dict[str, list[str]]:
    """Sous-catégories créées par l'utilisateur : catégorie -> liste de sous-catégories."""
    data = load_json(config.SUBCAT_LIST_FILE, {})
    if not isinstance(data, dict):
        return {}
    return {str(k): [str(s) for s in v] for k, v in data.items() if isinstance(v, list)}


def save_subcat_list(subcat_list: dict[str, list[str]]) -> bool:
    return save_json(config.SUBCAT_LIST_FILE, subcat_list)


def load_recurrence_flags() -> dict[str, bool]:
    """Marquages manuels : libellé normalisé -> True (récurrent) ou False (ponctuel)."""
    data = load_json(config.RECURRENCE_FILE, {})
    if not isinstance(data, dict):
        return {}
    return {str(k): bool(v) for k, v in data.items() if isinstance(v, bool)}


def save_recurrence_flags(flags: dict[str, bool]) -> bool:
    return save_json(config.RECURRENCE_FILE, flags)


def load_tags() -> dict:
    """Tags des transactions : `tx` (par opération), `norm` (par libellé normalisé), `known` (liste de tous les tags)."""
    default = {"tx": {}, "norm": {}, "known": []}
    data = load_json(config.TAGS_FILE, default)
    if not isinstance(data, dict):
        return default
    tx = {
        str(k): [str(t).strip() for t in v if str(t).strip()]
        for k, v in data.get("tx", {}).items() if isinstance(v, list)
    }
    norm = {
        str(k): [str(t).strip() for t in v if str(t).strip()]
        for k, v in data.get("norm", {}).items() if isinstance(v, list)
    }
    known_raw = data.get("known", [])
    known_set = {str(t).strip() for t in (known_raw if isinstance(known_raw, list) else []) if str(t).strip()}
    for lst in (*tx.values(), *norm.values()):
        known_set.update(lst)
    return {"tx": tx, "norm": norm, "known": sorted(known_set, key=str.casefold)}


def save_tags(tags: dict) -> bool:
    return save_json(config.TAGS_FILE, tags)


# ----------------------------------------------------------------------------
# Mémoire des fichiers importés : une copie nettoyée par fichier + un index JSON
# ----------------------------------------------------------------------------
def load_sources_manifest() -> dict[str, dict]:
    """Index des fichiers importés : id -> {name, imported_at, rows, invalid, mapping}."""
    data = load_json(config.SOURCES_FILE, {})
    if not isinstance(data, dict):
        return {}
    return {k: v for k, v in data.items() if isinstance(v, dict)}


def sources_signature() -> str:
    """Empreinte de la mémoire (sert de clé de cache quand les fichiers changent)."""
    raw = json.dumps(load_sources_manifest(), sort_keys=True).encode("utf-8")
    return hashlib.sha1(raw).hexdigest()


def _source_path(source_id: str):
    return config.SOURCES_DIR / f"{source_id}.csv"


def save_source(source_id: str, meta: dict, frame: pd.DataFrame) -> bool:
    """Enregistre (ou remplace) un fichier nettoyé et met à jour l'index."""
    try:
        config.SOURCES_DIR.mkdir(parents=True, exist_ok=True)
        path = _source_path(source_id)
        tmp = path.with_suffix(".tmp")
        frame.to_csv(tmp, index=False, encoding="utf-8")
        tmp.replace(path)
    except OSError:
        return False
    manifest = load_sources_manifest()
    manifest[source_id] = {**meta, "rows": int(len(frame))}
    return save_json(config.SOURCES_FILE, manifest)


def load_source_frame(source_id: str) -> pd.DataFrame | None:
    """Relit un fichier mémorisé ; None s'il est absent ou corrompu."""
    try:
        df = pd.read_csv(_source_path(source_id), dtype=str, keep_default_na=False, encoding="utf-8")
        df["date"] = pd.to_datetime(df["date"], errors="coerce")
        df["amount"] = pd.to_numeric(df["amount"], errors="coerce")
        return df.dropna(subset=["date", "amount"]).reset_index(drop=True)
    except (OSError, KeyError, ValueError, pd.errors.ParserError, pd.errors.EmptyDataError):
        return None


def delete_source(source_id: str) -> None:
    """Oublie un fichier importé."""
    manifest = load_sources_manifest()
    if manifest.pop(source_id, None) is not None:
        save_json(config.SOURCES_FILE, manifest)
    try:
        _source_path(source_id).unlink()
    except OSError:
        pass


def export_backup_zip() -> bytes:
    """Exporte l'intégralité du dossier `data/` (configurations JSON + fichiers CSV mémorisés) en archive ZIP."""
    ensure_data_dir()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(config.DATA_DIR.rglob("*")):
            if path.is_file() and not path.name.endswith(".tmp"):
                rel = path.relative_to(config.DATA_DIR).as_posix()
                zf.write(path, arcname=rel)
    return buf.getvalue()


def import_backup_zip(data: bytes) -> tuple[bool, str]:
    """Restaure une archive ZIP de sauvegarde dans `data/`. Renvoie `(succès, message)`."""
    ensure_data_dir()
    try:
        with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
            members = [m for m in zf.infolist() if not m.is_dir()]
            if not members:
                return False, "L'archive ZIP est vide."
            valid_entries = []
            for m in members:
                rel = Path(m.filename)
                if rel.is_absolute() or ".." in rel.parts:
                    return False, "Chemin non autorisé dans l'archive ZIP."
                if rel.suffix.lower() not in (".json", ".csv"):
                    continue
                if rel.suffix.lower() == ".json":
                    try:
                        json.loads(zf.read(m).decode("utf-8-sig"))
                    except Exception:
                        return False, f"Fichier JSON invalide dans l'archive : {m.filename}"
                valid_entries.append((m, config.DATA_DIR / rel))
            if not valid_entries:
                return False, "Aucun fichier de sauvegarde Mbongo (.json / .csv) trouvé dans l'archive."
            for m, target in valid_entries:
                target.parent.mkdir(parents=True, exist_ok=True)
                tmp = target.with_suffix(target.suffix + ".tmp")
                tmp.write_bytes(zf.read(m))
                tmp.replace(target)
        return True, f"{len(valid_entries)} fichier(s) restauré(s) avec succès."
    except zipfile.BadZipFile:
        return False, "Le fichier fourni n'est pas une archive ZIP valide."
    except OSError as exc:
        return False, f"Erreur lors de la restauration : {exc}"
