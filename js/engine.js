/**
 * Moteur métier Mbongo : normalisation, catégorisation, détection d'abonnements et KPIs.
 */
import { foldText } from "./csv.js";

export const DEFAULT_EXPENSE_RULES = {
  "Épargne/Virements internes": [
    "vir vers livret", "virement vers livret", "livret a", "livret jeune",
    "ldd", "ldds", "pel", "cel", "assurance vie", "pea", "epargne", "virement interne",
  ],
  "Frais bancaires": [
    "cotisation carte", "cotisation cb", "cotis carte", "commission", "agios",
    "frais de tenue", "tenue de compte", "frais de rejet", "rejet de prelevement",
    "frais bancaire", "frais cb", "frais de dossier", "intervention",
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
    "esso", "shell", "peage", "vinci autoroutes", "sanef", "aprr", "parking", "indigo",
    "air france", "easyjet", "ryanair", "transavia", "stationnement", "velib", "garage",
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
};

export const DEFAULT_INCOME_RULES = {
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
};

export const FIXED_CATEGORIES = new Set(["Logement/Énergie", "Frais bancaires", "Abonnements/High-Tech"]);
export const SAVINGS_CATEGORY = "Épargne/Virements internes";

export function normalizeLabel(label) {
  return foldText(label)
    .replace(/^(carte|cb|paiement cb|prlv|prelevement|sepa|vir|virement)\s+/g, "")
    .replace(/\b(sepa|ref|mandat|id|ech)\b\s*[:#-]?\s*[a-z0-9-]+/g, "")
    .replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b/g, "")
    .replace(/\b\d{3,}\b/g, "")
    .replace(/\s+/g, " ")
    .trim() || foldText(label);
}

function makeTxId(row, idx) {
  if (row.ref) return `ref:${row.ref}|${row.date}|${row.amount.toFixed(2)}`;
  return `tx:${row.date}|${row.amount.toFixed(2)}|${normalizeLabel(row.label)}|${idx}`;
}

function categorizeRow(norm, amount, bankCat, tid, prefs) {
  const corrections = prefs.corrections || {};
  if (corrections[tid]) return corrections[tid];
  if (corrections[norm]) return corrections[norm];

  const rules = amount < 0
    ? { ...DEFAULT_EXPENSE_RULES, ...(prefs.rules || {}) }
    : { ...DEFAULT_INCOME_RULES, ...(prefs.incomeRules || {}) };

  for (const [cat, keywords] of Object.entries(rules)) {
    if (keywords.some((kw) => kw && norm.includes(foldText(kw)))) {
      return cat;
    }
  }
  if (bankCat) {
    const bc = foldText(bankCat);
    const match = Object.keys(rules).find((c) => foldText(c).includes(bc) || bc.includes(foldText(c)));
    if (match) return match;
  }
  return amount < 0 ? "Autre" : "Autres revenus";
}

export function buildDataset(sources, prefs) {
  const seen = new Set();
  const txs = [];
  const dupCount = {};

  for (const src of sources) {
    for (const r of src.rows) {
      const norm = normalizeLabel(r.label);
      const baseKey = r.ref
        ? `ref:${r.ref}|${r.date}|${r.amount.toFixed(2)}`
        : `tx:${r.date}|${r.amount.toFixed(2)}|${norm}`;

      if (r.ref) {
        if (seen.has(baseKey)) continue;
        seen.add(baseKey);
      } else {
        dupCount[baseKey] = (dupCount[baseKey] || 0) + 1;
      }

      const tid = makeTxId(r, dupCount[baseKey] || 1);
      if (!r.ref && seen.has(tid)) continue;
      seen.add(tid);

      const category = categorizeRow(norm, r.amount, r.bankCat, tid, prefs);
      const month = r.date.slice(0, 7);
      txs.push({
        id: tid,
        date: r.date,
        month,
        label: r.label,
        norm,
        amount: r.amount,
        flow: r.amount < 0 ? "exp" : "inc",
        category,
        bankCat: r.bankCat || "",
        ref: r.ref || "",
        isPrlv: /\b(prlv|prelevement|sepa|abonnement|abo|echeance)\b/i.test(foldText(r.label)),
        sourceName: src.name,
        recurring: false,
      });
    }
  }

  txs.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  // Détection des abonnements / récurrences sur les dépenses
  const recFlags = prefs.recFlags || {};
  const byNorm = new Map();
  for (const t of txs) {
    if (t.flow !== "exp" || t.category === SAVINGS_CATEGORY) continue;
    if (!byNorm.has(t.norm)) byNorm.set(t.norm, []);
    byNorm.get(t.norm).push(t);
  }

  const subscriptions = [];
  const recurringNorms = new Set();

  for (const [norm, list] of byNorm.entries()) {
    const manual = recFlags[norm];
    if (manual === false) continue;

    const sortedAsc = [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const months = new Set(sortedAsc.map((t) => t.month));
    const amounts = sortedAsc.map((t) => Math.abs(t.amount));
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const maxDev = Math.max(...amounts.map((a) => Math.abs(a - avg) / Math.max(1, avg)));
    const maxAbsDiff = Math.max(...amounts.map((a) => Math.abs(a - avg)));

    const isPrlv = sortedAsc.some((t) => t.isPrlv);
    const last = sortedAsc[sortedAsc.length - 1];
    const isFixedCat = FIXED_CATEGORIES.has(last.category);

    // Intervalles en jours entre opérations consécutives
    const gaps = [];
    for (let i = 1; i < sortedAsc.length; i++) {
      const d1 = new Date(sortedAsc[i - 1].date + "T00:00:00");
      const d2 = new Date(sortedAsc[i].date + "T00:00:00");
      const days = Math.round((d2 - d1) / 86400000);
      if (days > 0) gaps.push(days);
    }
    gaps.sort((a, b) => a - b);
    const medianGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 30;

    let cadence = "Mensuel";
    let periodMonths = 1;
    let validCadence = false;
    if (medianGap >= 24 && medianGap <= 37) {
      cadence = "Mensuel";
      periodMonths = 1;
      validCadence = true;
    } else if (medianGap >= 52 && medianGap <= 68) {
      cadence = "Bimestriel";
      periodMonths = 2;
      validCadence = true;
    } else if (medianGap >= 80 && medianGap <= 100) {
      cadence = "Trimestriel";
      periodMonths = 3;
      validCadence = true;
    } else if (medianGap >= 350 && medianGap <= 380) {
      cadence = "Annuel";
      periodMonths = 12;
      validCadence = true;
    }

    // Rejeter les dépenses fréquentes (courses, resto) qui reviennent plusieurs fois par mois
    const opsPerMonth = sortedAsc.length / Math.max(1, months.size);
    const tooFrequent = opsPerMonth > 1.4 && !isPrlv;

    const allMonthsCount = new Set(txs.map((t) => t.month)).size;
    let isAuto = false;
    if (allMonthsCount === 1 && isPrlv && sortedAsc.length <= 2) {
      isAuto = true;
    } else if (months.size >= 2 && validCadence && !tooFrequent) {
      if (isPrlv || isFixedCat) {
        isAuto = maxDev <= 0.25;
      } else {
        // Paiement CB hors catégorie fixe : exiger un montant quasi identique (<= 5% ou <= 1 €)
        isAuto = maxDev <= 0.05 || maxAbsDiff <= 1;
      }
    }

    if (manual === true || isAuto) {
      recurringNorms.add(norm);
      const nextDate = estimateNextDate(last.date, periodMonths);
      subscriptions.push({
        norm,
        label: last.label,
        category: last.category,
        amount: Math.abs(last.amount),
        monthlyCost: Math.abs(last.amount) / periodMonths,
        cadence,
        periodMonths,
        lastDate: last.date,
        nextDate,
        count: sortedAsc.length,
        monthsCount: months.size,
      });
    }
  }

  for (const t of txs) {
    if (t.flow === "exp" && recurringNorms.has(t.norm)) {
      t.recurring = true;
    }
  }

  subscriptions.sort((a, b) => (a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0));

  const allMonths = Array.from(new Set(txs.map((t) => t.month))).sort();
  return { txs, subscriptions, allMonths };
}

function estimateNextDate(isoDate, periodMonths = 1) {
  const dt = new Date(isoDate + "T00:00:00");
  dt.setMonth(dt.getMonth() + periodMonths);
  return dt.toISOString().slice(0, 10);
}

export function computeSummary(txs, selectedMonth) {
  const scoped = selectedMonth === "ALL" ? txs : txs.filter((t) => t.month === selectedMonth);
  const exp = scoped.filter((t) => t.flow === "exp" && t.category !== SAVINGS_CATEGORY);
  const inc = scoped.filter((t) => t.flow === "inc");

  const totalExp = exp.reduce((s, t) => s + Math.abs(t.amount), 0);
  const totalInc = inc.reduce((s, t) => s + t.amount, 0);
  const recurringExp = exp.filter((t) => t.recurring).reduce((s, t) => s + Math.abs(t.amount), 0);
  const oneshotExp = totalExp - recurringExp;
  const fixedExp = exp
    .filter((t) => t.recurring || FIXED_CATEGORIES.has(t.category))
    .reduce((s, t) => s + Math.abs(t.amount), 0);

  const balance = totalInc - totalExp;
  const remainingToLive = totalInc - fixedExp;
  const savingsRate = totalInc > 0 ? (balance / totalInc) * 100 : null;

  const byCatMap = new Map();
  for (const t of exp) {
    byCatMap.set(t.category, (byCatMap.get(t.category) || 0) + Math.abs(t.amount));
  }
  const categories = Array.from(byCatMap.entries())
    .map(([name, total]) => ({ name, total, pct: totalExp > 0 ? (total / totalExp) * 100 : 0 }))
    .sort((a, b) => b.total - a.total);

  return {
    scoped,
    exp,
    inc,
    totalExp,
    totalInc,
    recurringExp,
    oneshotExp,
    fixedExp,
    balance,
    remainingToLive,
    savingsRate,
    categories,
  };
}

export function monthlySeries(txs) {
  const map = new Map();
  for (const t of txs) {
    if (!map.has(t.month)) map.set(t.month, { month: t.month, exp: 0, inc: 0 });
    const row = map.get(t.month);
    if (t.flow === "exp" && t.category !== SAVINGS_CATEGORY) {
      row.exp += Math.abs(t.amount);
    } else if (t.flow === "inc") {
      row.inc += t.amount;
    }
  }
  return Array.from(map.values()).sort((a, b) => (a.month < b.month ? -1 : 1)).slice(-6);
}

export function fmtAmount(val, isPrivate = false, signed = false) {
  if (isPrivate) return "••• €";
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (signed) {
    return `${val >= 0 ? "+" : "−"}${formatted} €`;
  }
  return `${val < 0 ? "−" : ""}${formatted} €`;
}

export function fmtMonthLabel(ym) {
  if (ym === "ALL") return "Tout";
  const [y, m] = ym.split("-");
  const names = ["Jan", "Fév", "Mar", "Avr", "Mai", "Jun", "Jul", "Aoû", "Sep", "Oct", "Nov", "Déc"];
  return `${names[Number(m) - 1] || m} ${y.slice(2)}`;
}
