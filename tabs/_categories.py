"""Détail par catégorie : liste des catégories à gauche, détail (sous-catégories, opérations) à droite."""
from __future__ import annotations

import zlib

import pandas as pd
import streamlit as st

import analytics
import categorize
import colors
import config
import storage
from tabs._ui import color_picker, show_table


def _category_options(ctx) -> list[str]:
    """Toutes les catégories connues (règles, corrections, catégories présentes dans les données)."""
    cats = categorize.all_categories(ctx.rules, ctx.corrections)
    return cats + [c for c in ctx.exp_all["category"].unique() if c not in cats]


def _subcategory_options(ctx, category: str) -> list[str]:
    """Sous-catégories rattachées à une catégorie : présentes dans les données ou créées."""
    in_data = ctx.exp_all.loc[ctx.exp_all["category"] == category, "subcategory"].unique()
    known = {s for s in in_data if s} | set(ctx.subcat_list.get(category, []))
    return sorted(known, key=str.casefold)


# ----------------------------------------------------------------------------
# Colonne de gauche : liste des catégories
# ----------------------------------------------------------------------------
def _new_category(ctx) -> None:
    """Création d'une catégorie (sans mot-clé : ils se définissent dans Réglages)."""
    with st.popover("➕ Nouvelle catégorie", width="stretch"):
        with st.form("new_category", clear_on_submit=True):
            name = st.text_input("Nom de la catégorie").strip()
            if st.form_submit_button("Créer la catégorie"):
                if not name:
                    st.error("Donnez un nom.")
                elif name in _category_options(ctx) or name == config.OTHER_CATEGORY:
                    st.error("Cette catégorie existe déjà.")
                else:
                    storage.save_rules({**ctx.rules, name: []})
                    st.session_state["cat_pick"] = name
                    st.rerun()
        st.caption("Les mots-clés d'une catégorie se définissent dans l'onglet Réglages.")


def _category_list(ctx, summary: pd.DataFrame, current: str) -> None:
    """Une ligne par catégorie : nom cliquable, total, nombre d'opérations et part des dépenses."""
    for r in summary.itertuples(index=False):
        cat, total, count, pct = r[0], r[1], r[2], r[4]
        if st.button(colors.category_label(cat), key=f"cat_btn_{cat}", width="stretch",
                     type="primary" if cat == current else "secondary"):
            st.session_state["cat_pick"] = cat
            st.rerun()
        st.caption(f"{config.fmt_amount(total, ctx.private)} · {count} opération(s) · {config.fmt_pct(pct)}")
        st.progress(min(max(pct / 100, 0.0), 1.0))
    _new_category(ctx)


# ----------------------------------------------------------------------------
# Colonne de droite : détail d'une catégorie
# ----------------------------------------------------------------------------
def _manage_subcategories(ctx, category: str, options: list[str]) -> None:
    """Créer une sous-catégorie dans la catégorie affichée, ou en supprimer."""
    with st.popover("➕ Sous-catégories", width="stretch"):
        with st.form(f"new_sub_{category}", clear_on_submit=True):
            name = st.text_input(f"Nouvelle sous-catégorie dans « {category} »", placeholder="Ex. Logiciels").strip()
            if st.form_submit_button("Créer"):
                if not name:
                    st.error("Donnez un nom.")
                elif name in options:
                    st.error("Cette sous-catégorie existe déjà dans cette catégorie.")
                else:
                    created = {k: list(v) for k, v in ctx.subcat_list.items()}
                    created.setdefault(category, []).append(name)
                    storage.save_subcat_list(created)
                    st.rerun()
        if options:
            gone = st.multiselect(
                "Supprimer des sous-catégories", options, key=f"rm_{category}",
                help="Les opérations concernées n'auront plus de sous-catégorie (elles restent dans la catégorie).")
            if gone and st.button("Supprimer", key=f"rm_btn_{category}"):
                updated = {**ctx.subcat_list, category: [s for s in ctx.subcat_list.get(category, []) if s not in gone]}
                storage.save_subcat_list({k: v for k, v in updated.items() if v})
                affected = ctx.exp_all[(ctx.exp_all["category"] == category) & ctx.exp_all["subcategory"].isin(gone)]
                if not affected.empty:
                    storage.save_subcats({**ctx.subcat_map, **{n: "" for n in affected["norm"].unique()}})
                st.rerun()


def _subcategory_filter(ctx, category: str, ops: pd.DataFrame, options: list[str]) -> list[str]:
    """Pastilles « sous-catégorie · total » pour filtrer les opérations ; renvoie les sous-catégories choisies."""
    totals = ops.groupby("subcategory")["amount"].sum()
    choices, labels = list(options), {}
    for s in options:
        labels[s] = f"{s} · {config.fmt_amount(float(totals.get(s, 0.0)), ctx.private)}"
    if (ops["subcategory"] == "").any() and options:
        choices.append(config.NO_SUBCATEGORY)
        labels[config.NO_SUBCATEGORY] = (
            f"{config.NO_SUBCATEGORY} · {config.fmt_amount(float(totals.get('', 0.0)), ctx.private)}")
    if not choices:
        return []
    key = f"sub_filter_{category}"
    if key in st.session_state:  # retire les choix devenus invalides (sous-catégorie supprimée…)
        st.session_state[key] = [v for v in st.session_state[key] if v in choices]
    picked = st.pills("Filtrer par sous-catégorie", choices, selection_mode="multi", key=key,
                      format_func=labels.get, label_visibility="collapsed")
    return ["" if p == config.NO_SUBCATEGORY else p for p in (picked or [])]


def _operations_table(ctx, category: str, ops: pd.DataFrame) -> None:
    """Tableau cliquable des opérations de la catégorie (détail et édition dans la fiche modale)."""
    advanced = st.toggle("Afficher les colonnes avancées (tags, type, nature, catégorie)", key="cat_advanced")
    ops_reset = ops.reset_index(drop=True)
    has_tags = "tags" in ops_reset and (ops_reset["tags"].fillna("") != "").any()
    columns = {
        "Sous-catégorie": ops_reset["subcategory"].where(ops_reset["subcategory"] != "", config.NO_SUBCATEGORY),
        "Date": ops_reset["date"].dt.date,
        "Libellé": ops_reset["label"],
        "Montant": ops_reset["amount"],
    }
    if has_tags or advanced:
        columns["Tags"] = ops_reset["tags"].fillna("").map(
            lambda s: " · ".join(f"🏷️ {t.strip()}" for t in str(s).split(",") if t.strip()) or "—"
        ) if "tags" in ops_reset else "—"
    if advanced:
        columns.update({
            "Type": ops_reset["type"],
            "Nature": ops_reset["nature"],
            "Catégorie": ops_reset["category"],
        })
    detail = pd.DataFrame(columns)
    signature = zlib.crc32("|".join(map(str, detail["Libellé"])).encode("utf-8"))
    show_table(
        detail, ctx.private, money=("Montant",), dates=("Date",), categories=("Catégorie",),
        ops=ops_reset, ctx=ctx, key=f"cat_ops_{category}_{int(advanced)}_{signature}",
    )


def _rename_category(ctx, old: str, new: str) -> str | None:
    """Renomme une catégorie partout (voir `storage.rename_category`).

    Renvoie un message d'erreur si le nouveau nom est refusé, sinon None.
    """
    new = new.strip()
    if not new:
        return "Le nom ne peut pas être vide."
    if new == config.OTHER_CATEGORY or new in _category_options(ctx):
        return "Ce nom est déjà utilisé."
    storage.rename_category(old, new)
    st.session_state["cat_pick"] = new
    return None


def _category_title(ctx, category: str, options: list[str]) -> None:
    """Titre de la catégorie ; le crayon ✏️ permet de la renommer directement (Entrée pour valider)."""
    editing = st.session_state.get("renaming") == category
    c1, c2, c3, c4 = st.columns([3, 0.55, 0.55, 1.5], vertical_alignment="center")
    if editing:
        name = c1.text_input("Nom de la catégorie", value=category, key=f"cat_name_{category}",
                             label_visibility="collapsed", help="Modifiez le nom puis Entrée : changé partout, enregistré aussitôt.")
        if c2.button("✖", key="cat_rename_cancel", type="tertiary", help="Annuler"):
            st.session_state["renaming"] = None
            st.rerun()
    else:
        c1.markdown(f"### {colors.category_label(category)}")
        if c2.button("✏️", key="cat_rename_start", type="tertiary", help="Renommer la catégorie"):
            st.session_state["renaming"] = category
            st.rerun()
        name = category
    with c3.popover("🎨", help="Changer la couleur de la catégorie"):
        color_picker(category, "cat_color")
    with c4:
        _manage_subcategories(ctx, category, options)
    if editing and name.strip() != category:
        error = _rename_category(ctx, category, name)
        if error:
            st.error(error)
        else:
            st.session_state["renaming"] = None
            st.rerun()


def _category_detail(ctx, summary: pd.DataFrame, category: str) -> None:
    """Titre, indicateurs, filtre par sous-catégorie et opérations de la catégorie choisie."""
    row = summary[summary["Catégorie"] == category].iloc[0]
    options = _subcategory_options(ctx, category)
    _category_title(ctx, category, options)
    ref_by_cat = analytics.refunds_by_category(ctx.inc)
    ref_amt = float(ref_by_cat.get(category, 0.0))
    ref_txt = f" (net de {config.fmt_amount(ref_amt, ctx.private)} remboursés)" if ref_amt > 0 else ""
    st.caption(f"{config.fmt_amount(row['Total'], ctx.private)}{ref_txt} · {int(row['Opérations'])} opération(s) · "
               f"{config.fmt_pct(row['Part (%)'])} des dépenses de la période")

    ops = ctx.exp[ctx.exp["category"] == category]
    if ops.empty:
        st.info("Aucune dépense dans cette catégorie sur la période.")
        return
    chosen = _subcategory_filter(ctx, category, ops, options)
    if chosen:
        ops = ops[ops["subcategory"].isin(chosen)]
    # Tri : par sous-catégorie (sans sous-catégorie à la fin), puis du plus récent au plus ancien
    ops = ops.assign(_no_sub=ops["subcategory"] == "", _sub_key=ops["subcategory"].str.casefold()).sort_values(
        ["_no_sub", "_sub_key", "date"], ascending=[True, True, False], kind="stable"
    ).drop(columns=["_no_sub", "_sub_key"])
    _operations_table(ctx, category, ops)

    if ref_amt > 0 and "refund_category" in ctx.inc:
        ref_ops = ctx.inc[ctx.inc["refund_category"] == category].sort_values("date", ascending=False).reset_index(drop=True)
        if not ref_ops.empty:
            st.markdown(f"#### 💸 Remboursements déduits de « {category} » ({len(ref_ops)})")
            ref_tbl = pd.DataFrame({
                "Date": ref_ops["date"].dt.date,
                "Libellé": ref_ops["label"],
                "Montant remboursé": ref_ops["amount"],
            })
            show_table(
                ref_tbl, ctx.private, money=("Montant remboursé",), dates=("Date",),
                ops=ref_ops, ctx=ctx, key=f"cat_refunds_{category}",
            )


def render_section(ctx) -> None:
    """Affiche la liste des catégories (à gauche) et le détail de la catégorie choisie (à droite)."""
    cats = _category_options(ctx)
    summary = analytics.category_summary(ctx.exp, cats, ctx.inc)
    order = summary["Catégorie"].tolist()
    if st.session_state.get("cat_pick") not in order:
        st.session_state["cat_pick"] = order[0]
    current = st.session_state["cat_pick"]
    left, right = st.columns([1, 2], gap="large")
    with left:
        with st.container(height=640, border=False):  # la liste défile indépendamment du détail
            _category_list(ctx, summary, current)
    with right:
        _category_detail(ctx, summary, current)
