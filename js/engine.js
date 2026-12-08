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
  const noDates = String(label || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/g, " ");
  const tokens = noDates.replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
  const kept = tokens.filter((t) => !/\d/.test(t));
  return kept.join(" ") || "(inconnu)";
}

function makeTxId(row, idx) {
  if (row.ref) return `ref:${row.ref}|${row.date}|${row.amount.toFixed(2)}`;
  return `tx:${row.date}|${row.amount.toFixed(2)}|${normalizeLabel(row.label)}|${idx}`;
}

function categorizeRow(norm, amount, bankCat, tid, prefs) {
  const corrections = prefs.corrections || {};
  if (corrections[tid]) return { category: corrections[tid], catReason: "Correction manuelle (cette opération)" };
  if (corrections[norm]) return { category: corrections[norm], catReason: "Correction manuelle (libellé)" };

  const rules = amount < 0
    ? { ...DEFAULT_EXPENSE_RULES, ...(prefs.rules || {}) }
    : { ...DEFAULT_INCOME_RULES, ...(prefs.incomeRules || {}) };

  for (const [cat, keywords] of Object.entries(rules)) {
    const matched = keywords.find((kw) => kw && norm.includes(foldText(kw)));
    if (matched) {
      return { category: cat, catReason: `Règle « ${matched} »` };
    }
  }
  if (bankCat) {
    const bc = foldText(bankCat);
    const match = Object.keys(rules).find((c) => foldText(c).includes(bc) || bc.includes(foldText(c)));
    if (match) return { category: match, catReason: `Catégorie banque « ${bankCat} »` };
  }
  return {
    category: amount < 0 ? "Autre" : "Autres revenus",
    catReason: "Catégorie par défaut",
  };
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

      const { category, catReason } = categorizeRow(norm, r.amount, r.bankCat, tid, prefs);
      const tags = (prefs.tags && (prefs.tags[tid] || prefs.tags[norm])) || [];
      const refundCat = r.amount > 0 && prefs.refunds ? (prefs.refunds[tid] || prefs.refunds[norm] || "") : "";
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
        catReason,
        tags,
        refundCat,
        bankCat: r.bankCat || "",
        ref: r.ref || "",
        isPrlv: /\b(prlv|prelevement|sepa|abonnement|abo|echeance)\b/i.test(foldText(r.label)),
        sourceName: src.name,
        recurring: false,
      });
    }
  }

  txs.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

const FREQUENCIES = [
  [10, "Hebdomadaire", 52],
  [45, "Mensuelle", 12],
  [75, "Bimestrielle", 6],
  [135, "Trimestrielle", 4],
  [240, "Semestrielle", 2],
  [1e6, "Annuelle", 1],
];

function estimateFrequency(medianGapDays) {
  for (const [limit, label, perYear] of FREQUENCIES) {
    if (medianGapDays <= limit) return { label, perYear };
  }
  return { label: "Annuelle", perYear: 1 };
}

function referenceAmount(amounts) {
  if (!amounts.length) return 0;
  const counts = new Map();
  for (const a of amounts) {
    const k = Math.round(a * 100) / 100;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const sortedCounts = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  if (sortedCounts[0][1] >= 2 && (sortedCounts.length === 1 || sortedCounts[0][1] > sortedCounts[1][1])) {
    return sortedCounts[0][0];
  }
  const s = [...amounts].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round((s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2) * 100) / 100;
}

function addDaysISO(isoDate, days) {
  const dt = new Date(isoDate + "T00:00:00");
  dt.setDate(dt.getDate() + Math.round(days));
  return dt.toISOString().slice(0, 10);
}

  // Détection des abonnements / prélèvements selon la logique exacte de recurrence.py :
  // 1) Clustering par (norm, montant) avec tolérance tolPct (5 % par défaut)
  // 2) Récurrent si >= 2 mois distincts (hors Épargne) et non forcé ponctuel, ou si forcé récurrent
  const recFlags = prefs.recFlags || {};
  const tol = (prefs.tolPct ?? 5) / 100;
  const EPS = 0.005;

  const expTxs = txs.filter((t) => t.flow === "exp");
  const sortedForCluster = [...expTxs].sort((a, b) =>
    a.norm < b.norm ? -1 : a.norm > b.norm ? 1 : Math.abs(a.amount) - Math.abs(b.amount)
  );

  let clusterId = 0;
  let prevNorm = null;
  let prevAmt = 0;
  for (const t of sortedForCluster) {
    const absAmt = Math.abs(t.amount);
    if (prevNorm === null || t.norm !== prevNorm || absAmt - prevAmt > prevAmt * tol + EPS) {
      clusterId++;
    }
    t._cluster = clusterId;
    prevNorm = t.norm;
    prevAmt = absAmt;
  }

  // Regrouper par cluster
  const clusters = new Map();
  for (const t of expTxs) {
    if (!clusters.has(t._cluster)) clusters.set(t._cluster, []);
    clusters.get(t._cluster).push(t);
  }

  // Appliquer les marquages manuels (forced_yes regroupe tout le norm en un seul cluster)
  const forcedYesNorms = new Map();
  let maxCluster = clusterId;
  for (const t of expTxs) {
    const flag = recFlags[t.id] !== undefined ? recFlags[t.id] : recFlags[t.norm];
    t._flag = flag;
    if (flag === true) {
      if (!forcedYesNorms.has(t.norm)) forcedYesNorms.set(t.norm, ++maxCluster);
      t._cluster = forcedYesNorms.get(t.norm);
    }
  }

  // Recalculer la map des clusters après fusion des forced_yes
  clusters.clear();
  for (const t of expTxs) {
    if (!clusters.has(t._cluster)) clusters.set(t._cluster, []);
    clusters.get(t._cluster).push(t);
  }

  // Comptage global par norm pour détecter les marchands fréquents (courses, restos…)
  const normStats = new Map();
  for (const t of expTxs) {
    if (!normStats.has(t.norm)) normStats.set(t.norm, { count: 0, months: new Set() });
    const st = normStats.get(t.norm);
    st.count++;
    st.months.add(t.month);
  }

  const maxDateGlobal = expTxs.length ? expTxs[0].date : new Date().toISOString().slice(0, 10);
  const maxDateMs = new Date(maxDateGlobal + "T00:00:00").getTime();

  const subscriptions = [];

  for (const list of clusters.values()) {
    const months = new Set(list.map((t) => t.month));
    const hasForcedYes = list.some((t) => t._flag === true);
    const hasForcedNo = list.every((t) => t._flag === false);
    const isSavings = list.every((t) => t.category === SAVINGS_CATEGORY);

    const sortedAsc = [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const last = sortedAsc[sortedAsc.length - 1];
    const isPrlv = sortedAsc.some((t) => t.isPrlv);
    const isFixedCat = FIXED_CATEGORIES.has(last.category);
    const ns = normStats.get(last.norm);
    const normOpsPerMonth = ns ? ns.count / Math.max(1, ns.months.size) : 1;
    const amounts = sortedAsc.map((t) => Math.abs(t.amount));
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const maxDev = Math.max(...amounts.map((a) => Math.abs(a - avg) / Math.max(1, avg)));
    const maxAbsDiff = Math.max(...amounts.map((a) => Math.abs(a - avg)));

    // Éviter les faux positifs (courses, restaurants) qui reviennent plusieurs fois par mois
    const likelyNonSub = !isPrlv && !isFixedCat && (normOpsPerMonth > 1.4 || (maxDev > 0.05 && maxAbsDiff > 1));
    const isRecurrent = (months.size >= 2 && !hasForcedNo && !isSavings && !likelyNonSub) || hasForcedYes;
    if (!isRecurrent) continue;

    for (const t of list) t.recurring = true;

    const refAmt = referenceAmount(amounts);

    const gaps = [];
    for (let i = 1; i < sortedAsc.length; i++) {
      const d1 = new Date(sortedAsc[i - 1].date + "T00:00:00");
      const d2 = new Date(sortedAsc[i].date + "T00:00:00");
      const days = Math.round((d2 - d1) / 86400000);
      if (days > 0) gaps.push(days);
    }
    gaps.sort((a, b) => a - b);
    const medianGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 30;
    const { label: cadence, perYear } = estimateFrequency(medianGap);

    const lastMs = new Date(last.date + "T00:00:00").getTime();
    const daysSinceLast = Math.round((maxDateMs - lastMs) / 86400000);
    const active = daysSinceLast <= Math.max(medianGap * 1.5, 45);
    const nextDate = addDaysISO(last.date, Math.max(1, medianGap));

    subscriptions.push({
      norm: last.norm,
      label: last.label,
      category: last.category,
      amount: refAmt,
      annualCost: refAmt * perYear,
      monthlyCost: (refAmt * perYear) / 12,
      cadence,
      medianGap,
      lastDate: last.date,
      nextDate,
      active,
      count: sortedAsc.length,
      monthsCount: months.size,
      manual: hasForcedYes,
    });
  }

  subscriptions.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0;
  });

  const allMonths = Array.from(new Set(txs.map((t) => t.month))).sort();
  const priceIncreases = detectPriceIncreases(subscriptions);
  return { txs, subscriptions, priceIncreases, allMonths };
}

function detectPriceIncreases(subscriptions) {
  const byNorm = new Map();
  for (const s of subscriptions) {
    if (!byNorm.has(s.norm)) byNorm.set(s.norm, []);
    byNorm.get(s.norm).push(s);
  }
  const increases = [];
  for (const list of byNorm.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => (a.lastDate < b.lastDate ? -1 : 1));
    const prev = sorted[sorted.length - 2];
    const curr = sorted[sorted.length - 1];
    if (curr.amount > prev.amount * 1.02 && curr.amount - prev.amount >= 0.5) {
      increases.push({
        norm: curr.norm,
        label: curr.label,
        oldAmount: prev.amount,
        newAmount: curr.amount,
        pct: ((curr.amount / prev.amount) - 1) * 100,
      });
    }
  }
  return increases.sort((a, b) => b.pct - a.pct);
}

export function detectUnusualExpenses(txs, selectedMonth, stdMult = 2) {
  const expAll = txs.filter((t) => t.flow === "exp" && t.category !== SAVINGS_CATEGORY);
  const stats = new Map();
  for (const t of expAll) {
    if (!stats.has(t.category)) stats.set(t.category, []);
    stats.get(t.category).push(Math.abs(t.amount));
  }
  const thresholds = new Map();
  for (const [cat, vals] of stats.entries()) {
    if (vals.length < 4) continue;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((a, v) => a + (v - mean) ** 2, 0) / vals.length;
    const std = Math.sqrt(variance);
    if (std > 0) thresholds.set(cat, mean + stdMult * std);
  }
  const scoped = selectedMonth === "ALL" ? expAll : expAll.filter((t) => t.month === selectedMonth);
  return scoped
    .filter((t) => {
      const lim = thresholds.get(t.category);
      return lim !== undefined && Math.abs(t.amount) > lim && Math.abs(t.amount) > 20;
    })
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, 5);
}

export function computeForecast(txs, subscriptions, month) {
  if (!month || month === "ALL") return null;
  const monthTxs = txs.filter((t) => t.month === month);
  if (!monthTxs.length) return null;

  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const maxDay = Math.max(...monthTxs.map((t) => Number(t.date.slice(8, 10))));
  const elapsed = Math.max(1, maxDay);
  const remaining = Math.max(0, daysInMonth - elapsed);

  const exp = monthTxs.filter((t) => t.flow === "exp" && t.category !== SAVINGS_CATEGORY);
  const inc = monthTxs.filter((t) => t.flow === "inc");
  const totalInc = inc.reduce((s, t) => s + t.amount, 0);

  const paidNorms = new Set(exp.filter((t) => t.recurring).map((t) => t.norm));
  const fixedPaid = exp.filter((t) => t.recurring || FIXED_CATEGORIES.has(t.category)).reduce((s, t) => s + Math.abs(t.amount), 0);
  const varPaid = exp.filter((t) => !t.recurring && !FIXED_CATEGORIES.has(t.category)).reduce((s, t) => s + Math.abs(t.amount), 0);

  // Charges fixes mensuelles actives non encore prélevées ce mois-ci
  const fixedPending = subscriptions
    .filter((s) => s.active && (s.cadence === "Mensuelle" || s.cadence === "Hebdomadaire") && !paidNorms.has(s.norm))
    .reduce((sum, s) => sum + s.amount, 0);

  const dailyRate = varPaid / elapsed;
  const varProjected = varPaid + dailyRate * remaining;
  const projectedTotal = fixedPaid + fixedPending + varProjected;
  const projectedBalance = totalInc > 0 ? totalInc - projectedTotal : null;

  return {
    month,
    elapsed,
    remaining,
    fixedPending,
    dailyRate,
    varProjected,
    projectedTotal,
    projectedBalance,
  };
}

export function computeSummary(txs, selectedMonth) {
  const scoped = selectedMonth === "ALL" ? txs : txs.filter((t) => t.month === selectedMonth);
  const exp = scoped.filter((t) => t.flow === "exp" && t.category !== SAVINGS_CATEGORY);
  const refunds = scoped.filter((t) => t.flow === "inc" && t.refundCat);
  const inc = scoped.filter((t) => t.flow === "inc" && !t.refundCat);

  const refundByCat = new Map();
  let refundsTotal = 0;
  for (const r of refunds) {
    refundByCat.set(r.refundCat, (refundByCat.get(r.refundCat) || 0) + r.amount);
    refundsTotal += r.amount;
  }

  const rawTotalExp = exp.reduce((s, t) => s + Math.abs(t.amount), 0);
  const totalExp = Math.max(0, rawTotalExp - refundsTotal);
  const totalInc = inc.reduce((s, t) => s + t.amount, 0);
  const recurringExp = exp.filter((t) => t.recurring).reduce((s, t) => s + Math.abs(t.amount), 0);
  const oneshotExp = Math.max(0, totalExp - recurringExp);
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
  for (const [cat, refAmt] of refundByCat.entries()) {
    if (byCatMap.has(cat)) {
      byCatMap.set(cat, Math.max(0, byCatMap.get(cat) - refAmt));
    }
  }
  const categories = Array.from(byCatMap.entries())
    .map(([name, total]) => ({ name, total, pct: totalExp > 0 ? (total / totalExp) * 100 : 0 }))
    .sort((a, b) => b.total - a.total);

  return {
    scoped,
    exp,
    inc,
    refundsTotal,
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
    } else if (t.flow === "inc" && t.refundCat) {
      row.exp = Math.max(0, row.exp - t.amount);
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
