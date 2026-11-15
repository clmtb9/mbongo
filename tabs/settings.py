"""Onglet « Réglages » : règles, corrections, paramètres, fichiers, sauvegarde ZIP, rapport PDF et exports."""
from __future__ import annotations

from datetime import datetime
import zlib

import pandas as pd
import streamlit as st

import analytics
import categorize
import cleaning
import colors
import config
import report
import storage
from tabs._ui import NEW_COLUMN, chosen_categories, color_picker, csv_download, new_category_column, notify, show_table


def _crc(*parts) -> int:
    return zlib.crc32("|".join(map(str, parts)).encode("utf-8"))


# ----------------------------------------------------------------------------
# Règles de catégorisation
# ----------------------------------------------------------------------------
def _parse_keywords(text: str) -> list[str]:
    """Une ligne = un mot-clé (avec condition de montant optionnelle) ; doublons et lignes vides retirés."""
    seen, out = set(), []
    for line in text.splitlines():
        spec = categorize.parse_rule_spec(line)
        if spec is None:
            continue
        kw, op, v1, v2, raw_clean = spec
        key = (kw, op, v1, v2)
        if key not in seen:
            seen.add(key)
            out.append(raw_clean)
    return out


def _apply_rules(rules: dict) -> None:
    storage.save_rules(rules)
    st.rerun()


def _save_category(ctx, rules: dict, i: int, cat: str, name: str, text: str) -> None:
    name = name.strip()
    if not name or name == config.OTHER_CATEGORY or (name != cat and name in rules):
        st.error("Nom de catégorie vide, déjà utilisé ou réservé.")
        return
    if name != cat:
        storage.rename_category(cat, name)  # règles, corrections, budgets, sous-catégories, banque
        rules = storage.load_rules()
        cat = name
    rules[cat] = _parse_keywords(text)
    _apply_rules(rules)


def _move(rules: dict, i: int, delta: int) -> None:
    items = list(rules.items())
    items[i], items[i + delta] = items[i + delta], items[i]
    _apply_rules(dict(items))


def _rules_editor(ctx) -> None:
    st.markdown(
        "Les catégories sont testées **dans l'ordre** : la première qui correspond l'emporte. "
        f"« {config.OTHER_CATEGORY} » est la catégorie par défaut.\n\n"
        "💡 **Règles avancées (Mot-clé + Montant)** : vous pouvez ajouter une condition de montant sur n'importe "
        "quelle ligne, par ex. `apple.com = 2.99`, `apple.com < 10`, `virement >= 600` ou `edf 50..150`."
    )
    rules = {k: list(v) for k, v in ctx.rules.items()}
    for i, cat in enumerate(list(rules)):
        kws = rules[cat]
        with st.expander(f"{i + 1}. {colors.category_label(cat)} — {len(kws)} règle(s) / mot(s)-clé(s)"):
            name = st.text_input("Nom", cat, key=f"rule_name_{i}_{cat}")
            color_picker(cat, f"rule_color_{i}")
            text = st.text_area(
                "Mots-clés et règles (un par ligne — ex. `netflix` ou `apple.com = 2.99` ou `edf 50..150`)",
                "\n".join(kws), height=150,
                key=f"rule_kw_{i}_{cat}_{_crc(*kws)}",
                help="Enregistré automatiquement quand vous quittez le champ (ou Ctrl+Entrée). "
                     "Syntaxe montant : `mot = 12.50`, `mot < 20`, `mot >= 100`, `mot 10..50`.",
            )
            if name.strip() != cat or _parse_keywords(text) != _parse_keywords("\n".join(kws)):
                _save_category(ctx, rules, i, cat, name, text)  # enregistrement automatique
            c2, c3, c4 = st.columns(3)
            if c2.button("↑ Monter", key=f"rule_up_{i}_{cat}", disabled=i == 0):
                _move(rules, i, -1)
            if c3.button("↓ Descendre", key=f"rule_down_{i}_{cat}", disabled=i == len(rules) - 1):
                _move(rules, i, 1)
            if c4.button("Supprimer", key=f"rule_del_{i}_{cat}", disabled=config.is_role_category(cat),
                         help="Utilisée par les calculs (charges fixes, frais bancaires, épargne)." if config.is_role_category(cat) else None):
                rules.pop(cat)
                _apply_rules(rules)

    with st.form("add_category", clear_on_submit=True):
        new_name = st.text_input("Nouvelle catégorie")
        if st.form_submit_button("Ajouter la catégorie"):
            name = new_name.strip()
            if not name or name in rules or name == config.OTHER_CATEGORY:
                st.error("Nom vide, déjà utilisé ou réservé.")
            else:
                rules[name] = []
                _apply_rules(rules)

    confirm = st.checkbox("Confirmer la restauration des règles par défaut", key="confirm_reset")
    if st.button("Restaurer les règles par défaut", disabled=not confirm):
        storage.reset_rules()
        st.rerun()

    with st.expander("📥 Règles de catégorisation des revenus", expanded=False):
        st.caption(
            f"Catégorisent automatiquement vos entrées d'argent (« {config.OTHER_INCOME_CATEGORY} » par défaut). "
            "La syntaxe avec condition de montant (`mot = 1500`, `mot >= 500`) fonctionne aussi."
        )
        inc_rules = {k: list(v) for k, v in ctx.income_rules.items()}
        for j, icat in enumerate(list(inc_rules)):
            ikws = inc_rules[icat]
            itext = st.text_area(
                f"{colors.category_label(icat)} ({len(ikws)} mot(s)-clé(s))",
                "\n".join(ikws), height=90,
                key=f"inc_rule_kw_{j}_{icat}_{_crc(*ikws)}",
            )
            if _parse_keywords(itext) != _parse_keywords("\n".join(ikws)):
                inc_rules[icat] = _parse_keywords(itext)
                storage.save_income_rules(inc_rules)
                st.rerun()
        if st.button("↺ Restaurer les règles de revenus par défaut", key="reset_inc_rules"):
            storage.reset_income_rules()
            st.rerun()


# ----------------------------------------------------------------------------
# Corrections manuelles
# ----------------------------------------------------------------------------
def _corrections_editor(ctx) -> None:
    search = st.text_input("Rechercher une opération (libellé)", key="corr_search", type="search", live=True) or ""
    ops = ctx.exp_all.sort_values("date", ascending=False)
    if search.strip():
        ops = ops[ops["label"].str.contains(search.strip(), case=False, regex=False)]
    ops = ops.head(200).reset_index(drop=True)
    table = pd.DataFrame(
        {
            "Date": ops["date"].dt.date,
            "Libellé": ops["label"],
            "Montant": ops["amount"],
            "Catégorie": ops["category"],
            "Sous-catégorie": ops["subcategory"].where(ops["subcategory"] != "", config.NO_SUBCATEGORY),
        }
    )
    st.caption("200 opérations les plus récentes affichées. Cliquez sur une opération pour consulter son détail "
               "ou modifier sa catégorie.")
    show_table(
        table, ctx.private, money=("Montant",), dates=("Date",), categories=("Catégorie",),
        ops=ops, ctx=ctx, key=f"corr_ops_{_crc(search)}",
    )

    if ctx.corrections:
        version = st.session_state.get("corr_version", 0)
        with st.expander(f"Corrections enregistrées ({len(ctx.corrections)})"):
            current = pd.DataFrame(
                {"Libellé normalisé": list(ctx.corrections), "Catégorie": list(ctx.corrections.values()), "Supprimer": False}
            )
            ed = st.data_editor(current, hide_index=True, width="stretch",
                                key=f"corr_list_{version}_{len(ctx.corrections)}",
                                disabled=["Libellé normalisé", "Catégorie"])
            drop = set(ed.loc[ed["Supprimer"], "Libellé normalisé"])  # suppression automatique dès qu'on coche
            if drop:
                storage.save_corrections({k: v for k, v in ctx.corrections.items() if k not in drop})
                st.rerun()


def _bank_mapping(ctx) -> None:
    """Correspondance entre les catégories de la banque et les catégories de l'application."""
    if "bank_category" not in ctx.exp_all or not (ctx.exp_all["bank_category"] != "").any():
        return
    st.subheader("Catégories de la banque")
    st.caption(
        "Utilisées seulement quand ni correction ni mot-clé ne reconnaît l'opération. "
        "Choisissez une catégorie pour remplacer la correspondance automatique."
    )
    available = list(ctx.rules)
    cats = categorize.all_categories(ctx.rules, ctx.corrections)
    rows = ctx.exp_all[ctx.exp_all["bank_category"] != ""].groupby("bank_category").agg(
        Opérations=("amount", "size"), Total=("amount", "sum")).reset_index()
    keys = [cleaning.fold_text(b) for b in rows["bank_category"]]
    table = pd.DataFrame({
        "Catégorie de la banque": rows["bank_category"],
        "Opérations": rows["Opérations"],
        "Total": rows["Total"] if not ctx.private else config.HIDDEN_AMOUNT + " €",
        "Correspondance automatique": [
            colors.category_label(c) if (c := categorize.map_bank_category(b, available)) else "—"
            for b in rows["bank_category"]
        ],
        "Ma catégorie": [ctx.bank_map.get(k) for k in keys],
    })
    version = st.session_state.get("bank_version", 0)
    table[NEW_COLUMN] = None
    edited = st.data_editor(
        table, hide_index=True, width="stretch", key=f"bank_editor_{version}",
        disabled=["Catégorie de la banque", "Opérations", "Total", "Correspondance automatique"],
        column_config={"Ma catégorie": st.column_config.SelectboxColumn(
            options=cats, format_func=colors.category_label),
            NEW_COLUMN: new_category_column()},
    )
    new_values = chosen_categories(ctx, edited, "Ma catégorie").fillna("")  # enregistrement automatique
    if (new_values != table["Ma catégorie"].fillna("")).any():
        new = {k: v for k, v in ctx.bank_map.items() if k not in keys}
        new.update({k: v for k, v in zip(keys, new_values) if v})
        storage.save_bank_map(new)
        st.session_state["bank_version"] = version + 1
        st.rerun()


# ----------------------------------------------------------------------------
# Paramètres, fichiers, rapport, exports
# ----------------------------------------------------------------------------
def _parameters() -> None:
    c1, c2 = st.columns(2)
    c1.number_input(
        "Tolérance de montant des récurrents (%)", min_value=0.0, max_value=50.0, step=0.5, key="tol_pct",
        help="0 % : montants strictement identiques. Ex. 5 % : accepte ±5 % (factures variables).",
    )
    c2.number_input(
        "Seuil des dépenses inhabituelles (écarts-types)", min_value=0.5, max_value=10.0, step=0.5,
        key="outlier_std", help="Moyenne de la catégorie + N écarts-types.",
    )


@st.cache_data(show_spinner=False)
def _cached_monthly_report(
    _sig: str, month: str, exp_all: pd.DataFrame, inc_all: pd.DataFrame, coverage: pd.DataFrame,
    budgets: dict, subs: pd.DataFrame, tol_pct: float, private: bool,
) -> bytes:
    return report.build_monthly_report(month, exp_all, inc_all, coverage, budgets, subs, tol_pct, private)


def _report_section(ctx) -> None:
    month = st.selectbox("Mois du rapport", ctx.all_months, index=len(ctx.all_months) - 1, key="report_month")
    sig = f"{storage.sources_signature()}|{len(ctx.exp_all)}|{len(ctx.inc_all)}|{ctx.corrections}|{ctx.rec_flags}|{ctx.refunds}"
    pdf = _cached_monthly_report(
        sig, month, ctx.exp_all, ctx.inc_all, ctx.coverage, ctx.budgets, ctx.subs, ctx.tol_pct, ctx.private
    )
    st.download_button("Télécharger le rapport PDF", pdf, file_name=f"rapport_{month}.pdf",
                       mime="application/pdf", key="dl_report")
    if ctx.private:
        st.caption("Mode confidentiel actif : les montants sont masqués dans le rapport.")


def _backup_section() -> None:
    """Export et restauration complète du dossier `data/` en un fichier ZIP."""
    st.caption(
        "Sauvegardez l'intégralité de vos règles, corrections, budgets, tags, abonnements forcés et fichiers importés "
        "dans une archive `.zip`, ou restaurez une sauvegarde existante."
    )
    c1, c2 = st.columns(2, vertical_alignment="top")
    zip_bytes = storage.export_backup_zip()
    today = datetime.now().strftime("%Y-%m-%d")
    c1.download_button(
        "💾 Télécharger la sauvegarde complète (.zip)",
        data=zip_bytes,
        file_name=f"mbongo_sauvegarde_{today}.zip",
        mime="application/zip",
        width="stretch",
        key="dl_backup_zip",
    )
    with c2:
        uploaded = st.file_uploader(
            "Restaurer depuis une archive (.zip)",
            type=["zip"],
            key="restore_zip_uploader",
            label_visibility="collapsed",
        )
        if uploaded is not None and st.button("📥 Restaurer cette sauvegarde", type="primary", width="stretch", key="btn_restore_zip"):
            ok, msg = storage.import_backup_zip(uploaded.getvalue())
            if ok:
                st.cache_data.clear()
                notify(msg)
                st.rerun()
            else:
                st.error(msg)


def _exports(ctx) -> None:
    exp = ctx.exp_all.drop(columns=["cluster", "day"], errors="ignore")
    csv_download(exp, "Dépenses (toutes périodes)", "depenses.csv", "dl_exp")
    csv_download(ctx.inc_all[["date", "label", "amount", "month"]], "Revenus", "revenus.csv", "dl_inc")
    if not ctx.subs.empty:
        csv_download(ctx.subs.drop(columns=["cluster", "norm"]), "Abonnements", "abonnements.csv", "dl_subs_settings")
    csv_download(analytics.compare_periods(ctx.exp_all, ctx.months), "Comparaison mensuelle", "comparaison.csv", "dl_cmp")
    csv_download(analytics.other_table(ctx.exp_all).drop(columns="norm", errors="ignore"),
                 "Table « Autre »", "autre.csv", "dl_other")


def _files_section(ctx) -> None:
    """Fichiers en mémoire : doublons retirés, suppression d'un fichier."""
    if not ctx.files_info:
        st.info("Aucun fichier en mémoire.")
        return
    info = pd.DataFrame(ctx.files_info)
    cols = ["Fichier", "Importé le", "Lignes valides", "Doublons retirés", "Lignes ignorées"]
    table = info[cols].copy()
    table.insert(0, "Supprimer", False)
    ed = st.data_editor(
        table, hide_index=True, width="stretch", disabled=cols,
        key=f"files_editor_{_crc(*info['id'])}",
    )
    st.caption(
        "Les fichiers sont recoupés : une opération présente dans plusieurs fichiers (même référence, "
        "même date, même montant) n'est comptée qu'une fois. Supprimer un fichier ne retire que les "
        "opérations qu'il est seul à contenir."
    )
    if st.button("Supprimer les fichiers cochés", key="files_delete"):
        ids = info.loc[ed["Supprimer"].to_numpy(), "id"].tolist()
        ignored = st.session_state.setdefault("ignored_sources", set())
        for sid in ids:
            storage.delete_source(sid)
            ignored.add(sid)
        if ids:
            st.rerun()
        st.info("Aucun fichier coché.")


SETTINGS_SECTIONS = [
    "🏷️ Règles & Catégories banque",
    "✏️ Corrections & Détection",
    "💾 Fichiers, Sauvegarde & Exports",
]


def render(ctx) -> None:
    """Affiche l'onglet Réglages découpé en 3 sous-sections thématiques."""
    if st.session_state.get("settings_section") not in SETTINGS_SECTIONS:
        st.session_state["settings_section"] = SETTINGS_SECTIONS[0]
    section = st.segmented_control(
        "Section des réglages",
        SETTINGS_SECTIONS,
        key="settings_section",
        label_visibility="collapsed",
    ) or SETTINGS_SECTIONS[0]

    if section == SETTINGS_SECTIONS[0]:
        st.subheader("Règles de catégorisation")
        _rules_editor(ctx)
        if ctx.has_data:
            _bank_mapping(ctx)
        else:
            st.info("Importez des fichiers pour associer les catégories fournies par votre banque.")

    elif section == SETTINGS_SECTIONS[1]:
        st.subheader("Paramètres de détection")
        _parameters()
        if ctx.has_data:
            st.subheader("Correction manuelle d'une opération")
            _corrections_editor(ctx)
        else:
            st.info("Importez des fichiers pour accéder aux corrections manuelles d'opérations.")

    else:
        st.subheader("Sauvegarde et restauration complète")
        _backup_section()
        if not ctx.has_data:
            st.info("Importez des fichiers pour gérer les fichiers en mémoire, le rapport PDF et les exports CSV.")
            return
        st.subheader("Fichiers importés (en mémoire)")
        _files_section(ctx)
        st.subheader("Rapport mensuel PDF")
        _report_section(ctx)
        st.subheader("Exports CSV")
        _exports(ctx)
