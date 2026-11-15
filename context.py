"""Contexte partagé entre app.py et les onglets (simple conteneur, sans Streamlit)."""
from __future__ import annotations

from dataclasses import dataclass, field

import pandas as pd


@dataclass
class Context:
    """Données et paramètres transmis à la fonction render() de chaque onglet."""

    exp_all: pd.DataFrame            # dépenses, toutes périodes
    inc_all: pd.DataFrame            # revenus, toutes périodes
    exp: pd.DataFrame                # dépenses filtrées par mois
    inc: pd.DataFrame                # revenus filtrés par mois
    months: list[str]                # mois sélectionnés
    all_months: list[str]            # tous les mois disponibles
    coverage: pd.DataFrame           # couverture mensuelle (mois partiels)
    subs: pd.DataFrame               # table des récurrents (toutes périodes)
    private: bool = False            # mode confidentiel
    budgets: dict = field(default_factory=dict)
    rules: dict = field(default_factory=dict)
    corrections: dict = field(default_factory=dict)
    bank_map: dict = field(default_factory=dict)
    subcat_map: dict = field(default_factory=dict)   # sous-catégories modifiées à la main
    subcat_list: dict = field(default_factory=dict)  # sous-catégories créées (catégorie -> liste)
    rec_flags: dict = field(default_factory=dict)    # marquages manuels récurrent / ponctuel (libellé -> bool)
    tags: dict = field(default_factory=dict)         # tags par transaction (tx), par libellé (norm) et liste (known)
    income_rules: dict = field(default_factory=dict) # règles de catégorisation des revenus
    refunds: dict = field(default_factory=dict)      # remboursements rattachés à une catégorie de dépense
    sources: dict = field(default_factory=dict)      # index des fichiers en mémoire
    tol_pct: float = 0.0
    outlier_std: float = 2.0
    files_info: list = field(default_factory=list)
    has_data: bool = True
