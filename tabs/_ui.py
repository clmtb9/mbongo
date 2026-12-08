"""Aides d'affichage communes aux onglets (seul endroit, avec app.py et tabs/, utilisant Streamlit)."""
from __future__ import annotations

import zlib

import pandas as pd
import streamlit as st

import categorize
import cleaning
import colors
import config
import recurrence
import storage

DEFAULT_THEME = "Auto (Système)"

THEMES: dict[str, dict[str, str]] = {
    "Auto (Système)": {
        "description": "Suit automatiquement le thème clair ou sombre du système.",
        "mode": "auto",
    },
    "Sombre": {
        "description": "Charbon profond (#0e0e10) et contraste blanc pur.",
        "mode": "dark",
    },
    "Clair": {
        "description": "Fond papier neutre (#f6f6f7) et cartes blanches (#ffffff).",
        "mode": "light",
    },
}

_LARUCHE_TOKENS_CSS = """
:root,
:root[data-theme='dark'] {
  --bg: #0e0e10;
  --card: #18181b;
  --card-hover: #222226;
  --line: #27272a;
  --text: #fafafa;
  --muted: #a1a1aa;
  --accent: #fafafa;
  --accent-fg: #09090b;
  --ok: #22c55e;
  --bad: #ef4444;
  --logo-bg: #181818;
  --logo-fg: #fafafa;
}

@media (prefers-color-scheme: light) {
  :root:not([data-theme='dark']) {
    --bg: #f6f6f7;
    --card: #ffffff;
    --card-hover: #f0f0f3;
    --line: #e4e4e7;
    --text: #111113;
    --muted: #71717a;
    --accent: #111113;
    --accent-fg: #ffffff;
    --logo-bg: #ffffff;
    --logo-fg: #111113;
  }
}

:root[data-theme='light'] {
  --bg: #f6f6f7;
  --card: #ffffff;
  --card-hover: #f0f0f3;
  --line: #e4e4e7;
  --text: #111113;
  --muted: #71717a;
  --accent: #111113;
  --accent-fg: #ffffff;
  --logo-bg: #ffffff;
  --logo-fg: #111113;
}
"""

_LARUCHE_FORCE_LIGHT = """
:root {
  --bg: #f6f6f7;
  --card: #ffffff;
  --card-hover: #f0f0f3;
  --line: #e4e4e7;
  --text: #111113;
  --muted: #71717a;
  --accent: #111113;
  --accent-fg: #ffffff;
  --logo-bg: #ffffff;
  --logo-fg: #111113;
}
"""

_LARUCHE_FORCE_DARK = """
:root {
  --bg: #0e0e10;
  --card: #18181b;
  --card-hover: #222226;
  --line: #27272a;
  --text: #fafafa;
  --muted: #a1a1aa;
  --accent: #fafafa;
  --accent-fg: #09090b;
  --logo-bg: #181818;
  --logo-fg: #fafafa;
}
"""

_SHARED_THEME_RULES = """
html, body, [class*="css"], .stApp {
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif !important;
    font-size: 15px !important;
    line-height: 1.45 !important;
    -webkit-font-smoothing: antialiased !important;
}
.stApp {
    background: var(--bg) !important;
    color: var(--text) !important;
}
[data-testid="stAppDeployButton"] {
    display: none !important;
}
header[data-testid="stHeader"] {
    background: transparent !important;
}
div.block-container {
    max-width: 760px !important;
    margin: 0 auto !important;
    padding: 20px 16px 48px !important;
}
div.block-container > div[data-testid="stVerticalBlock"] {
    gap: 28px !important;
}
section[data-testid="stSidebar"] {
    background-color: var(--card) !important;
    border-right: 1px solid var(--line) !important;
}
section[data-testid="stSidebar"] * {
    color: var(--text);
}

/* En-tête LaRuche */
.lr-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 14px 20px;
    margin-bottom: 4px;
}
.lr-header-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}
.lr-logo-squircle {
    width: 30px;
    height: 30px;
    border-radius: 9px;
    background: var(--logo-bg);
    border: 1px solid var(--line);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--logo-fg);
}
.lr-title {
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--text);
    line-height: 1.2;
    margin: 0;
}
.lr-header-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}
.lr-status-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 0.84rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
}
.lr-status-dot {
    width: 9px;
    height: 9px;
    border-radius: 999px;
    display: inline-block;
    flex-shrink: 0;
}
.lr-status-dot.ok { background: var(--ok); }
.lr-status-dot.bad { background: var(--bad); }

/* Typographie & Hiérarchie */
h1 {
    font-size: 1.25rem !important;
    font-weight: 700 !important;
    letter-spacing: -0.025em !important;
    color: var(--text) !important;
}
h2, h3, [data-testid="stSubheader"] {
    font-size: 0.78rem !important;
    font-weight: 600 !important;
    text-transform: uppercase !important;
    letter-spacing: 0.08em !important;
    color: var(--muted) !important;
    margin-top: 0.25rem !important;
}
small, .muted, [data-testid="stCaptionContainer"], [data-testid="stCaptionContainer"] p {
    font-size: 0.84rem !important;
    color: var(--muted) !important;
}

/* Cartes principales (20px, sans ombre portée) */
div[data-testid="stVerticalBlockBorderWrapper"] {
    background: var(--card) !important;
    border: 1px solid var(--line) !important;
    border-radius: 20px !important;
    padding: 12px 14px !important;
    box-shadow: none !important;
    overflow: visible !important;
    transition: border-color 0.15s ease, background-color 0.15s ease !important;
}
div[data-testid="stVerticalBlockBorderWrapper"]:hover {
    background: var(--card-hover) !important;
    border-color: var(--line) !important;
}

/* Métriques & Chiffres tabulaires (jamais tronqués) */
div[data-testid="stMetric"],
div[data-testid="stMetric"] > div {
    overflow: visible !important;
}
div[data-testid="stMetricValue"],
div[data-testid="stMetricValue"] > div,
div[data-testid="stMetricValue"] [data-testid="stMarkdownContainer"] p,
.tabular-nums {
    font-variant-numeric: tabular-nums !important;
    font-weight: 700 !important;
    letter-spacing: -0.02em !important;
    color: var(--text) !important;
    font-size: clamp(1.05rem, 2.6vw, 1.45rem) !important;
    line-height: 1.2 !important;
    white-space: normal !important;
    overflow: visible !important;
    text-overflow: clip !important;
    word-break: break-word !important;
}
div[data-testid="stMetricLabel"],
div[data-testid="stMetricLabel"] > div,
div[data-testid="stMetricLabel"] p {
    text-transform: uppercase !important;
    font-size: 0.74rem !important;
    font-weight: 600 !important;
    letter-spacing: 0.06em !important;
    color: var(--muted) !important;
    white-space: normal !important;
    overflow: visible !important;
    text-overflow: clip !important;
}
.lr-hero-value {
    font-size: clamp(1.65rem, 5vw, 2.4rem);
    font-weight: 700;
    letter-spacing: 0.02em;
    font-variant-numeric: tabular-nums;
    line-height: 1.15;
    color: var(--text);
    word-break: break-word;
}
.lr-hero-value.ok { color: var(--ok); }
.lr-hero-value.bad { color: var(--bad); }

/* Grille cartes CSS utilitaire */
.lr-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
    gap: 12px;
}
.lr-card {
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 20px;
    padding: 14px 16px;
}
.lr-item {
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 12px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}
.lr-item + .lr-item {
    margin-top: 8px;
}

/* Onglets (14px conteneur, 12px onglet actif) */
div[data-baseweb="tab-list"] {
    background: var(--card) !important;
    border: 1px solid var(--line) !important;
    border-radius: 14px !important;
    padding: 4px !important;
    gap: 4px !important;
    margin-bottom: 0.75rem !important;
    overflow-x: auto !important;
    scrollbar-width: none !important;
}
button[data-baseweb="tab"] {
    border-radius: 10px !important;
    padding: 6px 12px !important;
    font-size: 0.88rem !important;
    font-weight: 600 !important;
    color: var(--muted) !important;
    background: transparent !important;
    white-space: nowrap !important;
    transition: background-color 0.15s ease, color 0.15s ease !important;
}
button[data-baseweb="tab"]:hover {
    background: var(--card-hover) !important;
    color: var(--text) !important;
}
button[data-baseweb="tab"][aria-selected="true"] {
    background: var(--accent) !important;
    color: var(--accent-fg) !important;
}
div[data-baseweb="tab-highlight"], div[data-baseweb="tab-border"] {
    display: none !important;
}

/* Boutons (12px) */
.stButton > button,
.stDownloadButton > button,
div[data-testid="stPopover"] > div > button {
    border-radius: 12px !important;
    border: 1px solid var(--line) !important;
    background: var(--card) !important;
    color: var(--text) !important;
    font-weight: 600 !important;
    font-size: 0.9rem !important;
    padding: 8px 14px !important;
    box-shadow: none !important;
    transition: background-color 0.15s ease, transform 0.1s ease, border-color 0.15s ease !important;
}
.stButton > button:hover,
.stDownloadButton > button:hover,
div[data-testid="stPopover"] > div > button:hover {
    background: var(--card-hover) !important;
    border-color: var(--line) !important;
}
.stButton > button:active,
.stDownloadButton > button:active {
    transform: scale(0.98) !important;
}
.stButton > button[kind="primary"] {
    background: var(--accent) !important;
    border-color: var(--accent) !important;
    color: var(--accent-fg) !important;
}
.stButton > button[kind="primary"]:hover {
    opacity: 0.92 !important;
    background: var(--accent) !important;
}

/* Champs de formulaire (12px) */
div[data-baseweb="input"],
div[data-baseweb="select"] > div,
textarea,
div[data-testid="stNumberInput"] > div > div {
    border-radius: 12px !important;
    border: 1px solid var(--line) !important;
    background-color: var(--card) !important;
    color: var(--text) !important;
    box-shadow: none !important;
}
div[data-baseweb="input"] input,
div[data-baseweb="select"] span,
textarea {
    color: var(--text) !important;
}
div[data-baseweb="input"]:focus-within,
div[data-baseweb="select"] > div:focus-within {
    border-color: var(--accent) !important;
    box-shadow: none !important;
}

/* Zones vides / Upload CSV en pointillés (20px) */
section[data-testid="stFileUploaderDropzone"] {
    border-radius: 20px !important;
    border: 1.5px dashed var(--line) !important;
    background: var(--card) !important;
}

/* Listes, Expanders, Dataframes, Bannières (16px) */
div[data-testid="stDataFrame"],
details[data-testid="stExpander"],
div[data-testid="stAlert"] {
    border-radius: 16px !important;
    border: 1px solid var(--line) !important;
    background: var(--card) !important;
    box-shadow: none !important;
    overflow: hidden !important;
}
div[data-testid="stDataFrame"] * {
    font-variant-numeric: tabular-nums !important;
}

/* Toasts flottants (14px + ombre) */
div[data-testid="stToast"] {
    border-radius: 14px !important;
    border: 1px solid var(--line) !important;
    background: var(--card) !important;
    color: var(--text) !important;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25) !important;
    bottom: calc(14px + env(safe-area-inset-bottom)) !important;
}

/* Modales (24px desktop, bottom-sheet mobile < 560px) */
div[data-testid="stDialog"] {
    background: rgba(0, 0, 0, 0.55) !important;
    backdrop-filter: blur(4px) !important;
}
div[data-testid="stDialog"] div[role="dialog"] {
    background: var(--card) !important;
    border: 1px solid var(--line) !important;
    border-radius: 24px !important;
    max-width: 480px !important;
    color: var(--text) !important;
    box-shadow: none !important;
}
@media (max-width: 560px) {
    div.block-container {
        padding: 12px 12px 36px !important;
    }
    .lr-header {
        padding: 12px 14px;
    }
    div[data-testid="stDialog"] div[role="dialog"] {
        position: fixed !important;
        bottom: 0 !important;
        left: 0 !important;
        right: 0 !important;
        margin: 0 !important;
        max-width: 100% !important;
        width: 100% !important;
        border-radius: 24px 24px 0 0 !important;
    }
}
"""


def current_theme() -> str:
    """Nom du thème actif (lu depuis la session ou `data/theme.json`)."""
    if "ui_theme" not in st.session_state:
        saved = storage.load_json(config.DATA_DIR / "theme.json", {}).get("ui_theme", DEFAULT_THEME)
        st.session_state["ui_theme"] = saved if saved in THEMES else DEFAULT_THEME
    t = st.session_state["ui_theme"]
    return t if t in THEMES else DEFAULT_THEME


def apply_theme() -> None:
    """Injecte le CSS LaRuche (tokens, typographie, rayons stricts et double thème natif)."""
    theme_name = current_theme()
    mode = THEMES.get(theme_name, {}).get("mode", "auto")
    override = ""
    if mode == "light":
        override = _LARUCHE_FORCE_LIGHT
    elif mode == "dark":
        override = _LARUCHE_FORCE_DARK
    full_css = f"<style>{_LARUCHE_TOKENS_CSS}\n{override}\n{_SHARED_THEME_RULES}</style>"
    st.markdown(full_css, unsafe_allow_html=True)


def render_theme_selector(col) -> None:
    """Affiche un bouton popover permettant de basculer entre Auto, Sombre et Clair."""
    cur = current_theme()
    icon_lbl = {"Auto (Système)": "◐", "Sombre": "☾", "Clair": "☀"}.get(cur, "◐")
    with col.popover(icon_lbl, help=f"Thème LaRuche : {cur}", width="stretch"):
        st.markdown("**Apparence**")
        options = list(THEMES.keys())
        picked = st.radio(
            "Thème",
            options,
            index=options.index(cur),
            key="ui_theme_radio",
            captions=[THEMES[k]["description"] for k in options],
            label_visibility="collapsed",
        )
        if picked != cur:
            st.session_state["ui_theme"] = picked
            storage.save_json(config.DATA_DIR / "theme.json", {"ui_theme": picked})
            st.rerun()

MONTH_NAMES = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
]


def month_label(month: str) -> str:
    """« 2026-10 » -> « Octobre 2026 »."""
    year, num = month.split("-")
    return f"{MONTH_NAMES[int(num) - 1].capitalize()} {year}"


def kpi(col, label: str, value: str, delta: str | None = None, help: str | None = None) -> None:
    """Affiche un indicateur encadré dans une carte visuelle."""
    with col.container(border=True):
        st.metric(label, value, help=help)
        if delta:
            st.caption(delta)


def _selected_row(event) -> int | None:
    """Indice de la ligne cliquée dans `st.dataframe` (sélection de ligne ou de cellule)."""
    sel = getattr(event, "selection", None)
    if not sel:
        return None
    rows = getattr(sel, "rows", None) or sel.get("rows", [])
    if rows:
        return int(rows[0])
    cells = getattr(sel, "cells", None) or sel.get("cells", [])
    if cells:
        return int(cells[0][0])
    return None


def _selected_cell(event) -> tuple[int, str] | None:
    """Couple `(row_idx, col_name)` si une cellule précise a été cliquée dans `st.dataframe`."""
    sel = getattr(event, "selection", None)
    if not sel:
        return None
    cells = getattr(sel, "cells", None) or sel.get("cells", [])
    if cells:
        row_idx, col_name = cells[0]
        return int(row_idx), str(col_name)
    return None


def navigate_to_category(category: str) -> None:
    """Programme l'ouverture de « Catégories et budgets → Détail par catégorie » sur `category`."""
    if not category or pd.isna(category) or str(category) == "Total":
        return
    st.session_state["_pending_cat_nav"] = str(category)
    st.rerun()


def _close_transaction_dialog() -> None:
    """Nettoie l'état de sélection à la fermeture de la fiche de détail."""
    st.session_state["_selected_tx"] = None
    st.session_state["_tx_last_seen"] = {}
    st.session_state["_tx_table_reset"] = st.session_state.get("_tx_table_reset", 0) + 1


def show_table(
    df: pd.DataFrame,
    private: bool,
    money: tuple[str, ...] = (),
    pct: tuple[str, ...] = (),
    dates: tuple[str, ...] = (),
    categories: tuple[str, ...] = (),
    ops: pd.DataFrame | None = None,
    ctx=None,
    key: str | None = None,
    **kwargs,
) -> "st.delta_generator.DeltaGenerator | object":
    """Affiche un tableau ; montants masqués en mode confidentiel, pastille de couleur sur les catégories.

    - Un clic sur une cellule de colonne `categories` ouvre directement « Détail par catégorie » sur cette catégorie.
    - Si `ops` est fourni, un clic sur toute autre cellule (ou sur la ligne) ouvre la fiche de détail
      de la transaction correspondante (`ops.iloc[row_idx]`).
    """
    out = df.copy()
    cat_cols = tuple(c for c in categories if c in out)
    for c in cat_cols:
        out[c] = out[c].map(lambda v: v if v == "Total" or pd.isna(v) else colors.category_label(str(v)))
    cfg = {c: st.column_config.DateColumn(format="DD/MM/YYYY") for c in dates if c in out}
    cfg.update({c: st.column_config.NumberColumn(format="%.1f %%") for c in pct if c in out})
    for c in money:
        if c not in out:
            continue
        if private:
            out[c] = config.HIDDEN_AMOUNT + " €"
        else:
            cfg[c] = st.column_config.NumberColumn(format="%.2f €")

    has_ops = ops is not None and not out.empty
    has_cats = bool(cat_cols) and not out.empty
    if has_ops or has_cats:
        reset_id = st.session_state.get("_tx_table_reset", 0)
        base_key = key or kwargs.pop("key", None) or f"tbl_{id(df)}"
        widget_key = f"tx_tbl_{base_key}_{reset_id}"
        event = st.dataframe(
            out,
            hide_index=True,
            column_config=cfg,
            width="stretch",
            key=widget_key,
            on_select="rerun",
            selection_mode=("single-row", "single-cell"),
            **kwargs,
        )
        if has_ops and has_cats:
            st.caption(
                "💡 Cliquez sur une ligne pour ouvrir la fiche de la transaction, "
                "ou sur une **Catégorie** pour voir son détail."
            )
        elif has_ops:
            st.caption("💡 Cliquez sur une ligne pour ouvrir la fiche détaillée de la transaction.")
        elif has_cats:
            st.caption("💡 Cliquez sur une catégorie pour ouvrir son détail.")

        cell = _selected_cell(event)
        row_idx = _selected_row(event)
        if cell is not None and cell[1] in cat_cols and 0 <= cell[0] < len(df):
            raw_cat = df.iloc[cell[0]][cell[1]]
            if pd.notna(raw_cat) and str(raw_cat) != "Total":
                navigate_to_category(str(raw_cat))
        elif not has_ops and has_cats and row_idx is not None and 0 <= row_idx < len(df):
            raw_cat = df.iloc[row_idx][cat_cols[0]]
            if pd.notna(raw_cat) and str(raw_cat) != "Total":
                navigate_to_category(str(raw_cat))
        elif has_ops:
            last_seen = st.session_state.setdefault("_tx_last_seen", {})
            if row_idx is not None and 0 <= row_idx < len(ops):
                if last_seen.get(widget_key) != row_idx:
                    last_seen[widget_key] = row_idx
                    st.session_state["_selected_tx"] = ops.iloc[row_idx].to_dict()
            else:
                last_seen.pop(widget_key, None)
        return event

    if key and "key" not in kwargs:
        kwargs["key"] = key
    return st.dataframe(out, hide_index=True, column_config=cfg, width="stretch", **kwargs)


def csv_download(df: pd.DataFrame, label: str, filename: str, key: str) -> None:
    """Bouton d'export CSV (séparateur « ; », compatible Excel français)."""
    data = df.to_csv(index=False, sep=";", decimal=",").encode("utf-8-sig")
    st.download_button(label, data, file_name=filename, mime="text/csv", key=key)


def color_picker(category: str, key: str) -> None:
    """Choix de la couleur (pastille) d'une catégorie, enregistré aussitôt."""
    current = colors.category_emoji(category)
    palette = list(config.COLOR_PALETTE)
    choice = st.radio("Couleur", palette, index=palette.index(current), horizontal=True,
                      key=f"{key}_{current}", help="Couleur utilisée dans les tableaux et les graphiques.")
    if choice != current:
        storage.set_category_color(category, choice)
        st.rerun()
    if current != colors.default_emoji(category) and st.button("↺ Couleur d'origine", key=f"{key}_reset"):
        storage.set_category_color(category, None)
        st.rerun()


NEW_COLUMN = "Ou créer une catégorie"


def new_category_column() -> "st.column_config.TextColumn":
    """Colonne de saisie libre, à placer à côté d'une liste déroulante de catégories."""
    return st.column_config.TextColumn(
        NEW_COLUMN, help="Tapez un nom : la catégorie est créée si elle n'existe pas, puis appliquée à la ligne. "
                         "Prioritaire sur la liste déroulante.")


def notify(message: str) -> None:
    """Met un message en attente ; `show_notifications` l'affiche au prochain affichage de l'app."""
    st.session_state.setdefault("notifications", []).append(message)


def show_notifications() -> None:
    for message in st.session_state.pop("notifications", []):
        st.toast(message, icon="✅")


def resolve_category(ctx, typed: str) -> str:
    """Catégorie correspondant au texte saisi : l'existante (casse et accents ignorés) ou une nouvelle, créée."""
    name = " ".join(typed.split())
    rules = storage.load_rules()
    known = [*categorize.all_categories(rules, ctx.corrections), *ctx.exp_all["category"].unique(),
             config.OTHER_CATEGORY]
    folded = cleaning.fold_text(name)
    existing = next((c for c in known if cleaning.fold_text(c) == folded), None)
    if existing:
        return existing
    rules[name] = []
    storage.save_rules(rules)
    notify(f"Catégorie « {name} » créée.")
    return name


def chosen_categories(ctx, edited: pd.DataFrame, column: str) -> pd.Series:
    """Catégorie choisie par ligne : le texte tapé dans « Ou créer une catégorie » l'emporte sur la liste."""
    chosen = edited[column]
    if NEW_COLUMN not in edited:
        return chosen
    typed = edited[NEW_COLUMN].fillna("").astype(str).str.strip()
    names = {t: resolve_category(ctx, t) for t in typed.unique() if t}
    return chosen.where(typed == "", typed.map(names))


def save_corrections_update(updates: dict[str, str]) -> None:
    storage.save_corrections({**storage.load_corrections(), **updates})


def need_data(ctx) -> bool:
    """Affiche un message et renvoie False si aucune donnée n'est chargée."""
    if not ctx.has_data:
        st.info("Importez un ou plusieurs fichiers CSV dans la barre latérale pour commencer.")
    return ctx.has_data


# ----------------------------------------------------------------------------
# Sélecteur de période (Mois, Année, Période à 2 dates, Toutes les périodes)
# ----------------------------------------------------------------------------
PERIOD_SCOPES = ["Mois", "Année", "Période", "Toutes les périodes"]


def select_period(
    exp_all: pd.DataFrame,
    inc_all: pd.DataFrame,
    all_months: list[str],
    key_prefix: str = "period",
    default_scope: str = "Mois",
) -> tuple[pd.DataFrame, pd.DataFrame, list[str]]:
    """Sélecteur de période à 4 modes : Mois, Année, Période (Du / Au), Toutes les périodes.

    Renvoie `(exp_filtré, inc_filtré, mois_sélectionnés)`.
    """
    if not all_months or exp_all.empty:
        return exp_all, inc_all, []

    scope_key = f"{key_prefix}_scope"
    if st.session_state.get(scope_key) not in PERIOD_SCOPES:
        st.session_state[scope_key] = default_scope
    c1, c2, c3, c_info = st.columns([2.2, 1.5, 1.1, 1.2], vertical_alignment="center")
    scope = c1.segmented_control(
        "Période",
        PERIOD_SCOPES,
        key=scope_key,
        label_visibility="collapsed",
        help="Mois : un mois précis. Année : une année entière. Période : entre deux dates calendaires. "
             "Toutes les périodes : l'ensemble des données.",
    ) or default_scope

    if scope == "Toutes les périodes":
        c_info.caption(f"📅 **{len(all_months)}** mois · **{len(exp_all)}** dépenses")
        return exp_all, inc_all, list(all_months)

    if scope == "Année":
        years = sorted({m[:4] for m in all_months}, reverse=True)
        yr_key = f"{key_prefix}_year"
        if st.session_state.get(yr_key) not in years:
            st.session_state[yr_key] = years[0]
        cur_idx = years.index(st.session_state[yr_key])
        b_prev, b_sel, b_next = c2.columns([0.22, 0.56, 0.22], vertical_alignment="center")
        if b_prev.button("◀", key=f"{key_prefix}_yr_prev", disabled=cur_idx >= len(years) - 1, help="Année précédente", width="stretch"):
            st.session_state[yr_key] = years[cur_idx + 1]
            st.rerun()
        if b_next.button("▶", key=f"{key_prefix}_yr_next", disabled=cur_idx <= 0, help="Année suivante", width="stretch"):
            st.session_state[yr_key] = years[cur_idx - 1]
            st.rerun()
        pick_yr = b_sel.selectbox("Année", years, key=yr_key, label_visibility="collapsed")
        months = [m for m in all_months if m.startswith(pick_yr)]
        exp_sub, inc_sub = exp_all[exp_all["month"].isin(months)], inc_all[inc_all["month"].isin(months)]
        c_info.caption(f"📅 **{len(months)}** mois · **{len(exp_sub)}** dépenses")
        return exp_sub, inc_sub, months

    if scope == "Mois":
        options = sorted(all_months, reverse=True)
        m_key = f"{key_prefix}_month"
        if st.session_state.get(m_key) not in options:
            st.session_state[m_key] = options[0]
        cur_idx = options.index(st.session_state[m_key])
        b_prev, b_sel, b_next = c2.columns([0.2, 0.6, 0.2], vertical_alignment="center")
        if b_prev.button("◀", key=f"{key_prefix}_m_prev", disabled=cur_idx >= len(options) - 1, help="Mois précédent", width="stretch"):
            st.session_state[m_key] = options[cur_idx + 1]
            st.rerun()
        if b_next.button("▶", key=f"{key_prefix}_m_next", disabled=cur_idx <= 0, help="Mois suivant", width="stretch"):
            st.session_state[m_key] = options[cur_idx - 1]
            st.rerun()
        pick_m = b_sel.selectbox("Mois", options, key=m_key, format_func=month_label, label_visibility="collapsed")
        months = [pick_m]
        exp_sub, inc_sub = exp_all[exp_all["month"] == pick_m], inc_all[inc_all["month"] == pick_m]
        c_info.caption(f"📅 **{len(exp_sub)}** dépense(s) · **{len(inc_sub)}** entrée(s)")
        return exp_sub, inc_sub, months

    # Mode « Période » : 2 champs calendaires (Du / Au)
    min_dt = exp_all["date"].min().date()
    max_dt = exp_all["date"].max().date()
    if not inc_all.empty:
        min_dt = min(min_dt, inc_all["date"].min().date())
        max_dt = max(max_dt, inc_all["date"].max().date())

    k_start, k_end = f"{key_prefix}_start", f"{key_prefix}_end"
    cur_start = st.session_state.get(k_start, min_dt)
    cur_end = st.session_state.get(k_end, max_dt)
    if cur_start < min_dt or cur_start > max_dt:
        cur_start = min_dt
    if cur_end < min_dt or cur_end > max_dt:
        cur_end = max_dt

    d_start = c2.date_input(
        "Du", value=cur_start, min_value=min_dt, max_value=max_dt,
        format="DD/MM/YYYY", key=k_start, label_visibility="collapsed",
    )
    d_end = c3.date_input(
        "Au", value=cur_end, min_value=min_dt, max_value=max_dt,
        format="DD/MM/YYYY", key=k_end, label_visibility="collapsed",
    )
    if d_start and d_end:
        start_d, end_d = (d_start, d_end) if d_start <= d_end else (d_end, d_start)
        exp_sub = exp_all[(exp_all["date"].dt.date >= start_d) & (exp_all["date"].dt.date <= end_d)]
        inc_sub = inc_all[(inc_all["date"].dt.date >= start_d) & (inc_all["date"].dt.date <= end_d)]
        months = sorted(set(exp_sub["month"]) | set(inc_sub["month"])) or [end_d.strftime("%Y-%m")]
        return exp_sub, inc_sub, months

    return exp_all, inc_all, list(all_months)


# ----------------------------------------------------------------------------
# Recherche globale et page « Toutes les transactions »
# ----------------------------------------------------------------------------
def _all_active_tags(ctx) -> list[str]:
    """Liste triée de tous les tags connus ou présents sur les transactions (dépenses et revenus)."""
    known = set((ctx.tags or {}).get("known", []))
    for frame in (ctx.exp_all, ctx.inc_all):
        if frame is not None and "tags" in frame:
            for val in frame["tags"].dropna().unique():
                for t in str(val).split(","):
                    if t.strip():
                        known.add(t.strip())
    return sorted(known, key=str.casefold)


def _filter_transactions(df: pd.DataFrame, query: str, selected_tags: list[str] | None = None) -> pd.DataFrame:
    """Filtre les transactions selon le texte saisi (libellé, tag, catégorie, montant, date, réf) et les tags."""
    out = df
    if selected_tags and "tags" in out:
        wanted = {t.casefold() for t in selected_tags}
        mask = out["tags"].fillna("").map(
            lambda s: wanted.issubset({t.strip().casefold() for t in str(s).split(",") if t.strip()})
        )
        out = out[mask]
    q = (query or "").strip()
    if not q or out.empty:
        return out
    date_fr = out["date"].dt.strftime("%d/%m/%Y")
    date_iso = out["date"].dt.strftime("%Y-%m-%d")
    amt_dot = out["amount"].map(lambda v: f"{float(v):.2f}")
    amt_comma = amt_dot.str.replace(".", ",", regex=False)
    refs = out["ref"].fillna("") if "ref" in out else ""
    tags_col = out["tags"].fillna("") if "tags" in out else ""
    sub_col = out["subcategory"].fillna("") if "subcategory" in out else ""
    raw_haystack = (
        out["label"].fillna("") + " " + out["norm"].fillna("") + " " + out["category"].fillna("") + " "
        + sub_col + " " + tags_col + " " + refs + " " + date_fr + " " + date_iso + " " + amt_dot + " " + amt_comma
    ).str.casefold()
    folded_haystack = raw_haystack.map(cleaning.fold_text)
    mask = pd.Series(True, index=out.index)
    for token in q.split():
        clean_tok = token.lstrip("#").casefold()
        if not clean_tok:
            continue
        folded_tok = cleaning.fold_text(clean_tok)
        tok_match = raw_haystack.str.contains(clean_tok, regex=False)
        if folded_tok:
            tok_match = tok_match | folded_haystack.str.contains(folded_tok, regex=False)
        mask = mask & tok_match
    return out[mask]


def _format_tx_table(ctx, ops: pd.DataFrame) -> pd.DataFrame:
    """Construit le DataFrame d'affichage pour une liste de transactions."""
    src_names = ops["file"].map(lambda fid: ctx.sources.get(fid, {}).get("name", fid)) if "file" in ops else "—"
    tags_col = ops["tags"].fillna("").map(
        lambda s: " · ".join(f"🏷️ {t.strip()}" for t in str(s).split(",") if t.strip()) or "—"
    ) if "tags" in ops else "—"
    return pd.DataFrame({
        "Date": ops["date"].dt.date,
        "Libellé": ops["label"],
        "Catégorie": ops["category"],
        "Sous-catégorie": ops["subcategory"].where(ops["subcategory"] != "", config.NO_SUBCATEGORY),
        "Tags": tags_col,
        "Type": ops["type"],
        "Montant": ops["amount"],
        "Référence": ops["ref"].replace("", "—") if "ref" in ops else "—",
        "Fichier": src_names,
    })


def _render_all_transactions_page(ctx, query: str, show_all: bool) -> None:
    """Page de recherche / intégralité des transactions avec sélecteur de période dédié, filtres, KPIs et export CSV."""
    st.subheader("🔍 Recherche de transactions" if query.strip() and not show_all else "📋 Intégralité des transactions")

    exp_period, inc_period, search_months = select_period(
        ctx.exp_all, ctx.inc_all, ctx.all_months, key_prefix="search_period", default_scope="Toutes les périodes"
    )

    f0, f1, f2, f3, f4 = st.columns([1.3, 1.8, 1.8, 1.3, 1.4])
    flow_choice = f0.selectbox(
        "Flux", ["Dépenses", "Revenus", "Tous les flux"], key="all_tx_flow"
    )
    if flow_choice == "Dépenses":
        pool = exp_period
    elif flow_choice == "Revenus":
        pool = inc_period
    else:
        pool = pd.concat([exp_period, inc_period], ignore_index=True)

    all_cats = categorize.all_categories(ctx.rules, ctx.corrections)
    for c in pool["category"].dropna().unique() if "category" in pool else []:
        if c not in all_cats:
            all_cats.append(c)
    all_tags = _all_active_tags(ctx)

    picked_cats = f1.multiselect(
        "Catégories", all_cats, format_func=colors.category_label, key="all_tx_cats",
        placeholder="Toutes les catégories",
    )
    selected_tags = f2.multiselect(
        "Tags", all_tags, key="all_tx_tags", placeholder="🏷️ Tous les tags",
    )
    type_opts = ["Tous", config.RECURRING_LABEL, config.ONESHOT_LABEL]
    if flow_choice in ("Revenus", "Tous les flux"):
        type_opts.append("Revenu")
    type_filter = f3.selectbox(
        "Type d'opération", type_opts, key="all_tx_type"
    )
    sort_by = f4.selectbox(
        "Trier par",
        ["Date (plus récent)", "Date (plus ancien)", "Montant (décroissant)", "Montant (croissant)"],
        key="all_tx_sort",
    )

    filtered = _filter_transactions(pool, query, selected_tags)
    if picked_cats:
        filtered = filtered[filtered["category"].isin(picked_cats)]
    if type_filter != "Tous":
        if type_filter == "Revenu":
            filtered = filtered[filtered["flow"] == "inc"] if "flow" in filtered else filtered[filtered["type"] == type_filter]
        else:
            filtered = filtered[filtered["type"] == type_filter]

    sort_col, asc = {
        "Date (plus récent)": ("date", False),
        "Date (plus ancien)": ("date", True),
        "Montant (décroissant)": ("amount", False),
        "Montant (croissant)": ("amount", True),
    }[sort_by]
    filtered = filtered.sort_values(sort_col, ascending=asc, kind="stable").reset_index(drop=True)

    c1, c2, c3, c4 = st.columns(4)
    kpi(c1, "Transactions affichées", f"{len(filtered)} / {len(pool)}")
    kpi(c2, "Total", config.fmt_amount(float(filtered["amount"].sum()), ctx.private))
    kpi(c3, "Montant moyen", config.fmt_amount(float(filtered["amount"].mean()) if not filtered.empty else 0.0, ctx.private))
    period_str = f"{filtered['date'].min():%d/%m/%Y} → {filtered['date'].max():%d/%m/%Y}" if not filtered.empty else "—"
    kpi(c4, "Période couverte", period_str)

    if filtered.empty:
        st.info("Aucune transaction ne correspond à ces critères.")
        return

    table = _format_tx_table(ctx, filtered)
    sig = zlib.crc32(
        f"{flow_choice}|{query}|{selected_tags}|{search_months}|{len(pool)}|{picked_cats}|{type_filter}|{sort_by}".encode("utf-8")
    )
    show_table(
        table, ctx.private, money=("Montant",), dates=("Date",), categories=("Catégorie",),
        ops=filtered, ctx=ctx, key=f"all_tx_page_{sig}",
    )
    csv_download(table, "Exporter ces transactions en CSV", "transactions.csv", "dl_all_tx_page")


def _on_tx_page_button() -> None:
    """Bascule entre la vue « Toutes les transactions / Recherche » et le retour aux onglets."""
    show_all = st.session_state.get("show_all_tx_page", False)
    has_query = bool((st.session_state.get("global_tx_search") or "").strip())
    if show_all or has_query:
        st.session_state["show_all_tx_page"] = False
        st.session_state["global_tx_search"] = ""
    else:
        st.session_state["show_all_tx_page"] = True


def _toggle_private() -> None:
    st.session_state["private"] = not bool(st.session_state.get("private", False))


_LARUCHE_LOGO_SVG = (
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" '
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
    '<path d="M4 17V7l8 6 8-6v10"/>'
    '</svg>'
)


def _render_laruche_header(ctx) -> None:
    """En-tête LaRuche : logo squircle 30x30 + nom à gauche, pastille statut + état à droite."""
    n_files = len(ctx.sources) if ctx.sources else 0
    dot_cls = "ok" if ctx.has_data else "bad"
    status_txt = f"{n_files} source{'s' if n_files > 1 else ''}" if ctx.has_data else "Aucune donnée"
    if ctx.private:
        status_txt += " · Confidentiel"
    st.markdown(
        f"""
        <div class="lr-header">
          <div class="lr-header-left">
            <span class="lr-logo-squircle" aria-hidden="true">{_LARUCHE_LOGO_SVG}</span>
            <span class="lr-title">Mbongo</span>
          </div>
          <div class="lr-header-right">
            <span class="lr-status-pill">
              <span class="lr-status-dot {dot_cls}"></span>
              <span>{status_txt}</span>
            </span>
          </div>
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_search_and_all_transactions(ctx) -> bool:
    """Affiche l'en-tête LaRuche + barre de recherche + bouton transactions + thème + mode confidentiel.

    Renvoie True lorsqu'une recherche est active ou que la page « Toutes les transactions » est ouverte
    (masque alors le reste des onglets et de l'application).
    """
    _render_laruche_header(ctx)

    if not ctx.has_data:
        c_info, c_theme, c_priv = st.columns([5.0, 0.55, 0.55], vertical_alignment="center")
        c_info.caption("Importez un ou plusieurs fichiers CSV dans la barre latérale pour commencer.")
        render_theme_selector(c_theme)
        priv_lbl = "Masqué" if ctx.private else "Aperçu"
        c_priv.button(
            "🙈" if ctx.private else "👁",
            key="top_private_btn_empty",
            width="stretch",
            type="primary" if ctx.private else "secondary",
            help=f"Mode confidentiel ({priv_lbl})",
            on_click=_toggle_private,
        )
        return False
    show_all = st.session_state.get("show_all_tx_page", False)

    c_search, c_btn, c_theme, c_priv = st.columns([3.4, 1.5, 0.55, 0.55], vertical_alignment="center")
    query = c_search.text_input(
        "Rechercher une transaction",
        key="global_tx_search",
        type="search",
        live=True,
        placeholder="Rechercher (libellé, #tag, catégorie, montant, référence, date…)",
        label_visibility="collapsed",
    ) or ""
    active = show_all or bool(query.strip())
    total_ops = len(ctx.exp_all) + len(ctx.inc_all)
    btn_label = "← Retour" if active else f"Opérations ({total_ops})"
    btn_type = "primary" if active else "secondary"
    shortcut = "Esc" if (active and not st.session_state.get("_selected_tx")) else None
    c_btn.button(
        btn_label,
        key="toggle_all_tx_page",
        width="stretch",
        type=btn_type,
        shortcut=shortcut,
        on_click=_on_tx_page_button,
    )
    render_theme_selector(c_theme)
    priv_help = "Mode confidentiel actif (cliquer pour afficher les montants)" if ctx.private else "Masquer les montants (Mode confidentiel)"
    c_priv.button(
        "🙈" if ctx.private else "👁",
        key="top_private_btn",
        width="stretch",
        type="primary" if ctx.private else "secondary",
        help=priv_help,
        on_click=_toggle_private,
    )

    if active:
        _render_all_transactions_page(ctx, query, show_all)
        return True

    return False


# ----------------------------------------------------------------------------
# Fiche de détail d'une transaction (modale @st.dialog)
# ----------------------------------------------------------------------------
def _clean_str(val) -> str:
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return ""
    return str(val).strip()


def _resolve_tx_category(
    tid: str, norm: str, amount: float, bank_cat: str,
    rules: dict[str, list[str]], corrections: dict[str, str], bank_map: dict[str, str],
    default_cat: str | None = None,
) -> tuple[str, str]:
    """Détermine la catégorie actuelle et la raison précise de son attribution."""
    if tid and tid in corrections:
        return corrections[tid], "Correction manuelle (cette opération)"
    if norm in corrections:
        return corrections[norm], "Correction manuelle (libellé)"
    matched_cat, matched_rule = categorize.match_rule_detail(norm, rules, amount)
    if matched_cat:
        return matched_cat, f"Règle « {matched_rule} »"
    if bank_cat and default_cat is None:
        mapped = categorize.map_bank_category(bank_cat, list(rules), bank_map)
        if mapped:
            key = cleaning.fold_text(bank_cat)
            mode = "correspondance personnalisée" if key in (bank_map or {}) else "correspondance automatique"
            return mapped, f"Catégorie banque « {bank_cat} » ({mode})"
    return (default_cat or config.OTHER_CATEGORY), "Catégorie par défaut (aucun mot-clé ni correction)"


def _resolve_tx_subcategory(tid: str, norm: str, bank_cat: str, subcat_map: dict[str, str]) -> tuple[str, str]:
    """Détermine la sous-catégorie actuelle et son origine."""
    if tid and tid in subcat_map:
        sub = subcat_map[tid]
        return sub, ("Attribuée à cette opération" if sub else "Retirée sur cette opération")
    if norm in subcat_map:
        sub = subcat_map[norm]
        return sub, ("Attribuée manuellement" if sub else "Retirée manuellement")
    if bank_cat:
        return bank_cat, "Catégorie fournie par la banque"
    return "", "Aucune"


def _all_category_options(ctx, rules: dict, corrections: dict) -> list[str]:
    cats = categorize.all_categories(rules, corrections)
    for c in ctx.exp_all["category"].unique():
        if c not in cats:
            cats.append(c)
    return cats


def _subcategory_options_for(
    ctx, category: str, subcat_list: dict[str, list[str]], current_sub: str
) -> list[str]:
    in_data = ctx.exp_all.loc[ctx.exp_all["category"] == category, "subcategory"].unique()
    known = {s for s in in_data if s} | set(subcat_list.get(category, []))
    if current_sub:
        known.add(current_sub)
    return sorted(known, key=str.casefold)


def _render_subscription_info(ctx, tx: dict, norm: str, recurrent: bool) -> None:
    """Affiche le bloc d'informations sur l'abonnement / récurrence si l'opération ou le libellé est récurrent."""
    sub_row = None
    cluster = tx.get("cluster")
    if not ctx.subs.empty:
        if cluster is not None and (ctx.subs["cluster"] == cluster).any():
            sub_row = ctx.subs[ctx.subs["cluster"] == cluster].iloc[0]
        elif (ctx.subs["norm"] == norm).any():
            sub_row = ctx.subs[ctx.subs["norm"] == norm].iloc[0]

    if not recurrent and sub_row is None:
        return

    with st.container(border=True):
        st.markdown("#### 🔄 Détail de la récurrence / abonnement")
        if not recurrent and sub_row is not None:
            st.info(
                f"Cette opération précise ({config.fmt_amount(float(tx.get('amount', 0.0)), ctx.private)}) "
                f"est ponctuelle, mais d'autres opérations de même libellé (« {norm} ») sont détectées comme "
                f"récurrentes et apparaissent dans **Abonnements**. Pour exclure ce libellé des abonnements, "
                f"choisissez **{config.ONESHOT_LABEL}** dans *Modifier le classement et les tags*."
            )
        if sub_row is not None:
            c1, c2, c3, c4 = st.columns(4)
            kpi(c1, "Fréquence", str(sub_row["Fréquence"]), f"Écart médian : {float(sub_row['Écart médian (j)']):.0f} j")
            kpi(c2, "Montant de référence", config.fmt_amount(float(sub_row["Montant"]), ctx.private),
                f"Origine : {sub_row['Origine']}")
            kpi(c3, "Coût annuel estimé", config.fmt_amount(float(sub_row["Coût annuel"]), ctx.private))
            active = bool(sub_row["Actif"])
            gap = max(float(sub_row["Écart médian (j)"]), 1.0)
            next_dt = pd.Timestamp(sub_row["Dernière date"]) + pd.Timedelta(days=round(gap))
            kpi(c4, "Statut", "Actif ✅" if active else "Terminé / Modifié ⏸️",
                f"Prochain estimé : {next_dt:%d/%m/%Y}" if active else f"Dernier : {pd.Timestamp(sub_row['Dernière date']):%d/%m/%Y}")
        else:
            ops = ctx.exp_all[ctx.exp_all["norm"] == norm].sort_values("date")
            ref_amt = recurrence.reference_amount(ops["amount"]) if not ops.empty else float(tx.get("amount", 0.0))
            gaps = ops["date"].drop_duplicates().diff().dt.days.dropna()
            med_gap = float(gaps.median()) if not gaps.empty else 30.0
            freq_label, per_year = recurrence.estimate_frequency(med_gap)
            c1, c2, c3 = st.columns(3)
            kpi(c1, "Fréquence estimée", freq_label, f"Écart médian : {med_gap:.0f} j")
            kpi(c2, "Montant de référence", config.fmt_amount(ref_amt, ctx.private))
            kpi(c3, "Coût annuel estimé", config.fmt_amount(ref_amt * per_year, ctx.private))


def _parse_tag_input(raw: str) -> list[str]:
    """Découpe une saisie de tags séparés par des virgules et retire un éventuel « # » initial."""
    out = []
    for part in raw.split(","):
        clean = " ".join(part.strip().lstrip("#").split())
        if clean and clean not in out:
            out.append(clean)
    return out


def _save_tx_tags(ctx, tags_data: dict, tid: str, norm: str, final_tags: list[str], apply_norm: bool) -> None:
    """Enregistre les tags sur la transaction individuelle ou sur toutes les opérations du même libellé."""
    tx_map = dict(tags_data.get("tx", {}))
    norm_map = dict(tags_data.get("norm", {}))
    known_set = set(tags_data.get("known", [])) | set(final_tags)
    if apply_norm:
        if final_tags:
            norm_map[norm] = final_tags
        else:
            norm_map.pop(norm, None)
        for frame in (ctx.exp_all, ctx.inc_all):
            if frame is not None and "tx_id" in frame and "norm" in frame:
                same_norm_ids = frame.loc[frame["norm"] == norm, "tx_id"].unique()
                for other_id in same_norm_ids:
                    tx_map.pop(str(other_id), None)
        tx_map.pop(tid, None)
    else:
        tx_map[tid] = final_tags
    storage.save_tags({
        "tx": tx_map,
        "norm": norm_map,
        "known": sorted(known_set, key=str.casefold),
    })


def _render_edit_controls(
    ctx, tid: str, norm: str, tx_date: pd.Timestamp, is_income: bool,
    category: str, subcategory: str, tx_tags: list[str],
    rules: dict, income_rules: dict, corrections: dict, subcat_map: dict,
    subcat_list: dict, rec_flags: dict, tags_data: dict, refunds: dict,
) -> None:
    """Contrôles d'édition directe de la catégorie, sous-catégorie, récurrence / remboursement et tags dans la modale."""
    with st.expander("✏️ Modifier le classement et les tags", expanded=True):
        ver = st.session_state.get("_dlg_edit_ver", 0)
        has_tx_override = (
            (tid in corrections) or (tid in subcat_map) or (tid in rec_flags) or (tid in refunds)
        )
        scope_norm_lbl = f"Toutes les opérations « {norm} »"
        scope_tx_lbl = f"Uniquement cette opération ({tx_date:%d/%m/%Y})"
        scope_options = [scope_norm_lbl, scope_tx_lbl]
        default_scope_idx = 1 if has_tx_override else 0

        top_left, top_right = st.columns([3.2, 1.4], vertical_alignment="center")
        chosen_scope = top_left.radio(
            "Portée des modifications",
            scope_options,
            index=default_scope_idx,
            horizontal=True,
            key=f"dlg_scope_{tid}_{ver}",
            help="Choisissez d'appliquer vos changements à toutes les opérations partageant ce libellé normalisé "
                 "ou uniquement à cette transaction précise (ex. marchand multi-usages : Amazon, PayPal, Apple…).",
        )
        only_this_tx = chosen_scope == scope_tx_lbl
        target_key = tid if only_this_tx else norm

        with top_right.popover("➕ Créer catégorie / sous-cat.", width="stretch"):
            new_cat = st.text_input(
                "Nouvelle catégorie", placeholder="Ex. Prime" if is_income else "Ex. Loisirs",
                key=f"dlg_new_cat_{tid}_{ver}",
            ).strip()
            new_sub = st.text_input(
                f"Nouvelle sous-catégorie dans « {category} »", placeholder="Ex. Mutuelle" if is_income else "Ex. Logiciels",
                key=f"dlg_new_sub_{tid}_{category}_{ver}",
            ).strip()

        if is_income:
            cats = categorize.all_income_categories(income_rules)
            if category not in cats:
                cats.append(category)
        else:
            cats = _all_category_options(ctx, rules, corrections)

        sub_opts = _subcategory_options_for(ctx, category, subcat_list, subcategory)
        sub_choices = [""] + sub_opts

        c1, c2, c3 = st.columns(3)
        chosen_cat = c1.selectbox(
            "Catégorie de revenu" if is_income else "Catégorie",
            cats, index=cats.index(category) if category in cats else 0,
            format_func=colors.category_label, key=f"dlg_cat_{tid}_{ver}",
        )
        if new_cat:
            if is_income:
                if new_cat not in income_rules and new_cat != config.OTHER_INCOME_CATEGORY:
                    storage.save_income_rules({**income_rules, new_cat: []})
                target_cat = new_cat
            else:
                target_cat = resolve_category(ctx, new_cat)
        else:
            target_cat = chosen_cat

        chosen_sub = c2.selectbox(
            "Sous-catégorie", sub_choices,
            index=sub_choices.index(subcategory) if subcategory in sub_choices else 0,
            format_func=lambda s: config.NO_SUBCATEGORY if s == "" else s,
            key=f"dlg_sub_{tid}_{category}_{ver}",
        )

        chosen_flag = None
        current_flag = None
        chosen_refund = None
        current_refund = ""
        if is_income:
            exp_cats = [c for c in _all_category_options(ctx, rules, corrections) if c != config.SAVINGS_CATEGORY]
            refund_opts = [""] + exp_cats
            current_refund = refunds.get(tid) if (only_this_tx and tid in refunds) else refunds.get(norm, "")
            if not only_this_tx and not current_refund and tid in refunds:
                current_refund = refunds[tid]
            chosen_refund = c3.selectbox(
                "💸 Déduire (Remboursement)",
                refund_opts,
                index=refund_opts.index(current_refund) if current_refund in refund_opts else 0,
                format_func=lambda c: "— Revenu classique —" if c == "" else f"Déduire de : {colors.category_label(c)}",
                key=f"dlg_refund_{tid}_{ver}",
                help="Si cette entrée d'argent est un remboursement (Santé / Mutuelle, retour d'achat, participation d'un proche), "
                     "rattachez-la à la catégorie de dépense correspondante : son montant sera automatiquement déduit des dépenses et du budget de cette catégorie.",
            )
        else:
            rec_options = [config.AUTO_LABEL, config.RECURRING_LABEL, config.ONESHOT_LABEL]
            if only_this_tx and tid in rec_flags:
                current_flag = config.RECURRING_LABEL if rec_flags[tid] else config.ONESHOT_LABEL
            elif norm in rec_flags:
                current_flag = config.RECURRING_LABEL if rec_flags[norm] else config.ONESHOT_LABEL
            elif tid in rec_flags:
                current_flag = config.RECURRING_LABEL if rec_flags[tid] else config.ONESHOT_LABEL
            else:
                current_flag = config.AUTO_LABEL
            chosen_flag = c3.selectbox(
                "Statut de récurrence (Type)", rec_options, index=rec_options.index(current_flag),
                key=f"dlg_rec_{tid}_{ver}",
                help="Forcez en abonnement / récurrent ou en dépense ponctuelle (selon la portée choisie ci-dessus), ou laissez la détection automatique.",
            )

        known_tags = sorted(set(tags_data.get("known", [])) | set(tx_tags), key=str.casefold)
        t1, t2 = st.columns(2)
        chosen_tags = t1.multiselect(
            "🏷️ Tags de la transaction",
            options=known_tags,
            default=tx_tags,
            key=f"dlg_tags_{tid}_{ver}",
            placeholder="Choisir un ou plusieurs tags…",
        )
        new_tag_str = t2.text_input(
            "Ou créer / ajouter des tags (séparés par une virgule)",
            placeholder="Ex. vacances, cadeau, remboursable",
            key=f"dlg_new_tag_{tid}_{ver}",
        ).strip()
        apply_norm = st.checkbox(
            f"Appliquer ces tags à toutes les opérations de même libellé (« {norm} »)",
            value=bool(st.session_state.get(f"dlg_apply_norm_{norm}", False)),
            key=f"dlg_apply_norm_chk_{tid}_{ver}",
        )
        st.session_state[f"dlg_apply_norm_{norm}"] = apply_norm
        added_tags = _parse_tag_input(new_tag_str)
        final_tags = list(dict.fromkeys([*chosen_tags, *added_tags]))
        norm_tags = tags_data.get("norm", {}).get(norm, [])

        changed = False
        if target_cat != category:
            new_corr = dict(corrections)
            if not only_this_tx:
                new_corr.pop(tid, None)
            new_corr[target_key] = target_cat
            storage.save_corrections(new_corr)
            if target_key in subcat_map and subcat_map[target_key]:
                storage.save_subcats({**subcat_map, target_key: ""})
            changed = True
        elif new_sub:
            created = {k: list(v) for k, v in subcat_list.items()}
            if new_sub not in created.get(category, []):
                created.setdefault(category, []).append(new_sub)
                storage.save_subcat_list(created)
            new_smap = dict(subcat_map)
            if not only_this_tx:
                new_smap.pop(tid, None)
            new_smap[target_key] = new_sub
            storage.save_subcats(new_smap)
            changed = True
        elif chosen_sub != subcategory:
            new_smap = dict(subcat_map)
            if not only_this_tx:
                new_smap.pop(tid, None)
            new_smap[target_key] = chosen_sub
            storage.save_subcats(new_smap)
            changed = True

        if is_income and chosen_refund is not None and chosen_refund != current_refund:
            new_refs = dict(refunds)
            if not only_this_tx:
                new_refs.pop(tid, None)
            if chosen_refund:
                new_refs[target_key] = chosen_refund
            else:
                new_refs.pop(target_key, None)
            storage.save_refunds(new_refs)
            changed = True
        elif not is_income and chosen_flag is not None and chosen_flag != current_flag:
            new_rflags = dict(rec_flags)
            if not only_this_tx:
                new_rflags.pop(tid, None)
            new_rflags = recurrence.apply_flag_choice(new_rflags, target_key, chosen_flag)
            storage.save_recurrence_flags(new_rflags)
            changed = True

        if final_tags != tx_tags or (apply_norm and final_tags != norm_tags):
            _save_tx_tags(ctx, tags_data, tid, norm, final_tags, apply_norm)
            changed = True

        if changed:
            st.session_state["_dlg_edit_ver"] = ver + 1
            st.session_state["_tx_last_seen"] = {}
            st.session_state["_tx_table_reset"] = st.session_state.get("_tx_table_reset", 0) + 1
            st.rerun()


def _render_similar_operations(
    ctx, tx_date: pd.Timestamp, amount: float, label: str, ref: str, norm: str,
    category: str, subcategory: str, tags_data: dict, is_income: bool = False,
) -> None:
    """Affiche les statistiques et l'historique complet des opérations partageant le même libellé normalisé."""
    pool = ctx.inc_all if is_income else ctx.exp_all
    if pool is None or pool.empty:
        return
    similar = pool[pool["norm"] == norm].sort_values("date", ascending=False).reset_index(drop=True)
    if similar.empty:
        return
    with st.container(border=True):
        st.markdown(f"#### 📊 Historique des opérations similaires ({len(similar)})")
        st.caption(f"Opérations ayant le même libellé normalisé « {norm} » sur l'ensemble des périodes.")
        c1, c2, c3, c4 = st.columns(4)
        ref_amt = recurrence.reference_amount(similar["amount"])
        mean_amt = float(similar["amount"].mean())
        delta_amt = (
            f"Min : {config.fmt_amount(float(similar['amount'].min()), ctx.private)} · "
            f"Max : {config.fmt_amount(float(similar['amount'].max()), ctx.private)}"
        )
        if abs(ref_amt - mean_amt) >= 0.01:
            delta_amt += f" · Moy. arithm. : {config.fmt_amount(mean_amt, ctx.private)}"
        kpi(c1, "Occurrences", str(len(similar)))
        kpi(c2, "Total cumulé", config.fmt_amount(float(similar["amount"].sum()), ctx.private))
        kpi(c3, "Montant de référence", config.fmt_amount(ref_amt, ctx.private), delta_amt)
        kpi(
            c4, "Dernière opération", f"{similar['date'].max():%d/%m/%Y}",
            f"Depuis le {similar['date'].min():%d/%m/%Y}",
        )

        is_current = (
            (similar["date"] == tx_date)
            & (similar["amount"] == amount)
            & (similar["label"] == label)
        )
        if "ref" in similar and ref:
            is_current = is_current & (similar["ref"].fillna("") == ref)
        markers = [""] * len(similar)
        if is_current.any():
            markers[int(is_current.idxmax())] = "👉 Actuelle"

        src_names = similar["file"].map(lambda fid: ctx.sources.get(fid, {}).get("name", fid)) if "file" in similar else ""
        sim_tags = [
            " · ".join(f"🏷️ {t}" for t in categorize.resolve_tx_tags(
                tags_data,
                _clean_str(r.get("tx_id")) or categorize.tx_key(r["date"], r["label"], r["amount"], r.get("ref", "")),
                norm,
            )) or "—"
            for _, r in similar.iterrows()
        ]
        sim_cats = similar["category"].map(colors.category_label) if "category" in similar else colors.category_label(category)
        sim_subs = (
            similar["subcategory"].where(similar["subcategory"] != "", config.NO_SUBCATEGORY)
            if "subcategory" in similar else (subcategory or config.NO_SUBCATEGORY)
        )
        hist_df = pd.DataFrame({
            " ": markers,
            "Date": similar["date"].dt.date,
            "Libellé": similar["label"],
            "Montant": config.HIDDEN_AMOUNT + " €" if ctx.private else similar["amount"],
            "Catégorie": sim_cats,
            "Sous-catégorie": sim_subs,
            "Tags": sim_tags,
            "Référence": similar["ref"].replace("", "—") if "ref" in similar else "—",
            "Fichier": src_names,
        })
        cfg = {"Date": st.column_config.DateColumn(format="DD/MM/YYYY")}
        if not ctx.private:
            cfg["Montant"] = st.column_config.NumberColumn(format="%.2f €")
        sim_ver = st.session_state.get("_dlg_sim_ver", 0)
        event = st.dataframe(
            hist_df, hide_index=True, column_config=cfg, width="stretch",
            key=f"dlg_sim_{norm}_{sim_ver}", on_select="rerun", selection_mode=("single-row", "single-cell"),
        )
        if len(similar) > 1:
            st.caption("💡 Cliquez sur une autre occurrence ci-dessus pour consulter sa fiche.")
        cell = _selected_cell(event)
        row_idx = _selected_row(event)
        if cell is not None and cell[1] == "Catégorie" and not is_income:
            _close_transaction_dialog()
            navigate_to_category(category)
        elif row_idx is not None and 0 <= row_idx < len(similar):
            st.session_state["_selected_tx"] = similar.iloc[row_idx].to_dict()
            st.session_state["_dlg_sim_ver"] = sim_ver + 1
            st.rerun()


@st.dialog("🔍 Détail de la transaction", width="large", on_dismiss=_close_transaction_dialog)
def _transaction_dialog(ctx) -> None:
    tx = st.session_state.get("_selected_tx")
    if not tx:
        return

    tx_date = pd.Timestamp(tx["date"])
    label = _clean_str(tx.get("label"))
    norm = _clean_str(tx.get("norm")) or cleaning.normalize_label(label)
    amount = float(tx.get("amount", 0.0))
    ref = _clean_str(tx.get("ref"))
    tid = _clean_str(tx.get("tx_id")) or categorize.tx_key(tx_date, label, amount, ref)
    is_income = _clean_str(tx.get("flow")) == "inc"

    pool = ctx.inc_all if is_income else ctx.exp_all
    if pool is not None and not pool.empty and "tx_id" in pool:
        match = pool[pool["tx_id"] == tid]
        if not match.empty:
            tx = match.iloc[0].to_dict()
            st.session_state["_selected_tx"] = tx
    bank_cat = _clean_str(tx.get("bank_category"))
    month = _clean_str(tx.get("month")) or tx_date.strftime("%Y-%m")
    day = int(tx.get("day") or tx_date.day)

    rules = storage.load_rules()
    income_rules = storage.load_income_rules()
    corrections = storage.load_corrections()
    subcat_map = storage.load_subcats()
    subcat_list = storage.load_subcat_list()
    rec_flags = storage.load_recurrence_flags()
    bank_map = storage.load_bank_map()
    tags_data = storage.load_tags()
    refunds = storage.load_refunds()

    if is_income:
        category, cat_reason = _resolve_tx_category(
            tid, norm, amount, bank_cat, income_rules, corrections, {}, default_cat=config.OTHER_INCOME_CATEGORY
        )
        subcategory, sub_reason = _resolve_tx_subcategory(tid, norm, bank_cat, subcat_map)
        tx_tags = categorize.resolve_tx_tags(tags_data, tid, norm)
        refund_cat = refunds.get(tid) or refunds.get(norm, "")
        tx_type = f"Remboursement ({refund_cat})" if refund_cat else "Revenu"
        tx_nature = "Déduit des dépenses" if refund_cat else "Entrée / Revenu"
        recurrent = False
    else:
        category, cat_reason = _resolve_tx_category(tid, norm, amount, bank_cat, rules, corrections, bank_map)
        subcategory, sub_reason = _resolve_tx_subcategory(tid, norm, bank_cat, subcat_map)
        tx_tags = categorize.resolve_tx_tags(tags_data, tid, norm)
        if tid in rec_flags:
            recurrent = bool(rec_flags[tid])
        elif norm in rec_flags:
            recurrent = bool(rec_flags[norm])
        else:
            recurrent = bool(tx.get("recurrent", False))
        tx_type = config.RECURRING_LABEL if recurrent else config.ONESHOT_LABEL
        fixed = recurrent or (category == config.HOUSING_CATEGORY)
        tx_nature = (
            "Épargne / Flux interne"
            if category == config.SAVINGS_CATEGORY
            else (config.FIXED_LABEL if fixed else config.VARIABLE_LABEL)
        )

    st.markdown(f"### {label}")
    ref_txt = f"Référence bancaire : `{ref}`" if ref else "Référence bancaire : —"
    tags_txt = " ".join(f"`🏷️ {t}`" for t in tx_tags) if tx_tags else "Aucun tag"
    st.caption(f"{ref_txt} &nbsp;·&nbsp; Classement : *{cat_reason}* &nbsp;·&nbsp; Tags : {tags_txt}")
    c1, c2, c3, c4 = st.columns(4)
    kpi(c1, "Date", f"{tx_date:%d/%m/%Y}", f"Mois : {month} (jour {day})")
    kpi(c2, "Montant", config.fmt_amount(amount, ctx.private, signed=is_income))
    kpi(c3, "Catégorie", colors.category_label(category), subcategory or config.NO_SUBCATEGORY, help=f"{cat_reason} · Sous-cat. : {sub_reason}")
    kpi(c4, "Type", tx_type, f"Nature : {tx_nature}")

    if not is_income:
        _render_subscription_info(ctx, tx, norm, recurrent)
    _render_edit_controls(
        ctx, tid, norm, tx_date, is_income, category, subcategory, tx_tags,
        rules, income_rules, corrections, subcat_map, subcat_list, rec_flags, tags_data, refunds,
    )
    _render_similar_operations(ctx, tx_date, amount, label, ref, norm, category, subcategory, tags_data, is_income)

    if st.button("Fermer", type="primary", width="stretch", key="dlg_close_btn"):
        _close_transaction_dialog()
        st.rerun()


def show_transaction_dialog(ctx) -> None:
    """Ouvre la modale de détail si une transaction a été sélectionnée dans un tableau."""
    if st.session_state.get("_selected_tx"):
        _transaction_dialog(ctx)
