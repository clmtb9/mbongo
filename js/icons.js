/**
 * Banque de symboles SVG LaRuche et résolution d'icônes par catégorie.
 */
import { foldText } from "./csv.js";

const svg = (body) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ARROW_IN_SVG = svg('<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>');
export const ARROW_OUT_SVG = svg('<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>');

export const CATEGORY_ICON_BANK = [
  { id: "arrow", label: "Flèche (défaut)", tone: "", svg: null },
  { id: "home", label: "Logement / Maison", tone: "indigo", svg: svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/>') },
  { id: "zap", label: "Énergie / Électricité", tone: "amber", svg: svg('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>') },
  { id: "cart", label: "Courses / Alimentation", tone: "emerald", svg: svg('<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>') },
  { id: "utensils", label: "Restaurants / Repas", tone: "orange", svg: svg('<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>') },
  { id: "coffee", label: "Café / Bar", tone: "amber", svg: svg('<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" y1="2" x2="6" y2="4"/><line x1="10" y1="2" x2="10" y2="4"/><line x1="14" y1="2" x2="14" y2="4"/>') },
  { id: "car", label: "Voiture / Transports", tone: "sky", svg: svg('<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>') },
  { id: "fuel", label: "Carburant / Essence", tone: "orange", svg: svg('<line x1="3" y1="22" x2="15" y2="22"/><line x1="4" y1="9" x2="14" y2="9"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2a2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"/>') },
  { id: "train", label: "Train / Transports en commun", tone: "blue", svg: svg('<rect x="4" y="3" width="16" height="16" rx="2"/><path d="M4 11h16"/><path d="M12 3v8"/><path d="m8 19-2 3"/><path d="m18 22-2-3"/><path d="M8 15h.01"/><path d="M16 15h.01"/>') },
  { id: "plane", label: "Voyages / Vacances", tone: "sky", svg: svg('<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>') },
  { id: "bike", label: "Vélo / Mobilité", tone: "teal", svg: svg('<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>') },
  { id: "laptop", label: "High-Tech / Abonnements", tone: "violet", svg: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><line x1="2" y1="20" x2="22" y2="20"/>') },
  { id: "smartphone", label: "Téléphonie / Mobile", tone: "indigo", svg: svg('<rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>') },
  { id: "tv", label: "Streaming / TV", tone: "violet", svg: svg('<rect x="2" y="7" width="20" height="15" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/>') },
  { id: "music", label: "Musique / Culture", tone: "pink", svg: svg('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>') },
  { id: "gamepad", label: "Jeux vidéo / Loisirs", tone: "indigo", svg: svg('<line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><line x1="15" y1="13" x2="15.01" y2="13"/><line x1="18" y1="11" x2="18.01" y2="11"/><rect x="2" y="6" width="20" height="12" rx="2"/>') },
  { id: "med", label: "Santé / Pharmacie", tone: "rose", svg: svg('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8"/><path d="M8 12h8"/>') },
  { id: "heart", label: "Bien-être / Famille", tone: "pink", svg: svg('<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>') },
  { id: "dumbbell", label: "Sport / Fitness", tone: "lime", svg: svg('<path d="m6.5 6.5 11 11"/><path d="m21 21-1-1"/><path d="m3 3 1 1"/><path d="m18 22 4-4"/><path d="m2 6 4-4"/><path d="m3 10 7-7"/><path d="m14 21 7-7"/>') },
  { id: "shirt", label: "Shopping / Vêtements", tone: "pink", svg: svg('<path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/>') },
  { id: "bag", label: "Achats / Boutique", tone: "rose", svg: svg('<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>') },
  { id: "gift", label: "Cadeaux / Dons", tone: "pink", svg: svg('<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>') },
  { id: "paw", label: "Animaux", tone: "amber", svg: svg('<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/>') },
  { id: "baby", label: "Enfants / Crèche", tone: "sky", svg: svg('<circle cx="12" cy="12" r="9"/><path d="M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5"/><line x1="9" y1="10" x2="9.01" y2="10"/><line x1="15" y1="10" x2="15.01" y2="10"/><path d="M12 3a3 3 0 0 1 3 3c0 1.1-.9 2-2 2a1.5 1.5 0 0 1-1.5-1.5"/>') },
  { id: "book", label: "Éducation / Livres", tone: "blue", svg: svg('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>') },
  { id: "file-text", label: "Administratif / Impôts", tone: "slate", svg: svg('<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/>') },
  { id: "bank", label: "Frais bancaires / Banque", tone: "amber", svg: svg('<path d="M3 21h18"/><path d="M3 10h18"/><path d="M5 6l7-3 7 3"/><path d="M4 10v11"/><path d="M20 10v11"/><path d="M8 14v3"/><path d="M12 14v3"/><path d="M16 14v3"/>') },
  { id: "card", label: "Carte / Paiement", tone: "slate", svg: svg('<rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/>') },
  { id: "piggy", label: "Épargne / Tirelire", tone: "emerald", svg: svg('<path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z"/><path d="M2 9v1c0 1.1.9 2 2 2h1"/><path d="M16 11h.01"/>') },
  { id: "trending-up", label: "Investissement / Bourse", tone: "teal", svg: svg('<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>') },
  { id: "briefcase", label: "Salaire / Activité", tone: "emerald", svg: svg('<rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>') },
  { id: "shield", label: "Aides / Assurances", tone: "teal", svg: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>') },
  { id: "rotate-ccw", label: "Remboursements / Retours", tone: "sky", svg: svg('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>') },
  { id: "coins", label: "Revenus / Espèces", tone: "amber", svg: svg('<circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/>') },
  { id: "wrench", label: "Bricolage / Entretien", tone: "slate", svg: svg('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>') },
  { id: "sparkles", label: "Beauté / Soins", tone: "violet", svg: svg('<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/>') },
  { id: "tag", label: "Étiquette / Divers", tone: "slate", svg: svg('<path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><path d="M7 7h.01"/>') },
];

const ICON_BANK_BY_ID = new Map(CATEGORY_ICON_BANK.map((item) => [item.id, item]));

export const DEFAULT_CATEGORY_ICONS = {
  "Épargne/Virements internes": "arrow",
  "Virements reçus/Épargne": "arrow",
  Autre: "arrow",
  "Autres revenus": "arrow",
  "Frais bancaires": "bank",
  "Logement/Énergie": "home",
  Alimentation: "cart",
  "Restaurants/Sorties": "utensils",
  Transports: "car",
  "Abonnements/High-Tech": "laptop",
  "Santé": "med",
  "Administratif/Impôts": "file-text",
  "Salaires/Activité": "briefcase",
  "Aides/Allocations": "shield",
  Remboursements: "rotate-ccw",
};

const INFER_RULES = [
  ["cart", ["course", "courses", "supermarche", "alimentation", "food", "epicerie", "boulanger"]],
  ["plane", ["vacance", "voyage", "hotel", "avion", "vol", "billet", "sejour", "airbnb", "camping"]],
  ["dumbbell", ["sport", "gym", "fitness", "piscine", "muscu", "running", "jogging", "foot", "tennis"]],
  ["shirt", ["vetement", "mode", "shopping", "chaussure", "habill", "textile", "garde robe"]],
  ["bag", ["achat", "boutique", "magasin", "commerce", "bazar"]],
  ["paw", ["animal", "animaux", "chien", "chat", "veto", "veterinaire", "croquette"]],
  ["gift", ["cadeau", "cadeaux", "don", "dons", "noel", "anniv", "charite"]],
  ["coffee", ["cafe", "bar", "bistro", "pub", "brasserie", "the"]],
  ["fuel", ["essence", "carburant", "gazole", "diesel", "plein"]],
  ["train", ["train", "sncf", "metro", "bus", "tram", "rer", "ratp", "navigo"]],
  ["bike", ["velo", "trottinette", "mobilite", "velib"]],
  ["baby", ["enfant", "enfants", "bebe", "creche", "nounou", "garderie", "scolarite"]],
  ["book", ["livre", "livres", "education", "formation", "etude", "cours", "ecole", "librairie"]],
  ["gamepad", ["jeu", "jeux", "gaming", "console", "steam", "playstation", "xbox", "nintendo"]],
  ["music", ["musique", "concert", "cinema", "spectacle", "theatre", "culture", "spotify"]],
  ["tv", ["tv", "stream", "streaming", "netflix", "video", "disney", "canal"]],
  ["smartphone", ["tel", "telephonie", "mobile", "forfait", "internet", "box", "fibre"]],
  ["wrench", ["bricolage", "travaux", "jardin", "entretien", "reparation", "garagiste"]],
  ["trending-up", ["bourse", "crypto", "invest", "investissement", "action", "dividende", "etf", "pea"]],
  ["piggy", ["epargne", "livret", "pel", "cel", "tirelire", "economie"]],
  ["shield", ["assurance", "mutuelle", "aide", "aides", "alloc", "allocation", "securite"]],
  ["sparkles", ["beaute", "coiffeur", "soin", "soins", "cosmetique", "esthetic"]],
  ["zap", ["energie", "electricite", "gaz", "eau", "chauffage"]],
  ["home", ["loyer", "maison", "logement", "immo", "immobilier", "appart", "syndic", "meuble"]],
  ["utensils", ["resto", "restaurant", "restaurants", "repas", "sortie", "sorties", "dejeuner", "diner"]],
  ["car", ["voiture", "auto", "garage", "parking", "stationnement", "peage", "transport", "transports", "taxi", "uber"]],
  ["med", ["sante", "pharma", "pharmacie", "medecin", "docteur", "dentiste", "hopital", "optique"]],
  ["file-text", ["impot", "impots", "taxe", "taxes", "amende", "admin", "administratif", "tresor"]],
  ["bank", ["banque", "frais", "agios", "cotisation", "commission"]],
  ["briefcase", ["salaire", "salaires", "paie", "travail", "freelance", "activite", "chiffre", "honoraires"]],
  ["rotate-ccw", ["rembours", "remboursement", "avoir", "retour", "cashback"]],
  ["coins", ["espece", "especes", "cash", "retrait", "revenu", "pourboire", "vente"]],
  ["card", ["carte", "cb", "paiement"]],
];

export function isValidCategoryIconId(iconId) {
  return typeof iconId === "string" && ICON_BANK_BY_ID.has(iconId);
}

export function getCategoryIconMeta(iconId) {
  return ICON_BANK_BY_ID.get(iconId) || ICON_BANK_BY_ID.get("arrow");
}

export function getCategoryIconTone(iconId) {
  const entry = ICON_BANK_BY_ID.get(iconId);
  return entry?.tone || "";
}

export function inferCategoryIconId(catName) {
  const folded = foldText(catName || "").replace(/[^a-z0-9]+/g, " ").trim();
  if (!folded) return "arrow";
  const words = folded.split(/\s+/);
  for (const [iconId, keywords] of INFER_RULES) {
    for (const kw of keywords) {
      if (words.some((w) => w === kw || (kw.length >= 4 && w.startsWith(kw)))) {
        return iconId;
      }
    }
  }
  return "arrow";
}

export function getCategoryIconSvg(iconId, flow = "exp") {
  const entry = ICON_BANK_BY_ID.get(iconId);
  if (entry && entry.svg) return entry.svg;
  return flow === "inc" ? ARROW_IN_SVG : ARROW_OUT_SVG;
}
