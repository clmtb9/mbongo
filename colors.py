"""Couleurs et pastilles des catégories (calcul pur, sans Streamlit).

Chaque catégorie a une couleur pour les graphiques et un emoji de la même couleur pour les
tableaux. Les sous-catégories n'ont pas de couleur propre.
"""
from __future__ import annotations

import zlib

import config

# (emoji, couleur) des catégories ajoutées par l'utilisateur, choisis d'après le nom
_FALLBACK = [
    ("🔴", "#E15759"), ("🟠", "#F28E2B"), ("🟡", "#EDC948"), ("🟢", "#59A14F"),
    ("🔵", "#4E79A7"), ("🟣", "#B07AA1"), ("🟤", "#9C755F"),
]


def _fallback(category: str) -> tuple[str, str]:
    return _FALLBACK[zlib.crc32(config.origin_of(category).encode("utf-8")) % len(_FALLBACK)]


# Pastilles choisies par l'utilisateur (nom d'origine -> emoji), chargées par apply_overrides()
OVERRIDES: dict[str, str] = {}


def apply_overrides(overrides: dict[str, str]) -> None:
    global OVERRIDES
    OVERRIDES = dict(overrides)


def default_emoji(category: str) -> str:
    """Pastille d'origine de la catégorie, sans personnalisation."""
    return config.CATEGORY_EMOJIS.get(config.origin_of(category)) or _fallback(category)[0]


def category_color(category: str) -> str:
    """Couleur d'une catégorie pour les graphiques (inchangée si la catégorie est renommée)."""
    custom = OVERRIDES.get(config.origin_of(category))
    if custom in config.COLOR_PALETTE:
        return config.COLOR_PALETTE[custom]
    return config.CATEGORY_COLORS.get(config.origin_of(category)) or _fallback(category)[1]


def category_emoji(category: str) -> str:
    """Pastille de couleur d'une catégorie pour les tableaux."""
    custom = OVERRIDES.get(config.origin_of(category))
    return custom if custom in config.COLOR_PALETTE else default_emoji(category)


def category_label(category: str) -> str:
    """Nom de catégorie précédé de sa pastille, ex. « 🟢 Alimentation »."""
    return f"{category_emoji(category)} {category}"
