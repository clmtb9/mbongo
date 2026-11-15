"""Configuration : catégories, mots-clés, seuils, chemins et formatage des montants.

Ce module ne dépend d'aucun autre module du projet (ni de Streamlit).
"""
from __future__ import annotations

import os
from pathlib import Path

# --------------------------------------------------------------------------
# Chemins (définis une seule fois, à côté de app.py)
# --------------------------------------------------------------------------
BASE_DIR = Path(__file__).parent
# Dossier des données (règles, budgets, fichiers importés…). Variable MBONGO_DATA_DIR pour le déplacer.
DATA_DIR = Path(os.environ["MBONGO_DATA_DIR"]) if os.environ.get("MBONGO_DATA_DIR") else BASE_DIR / "data"
RULES_FILE = DATA_DIR / "regles.json"
BUDGETS_FILE = DATA_DIR / "budgets.json"
CORRECTIONS_FILE = DATA_DIR / "corrections.json"
IMPORTS_FILE = DATA_DIR / "imports.json"
BANK_MAP_FILE = DATA_DIR / "categories_banque.json"
SUBCATS_FILE = DATA_DIR / "sous_categories.json"
SUBCAT_LIST_FILE = DATA_DIR / "sous_categories_creees.json"
RECURRENCE_FILE = DATA_DIR / "recurrences_manuelles.json"
ORIGINS_FILE = DATA_DIR / "origines_categories.json"
COLORS_FILE = DATA_DIR / "couleurs_categories.json"
TAGS_FILE = DATA_DIR / "tags.json"
INCOME_RULES_FILE = DATA_DIR / "regles_revenus.json"
REFUNDS_FILE = DATA_DIR / "remboursements.json"
SOURCES_FILE = DATA_DIR / "fichiers.json"      # liste des fichiers importés (mémoire)
SOURCES_DIR = DATA_DIR / "fichiers"            # une copie nettoyée par fichier importé

# --------------------------------------------------------------------------
# Catégories et mots-clés (facile à modifier). L'ordre fait office de priorité :
# la première catégorie dont un mot-clé correspond l'emporte.
# --------------------------------------------------------------------------
# Catégories « spéciales » : leur rôle (catégorie par défaut, charges fixes, frais bancaires, épargne) suit la
# catégorie même si l'utilisateur la renomme. Ces variables sont mises à jour par apply_origins().
ROLE_DEFAULTS = {
    "other": "Autre",
    "housing": "Logement/Énergie",
    "bank_fees": "Frais bancaires",
    "savings": "Épargne/Virements internes",
}
OTHER_CATEGORY = ROLE_DEFAULTS["other"]
HOUSING_CATEGORY = ROLE_DEFAULTS["housing"]
BANK_FEES_CATEGORY = ROLE_DEFAULTS["bank_fees"]
SAVINGS_CATEGORY = ROLE_DEFAULTS["savings"]
OTHER_INCOME_CATEGORY = "Autres revenus"
ORIGINS: dict[str, str] = {}  # nom actuel -> nom d'origine (couleur, pastille, rôle) des catégories renommées


def apply_origins(origins: dict[str, str]) -> None:
    """Applique l'historique des renommages : met à jour les noms des catégories spéciales."""
    global ORIGINS, OTHER_CATEGORY, HOUSING_CATEGORY, BANK_FEES_CATEGORY, SAVINGS_CATEGORY
    ORIGINS = dict(origins)
    current = {origin: name for name, origin in ORIGINS.items()}
    OTHER_CATEGORY = current.get(ROLE_DEFAULTS["other"], ROLE_DEFAULTS["other"])
    HOUSING_CATEGORY = current.get(ROLE_DEFAULTS["housing"], ROLE_DEFAULTS["housing"])
    BANK_FEES_CATEGORY = current.get(ROLE_DEFAULTS["bank_fees"], ROLE_DEFAULTS["bank_fees"])
    SAVINGS_CATEGORY = current.get(ROLE_DEFAULTS["savings"], ROLE_DEFAULTS["savings"])


def origin_of(name: str) -> str:
    """Nom d'origine d'une catégorie (inchangé si elle n'a jamais été renommée)."""
    return ORIGINS.get(name, name)


def current_name(original: str) -> str:
    """Nom actuel de la catégorie d'origine `original` (celui d'origine si elle n'a pas été renommée)."""
    return next((n for n, o in ORIGINS.items() if o == original), original)


def is_role_category(name: str) -> bool:
    """Vrai pour les catégories dont les calculs dépendent (non supprimables)."""
    return name in (HOUSING_CATEGORY, BANK_FEES_CATEGORY, SAVINGS_CATEGORY)


DEFAULT_RULES: dict[str, list[str]] = {
    "Épargne/Virements internes": [
        "vir vers livret", "virement vers livret", "livret a", "livret jeune",
        "ldd", "ldds", "pel", "cel", "assurance vie", "pea", "epargne", "virement interne",
    ],
    "Frais bancaires": [
        "cotisation carte", "cotisation cb", "cotis carte", "commission", "agios",
        "frais de tenue", "tenue de compte", "frais de rejet", "rejet de prelevement",
        "frais bancaire", "frais cb", "frais de dossier", "intervention", "commission d'intervention",
    ],
    "Logement/Énergie": [
        "edf", "engie", "total direct energie", "totalenergies", "veolia", "suez", "eau de",
        "loyer", "syndic", "foncia", "nexity", "taxe fonciere", "taxe d'habitation",
        "assurance habitation", "macif habitation", "ikea", "leroy merlin", "castorama",
        "brico", "gaz de", "enedis", "grdf",
    ],
    "Alimentation": [
        "carrefour", "leclerc", "e.leclerc", "auchan", "lidl", "aldi", "intermarche",
        "monoprix", "franprix", "casino", "super u", "hyper u", "u express", "picard",
        "biocoop", "naturalia", "grand frais", "boulangerie", "boucherie", "primeur",
        "cora", "netto", "marche", "drive",
    ],
    "Restaurants/Sorties": [
        "restaurant", "mcdo", "mcdonald", "burger king", "kfc", "quick", "subway", "brasserie",
        "pizz", "sushi", "cafe", "deliveroo", "uber eats", "just eat", "cinema",
        "pathe", "ugc", "gaumont", "theatre", "concert", "fnac spectacles", "ticketmaster",
        "starbucks", "bistro", "kebab",
    ],
    "Transports": [
        "sncf", "ouigo", "ratp", "navigo", "uber", "bolt", "blablacar", "total access",
        "totalenergies station", "esso", "shell", "peage", "vinci autoroutes",
        "sanef", "aprr", "parking", "indigo", "air france", "easyjet", "ryanair",
        "transavia", "stationnement", "velib", "trottinette", "garage",
    ],
    "Abonnements/High-Tech": [
        "netflix", "spotify", "deezer", "disney", "canal+", "canal plus", "amazon prime",
        "prime video", "apple.com", "itunes", "google", "youtube", "microsoft", "adobe",
        "dropbox", "icloud", "free mobile", "freebox", "orange", "sfr", "bouygues",
        "red by sfr", "sosh", "b&you", "fnac", "darty", "boulanger", "steam", "playstation",
        "xbox", "nintendo", "openai", "chatgpt", "ovh", "github",
    ],
    "Santé": [
        "pharmacie", "pharmacien", "docteur", "medecin", "dentiste", "kine", "opticien",
        "optical", "krys", "afflelou", "hopital", "clinique", "laboratoire", "mutuelle",
        "harmonie mutuelle", "doctolib", "cpam", "ameli", "radiologie",
    ],
    "Administratif/Impôts": [
        "amende", "dgfip", "impots", "tresor public", "ants", "urssaf", "greffe", "timbre fiscal",
    ],
}

DEFAULT_INCOME_RULES: dict[str, list[str]] = {
    "Salaires/Activité": [
        "salaire", "paie", "traitement", "remuneration", "indemnite", "prime", "acompte",
    ],
    "Aides/Allocations": [
        "caf", "alloc", "pole emploi", "france travail", "apl", "bourse", "crous", "rsa", "prime d'activite",
    ],
    "Remboursements": [
        "remboursement", "remb", "avoir", "retour", "cpam", "ameli", "mutuelle", "harmonie", "alan",
    ],
    "Virements reçus/Épargne": [
        "vir de", "virement de", "vir recu", "livret", "ldd", "pel", "interets", "paylib", "lydia", "wero",
    ],
}

CATEGORY_COLORS = {
    "Alimentation": "#59A14F",
    "Logement/Énergie": "#4E79A7",
    "Transports": "#F28E2B",
    "Abonnements/High-Tech": "#B07AA1",
    "Restaurants/Sorties": "#E15759",
    "Santé": "#EDC948",
    "Administratif/Impôts": "#5C5C66",
    "Frais bancaires": "#9C755F",
    "Épargne/Virements internes": "#76B7B2",
    "Salaires/Activité": "#59A14F",
    "Aides/Allocations": "#4E79A7",
    "Remboursements": "#EDC948",
    "Virements reçus/Épargne": "#76B7B2",
    "Autres revenus": "#BAB0AC",
    "Autre": "#BAB0AC",
}

# Pastille de couleur des tableaux : l'emoji correspond à la couleur des graphiques
CATEGORY_EMOJIS = {
    "Alimentation": "🟢",
    "Logement/Énergie": "🔵",
    "Transports": "🟠",
    "Abonnements/High-Tech": "🟣",
    "Restaurants/Sorties": "🔴",
    "Santé": "🟡",
    "Administratif/Impôts": "⚫",
    "Frais bancaires": "🟤",
    "Épargne/Virements internes": "🔵",
    "Salaires/Activité": "🟢",
    "Aides/Allocations": "🔵",
    "Remboursements": "🟡",
    "Virements reçus/Épargne": "🟣",
    "Autres revenus": "⚪",
    "Autre": "⚪",
}

# Couleurs proposées pour personnaliser une catégorie : pastille des tableaux -> couleur des graphiques
COLOR_PALETTE = {
    "🔴": "#E15759", "🟠": "#F28E2B", "🟡": "#EDC948", "🟢": "#59A14F", "🔵": "#4E79A7",
    "🟣": "#B07AA1", "🟤": "#9C755F", "⚫": "#5C5C66", "⚪": "#BAB0AC",
}

# Couleurs d'état (hausse / baisse, jauges de budget)
COLOR_GOOD, COLOR_WARN, COLOR_BAD = "#59A14F", "#F28E2B", "#E15759"

# --------------------------------------------------------------------------
# Seuils par défaut
# --------------------------------------------------------------------------
DEFAULT_AMOUNT_TOLERANCE_PCT = 0.0     # tolérance de montant pour les récurrents
DEFAULT_OUTLIER_STD = 2.0              # écarts-types pour les dépenses inhabituelles
OUTLIER_MIN_OPERATIONS = 5             # opérations minimum par catégorie
BUDGET_WARN_PCT = 80.0                 # alerte orange
BUDGET_ALERT_PCT = 100.0               # alerte rouge
MIN_RECURRENCE_MONTHS = 2              # mois civils distincts minimum
UPCOMING_DAYS = 30                     # horizon des prochains prélèvements

# --------------------------------------------------------------------------
# Libellés des types / natures
# --------------------------------------------------------------------------
RECURRING_LABEL = "Abonnement / Récurrent"
ONESHOT_LABEL = "Ponctuel / Unique"
AUTO_LABEL = "↺ Automatique"   # retire le marquage manuel d'un libellé
FIXED_LABEL = "Fixe"
VARIABLE_LABEL = "Variable"

# --------------------------------------------------------------------------
# Lecture CSV
# --------------------------------------------------------------------------
ENCODINGS = ["utf-8", "utf-8-sig", "latin-1", "cp1252"]
SEPARATORS = {"Point-virgule (;)": ";", "Virgule (,)": ",", "Tabulation": "\t"}
COLUMN_HINTS = {
    "date": ["date operation", "date de comptabilisation", "date", "jour"],
    "label": ["libelle simplifie", "libelle operation", "libelle", "label", "description", "intitule", "detail", "motif", "nom"],
    "amount": ["montant", "amount", "somme", "total"],
    "debit": ["debit", "retrait", "sortie", "depense"],
    "credit": ["credit", "depot", "entree", "recette"],
    "bank": ["sous categorie", "categorie", "category"],
    "ref": ["reference", "identifiant"],
}

NO_SUBCATEGORY = "Sans sous-catégorie"

# Correspondance (indicative) entre les catégories fournies par la banque et les nôtres.
# Utilisée seulement si aucun mot-clé ni correction ne s'applique ; modifiable dans Réglages.
BANK_CATEGORY_HINTS: dict[str, list[str]] = {
    "Épargne/Virements internes": ["epargne", "livret", "placement", "virement interne"],
    "Alimentation": ["alimentation", "supermarche", "courses", "epicerie"],
    "Restaurants/Sorties": ["restaurant", "restauration", "loisir", "sortie", "culture", "cafe"],
    "Abonnements/High-Tech": ["high tech", "abonnement", "telecom", "internet", "telephon", "multimedia", "electromenager"],
    "Transports": ["transport", "auto", "carburant", "peage", "parking", "voiture", "train", "avion"],
    "Santé": ["sante", "pharmacie", "medecin", "mutuelle"],
    "Logement/Énergie": ["logement", "energie", "habitat", "loyer", "electricite", "gaz", "immobilier", "eau"],
    "Frais bancaires": ["frais bancaire", "banque", "commission", "agios"],
    "Administratif/Impôts": ["juridique", "administratif", "impot", "taxe"],
}

HIDDEN_AMOUNT = "••••"


def fmt_amount(value: float | None, private: bool = False, signed: bool = False) -> str:
    """Formate un montant en euros ; le masque si le mode confidentiel est actif.

    Utilitaire unique utilisé à l'écran, dans les graphiques et dans le PDF.
    """
    if value is None or value != value:  # None ou NaN
        return "—"
    if private:
        return HIDDEN_AMOUNT + " €"
    text = f"{abs(value):,.2f}".replace(",", " ").replace(".", ",")
    sign = "-" if value < 0 else ("+" if signed else "")
    return f"{sign}{text} €"


def fmt_pct(value: float | None, private: bool = False, signed: bool = False) -> str:
    """Formate un pourcentage (jamais masqué : ce n'est pas un montant)."""
    if value is None or value != value:
        return "—"
    text = f"{value:+.1f}" if signed else f"{value:.1f}"
    return text.replace(".", ",") + " %"
