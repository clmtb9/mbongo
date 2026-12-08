"""Mbongo — point d'entrée : analyse de dépenses bancaires (100 % local).

Lancement :  streamlit run app.py
"""
from __future__ import annotations

import hashlib
import importlib
from datetime import datetime

import streamlit as st

import analytics
import categorize
import charts
import colors
import config
import context
import loader
import pipeline
import recurrence
import storage
from tabs import _categories, _ui, analyses, budgets, overview, settings, subscriptions

for _mod in (config, storage, categorize, recurrence, pipeline, context, analytics, charts, _ui, _categories, overview, budgets, subscriptions, analyses, settings):
    importlib.reload(_mod)

from context import Context
from tabs._ui import (
    apply_theme,
    render_search_and_all_transactions,
    select_period,
    show_notifications,
    show_transaction_dialog,
)

st.set_page_config(page_title="Mbongo", page_icon="./icon.svg", layout="centered", initial_sidebar_state="collapsed")
apply_theme()


# ----------------------------------------------------------------------------
# Fonctions en cache (les calculs eux-mêmes vivent dans les modules sans Streamlit)
# ----------------------------------------------------------------------------
@st.cache_data(show_spinner=False)
def detect_format(data: bytes) -> tuple[str, str]:
    """Encodage et séparateur détectés automatiquement."""
    enc = loader.detect_encoding(data)
    return enc, loader.detect_separator(data, enc)


@st.cache_data(show_spinner=False)
def read_columns(data: bytes, sep: str, encoding: str) -> list[str]:
    """Noms de colonnes du CSV."""
    return list(loader.read_csv_bytes(data, sep, encoding).columns)


@st.cache_data(show_spinner="Analyse des opérations…")
def build_dataset(
    store_sig: str, rules: dict, corrections: dict, tol_pct: float, bank_map: dict, subcat_map: dict,
    rec_flags: dict, origins: dict, tags_data: dict, income_rules: dict, refunds: dict, _v: int = 3,
) -> dict:
    """Pipeline complet sur les fichiers mémorisés ; `store_sig` change quand la mémoire change."""
    config.apply_origins(origins)
    return pipeline.build_from_store(
        rules, corrections, tol_pct, bank_map, subcat_map, rec_flags, tags_data, income_rules, refunds
    )


@st.cache_data(show_spinner="Lecture du fichier…")
def parse_file(spec: dict):
    """Nettoyage d'un fichier importé (mis en cache)."""
    return pipeline.parse_spec(spec)


# ----------------------------------------------------------------------------
# Barre latérale
# ----------------------------------------------------------------------------
NONE_COL = "(aucune)"
MODE_SINGLE, MODE_SPLIT = "Une colonne Montant (signé)", "Colonnes Débit et Crédit séparées"


def _index(options: list[str], saved, fallback: int = 0) -> int:
    """Position de la valeur mémorisée dans la liste, sinon `fallback`."""
    return options.index(saved) if saved in options else fallback


def _file_settings(f, data: bytes, profile: dict, uid: str) -> dict | None:
    """Widgets de lecture et de mapping d'un fichier, pré-remplis avec le profil mémorisé."""
    enc_auto, sep_auto = detect_format(data)
    seps = list(config.SEPARATORS)
    sep_auto_label = next((s for s in seps if config.SEPARATORS[s] == sep_auto), seps[0])
    enc = st.selectbox("Encodage", config.ENCODINGS, key=f"enc_{uid}",
                       index=_index(config.ENCODINGS, profile.get("encoding"), config.ENCODINGS.index(enc_auto)))
    sep_label = st.selectbox("Séparateur", seps, key=f"sep_{uid}",
                             index=_index(seps, profile.get("sep"), seps.index(sep_auto_label)))
    try:
        columns = read_columns(data, config.SEPARATORS[sep_label], enc)
    except Exception as exc:
        st.error(f"Lecture impossible : {exc}")
        return None
    if len(columns) < 3:
        st.warning("Moins de 3 colonnes : vérifiez le séparateur.")
        return None

    guess = loader.guess_columns(columns)
    date_col = st.selectbox("Colonne Date", columns, key=f"date_{uid}",
                            index=_index(columns, profile.get("date"), guess["date"]))
    label_col = st.selectbox("Colonne Libellé", columns, key=f"label_{uid}",
                             index=_index(columns, profile.get("label"), guess["label"]))
    modes = [MODE_SINGLE, MODE_SPLIT]
    mode = st.radio("Montants", modes, key=f"mode_{uid}",
                    index=_index(modes, profile.get("mode"), 1 if guess["split"] else 0))
    chosen = dict(encoding=enc, sep=sep_label, date=date_col, label=label_col, mode=mode)
    spec = dict(name=f.name, data=data, sep=config.SEPARATORS[sep_label], encoding=enc,
                date_col=date_col, label_col=label_col)
    if mode == MODE_SINGLE:
        amount = st.selectbox("Colonne Montant", columns, key=f"amount_{uid}",
                              index=_index(columns, profile.get("amount"), guess["amount"]))
        spec["amount_col"], chosen["amount"] = amount, amount
    else:
        options = [NONE_COL] + columns
        fb = lambda k: guess[k] + 1 if guess[k] is not None else 0
        debit = st.selectbox("Colonne Débit (sorties)", options, key=f"debit_{uid}",
                             index=_index(options, profile.get("debit"), fb("debit")))
        credit = st.selectbox("Colonne Crédit (entrées)", options, key=f"credit_{uid}",
                              index=_index(options, profile.get("credit"), fb("credit")))
        if debit == NONE_COL and credit == NONE_COL:
            st.warning("Choisissez au moins une colonne Débit ou Crédit.")
            return None
        spec["debit_col"] = None if debit == NONE_COL else debit
        spec["credit_col"] = None if credit == NONE_COL else credit
        chosen["debit"], chosen["credit"] = debit, credit

    options = [NONE_COL] + columns
    bank = st.selectbox(
        "Catégorie / sous-catégorie de la banque (optionnel)", options, key=f"bank_{uid}",
        index=_index(options, profile.get("bank"), guess["bank"] + 1 if guess["bank"] is not None else 0),
        help="Devient la sous-catégorie de l'opération et sert à la catégoriser quand vos mots-clés ne la reconnaissent pas.",
    )
    spec["bank_col"] = None if bank == NONE_COL else bank
    chosen["bank"] = bank
    ref = st.selectbox(
        "Référence de l'opération (optionnel)", options, key=f"ref_{uid}",
        index=_index(options, profile.get("ref"), guess["ref"] + 1 if guess["ref"] is not None else 0),
        help="Deux opérations de même référence, même date et même montant ne sont comptées qu'une fois, "
             "même importées depuis deux fichiers.",
    )
    spec["ref_col"] = None if ref == NONE_COL else ref
    chosen["ref"] = ref
    spec["_chosen"] = chosen
    return spec


def sync_to_memory(specs: list[dict]) -> None:
    """Enregistre les fichiers importés dans la mémoire locale (data/fichiers/).

    Un fichier est identifié par son contenu : le réimporter le remplace au lieu de le doubler.
    """
    manifest = storage.load_sources_manifest()
    ignored = st.session_state.setdefault("ignored_sources", set())
    for spec in specs:
        sid = hashlib.sha1(spec["data"]).hexdigest()[:16]
        if sid in ignored:
            if not st.sidebar.button(f"↩️ Réimporter « {spec['name']} » (supprimé de la mémoire)", key=f"reimport_{sid}"):
                continue
            ignored.discard(sid)
        mapping = {k: v for k, v in spec.items() if k not in ("data", "name")}
        known = manifest.get(sid)
        if known and known.get("mapping") == mapping:
            continue
        try:
            frame, invalid = parse_file(spec)
        except Exception as exc:
            st.sidebar.warning(f"« {spec['name']} » n'a pas pu être lu : {exc}")
            continue
        meta = {
            "name": spec["name"], "invalid": invalid, "mapping": mapping,
            "imported_at": known["imported_at"] if known else datetime.now().isoformat(timespec="seconds"),
        }
        if storage.save_source(sid, meta, frame):
            st.toast(f"« {spec['name']} » mémorisé ({len(frame)} opérations)", icon="💾")
        else:
            st.sidebar.error(f"Impossible de mémoriser « {spec['name']} ».")


def sidebar_files() -> list[dict]:
    """Import des CSV, réglages de lecture et mapping ; mémorise les choix par type de fichier."""
    files = st.sidebar.file_uploader(
        "Fichiers CSV de la banque", type=["csv", "txt"], accept_multiple_files=True,
        help="Plusieurs comptes ou plusieurs années possibles. Rien ne quitte votre ordinateur.",
    )
    profiles = storage.load_import_profiles()
    updated = dict(profiles)
    specs = []
    for f in files:
        data = f.getvalue()
        enc_auto, sep_auto = detect_format(data)
        try:
            signature = loader.profile_signature(read_columns(data, sep_auto, enc_auto))
        except Exception:
            signature = ""
        profile = profiles.get(signature, {})
        with st.sidebar.expander(f"📄 {f.name}", expanded=len(files) == 1):
            if profile:
                st.caption("✅ Réglages mémorisés pour ce type de fichier")
            spec = _file_settings(f, data, profile, f.file_id)
        if spec is None:
            continue
        chosen = spec.pop("_chosen")
        if signature and profile != chosen:
            updated[signature] = chosen
        specs.append(spec)
    if updated != profiles:
        storage.save_import_profiles(updated)
    return specs


# ----------------------------------------------------------------------------
# Application
# ----------------------------------------------------------------------------
def main() -> None:
    storage.ensure_data_dir()
    st.session_state.setdefault("tol_pct", config.DEFAULT_AMOUNT_TOLERANCE_PCT)
    st.session_state.setdefault("outlier_std", config.DEFAULT_OUTLIER_STD)

    show_notifications()
    st.sidebar.header("Paramètres")
    private = st.sidebar.toggle("Mode confidentiel", key="private", help="Masque tous les montants à l'écran.")
    specs = sidebar_files()
    sync_to_memory(specs)
    n_files = len(storage.load_sources_manifest())
    st.sidebar.caption(f"💾 {n_files} fichier(s) en mémoire — ils sont retrouvés au prochain lancement.")
    with st.sidebar.expander("🔄 Sync PC ↔ Mobile (.zip)", expanded=n_files == 0):
        st.caption("Transférez vos données locales d'un appareil à l'autre sans aucun serveur.")
        st.download_button(
            "📤 Exporter mes données (.zip)",
            data=storage.export_backup_zip(),
            file_name=f"mbongo_sauvegarde_{datetime.now():%Y-%m-%d}.zip",
            mime="application/zip",
            width="stretch",
            key="sb_dl_backup_zip",
        )
        sb_zip = st.file_uploader(
            "Importer une sauvegarde (.zip)",
            type=["zip"],
            key="sb_restore_zip",
            label_visibility="collapsed",
        )
        if sb_zip is not None and st.button("📥 Restaurer cette sauvegarde", type="primary", width="stretch", key="sb_btn_restore"):
            ok, msg = storage.import_backup_zip(sb_zip.getvalue())
            if ok:
                st.cache_data.clear()
                st.toast(msg, icon="✅")
                st.rerun()
            else:
                st.error(msg)

    rules, corrections, budgets_ = storage.load_rules(), storage.load_corrections(), storage.load_budgets()
    bank_map, subcat_map = storage.load_bank_map(), storage.load_subcats()
    rec_flags = storage.load_recurrence_flags()
    tags_data = storage.load_tags()
    income_rules = storage.load_income_rules()
    refunds = storage.load_refunds()
    origins = storage.load_origins()
    config.apply_origins(origins)
    colors.apply_overrides(storage.load_colors())
    tol_pct = float(st.session_state["tol_pct"])
    data = build_dataset(
        storage.sources_signature(), rules, corrections, tol_pct, bank_map, subcat_map, rec_flags,
        origins, tags_data, income_rules, refunds,
    )
    exp_all, inc_all = data["exp"], data["inc"]
    has_data = not exp_all.empty or not inc_all.empty

    all_months = sorted(set(exp_all["month"]) | set(inc_all["month"]))
    for msg in data["warnings"]:
        st.sidebar.warning(msg)

    subcat_list = storage.load_subcat_list()
    ctx = Context(
        exp_all=exp_all, inc_all=inc_all,
        exp=exp_all, inc=inc_all,
        months=all_months, all_months=all_months, coverage=data["coverage"], subs=data["subs"],
        private=private, budgets=budgets_, rules=rules, corrections=corrections, bank_map=bank_map,
        subcat_map=subcat_map, subcat_list=subcat_list, rec_flags=rec_flags, tags=tags_data,
        income_rules=income_rules, refunds=refunds,
        sources=storage.load_sources_manifest(),
        tol_pct=tol_pct,
        outlier_std=float(st.session_state["outlier_std"]), files_info=data["files_info"],
        has_data=has_data,
    )

    target_cat = st.session_state.pop("_pending_cat_nav", None)
    if target_cat:
        st.session_state["show_all_tx_page"] = False
        st.session_state["global_tx_search"] = ""
        st.session_state["main_tab"] = "Catégories et budgets"
        st.session_state["categories_section"] = "Détail par catégorie"
        st.session_state["cat_pick"] = target_cat
        st.session_state["_selected_tx"] = None
        st.session_state["_tx_last_seen"] = {}
        st.session_state["_tx_table_reset"] = st.session_state.get("_tx_table_reset", 0) + 1

    if not render_search_and_all_transactions(ctx):
        exp_sel, inc_sel, months = select_period(
            exp_all, inc_all, all_months, key_prefix="period", default_scope="Mois"
        )
        ctx.exp, ctx.inc, ctx.months = exp_sel, inc_sel, months
        names = ["Vue d'ensemble", "Catégories et budgets", "Abonnements", "Analyses", "Réglages"]
        for tab, module in zip(
            st.tabs(names, key="main_tab", on_change="rerun"),
            (overview, budgets, subscriptions, analyses, settings),
        ):
            with tab:
                module.render(ctx)

    show_transaction_dialog(ctx)


main()
