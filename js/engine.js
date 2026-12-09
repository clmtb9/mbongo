/**
 * Moteur métier Mbongo : normalisation, catégorisation, détection d'abonnements et KPIs.
 */
import { foldText } from "./csv.js";
import { DEFAULT_CATEGORY_ICONS, inferCategoryIconId, isValidCategoryIconId } from "./icons.js";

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
export const DEFAULT_FALLBACK_EXPENSE = "Autre";
export const DEFAULT_FALLBACK_INCOME = "Autres revenus";

export function getEffectiveDefaultName(defaultKey, prefs = {}) {
  const deleted = new Set([
    ...(prefs.deletedExpenseCats || []),
    ...(prefs.deletedIncomeCats || []),
  ]);
  if (deleted.has(defaultKey)) return null;
  return (prefs.renamedDefaults && prefs.renamedDefaults[defaultKey]) || defaultKey;
}

export function isSavingsCategory(cat, prefs = {}) {
  const eff = getEffectiveDefaultName(SAVINGS_CATEGORY, prefs);
  return eff !== null && cat === eff;
}

export function isFixedCategory(cat, prefs = {}) {
  for (const defCat of FIXED_CATEGORIES) {
    const eff = getEffectiveDefaultName(defCat, prefs);
    if (eff !== null && cat === eff) return true;
  }
  return false;
}

export function getEffectiveRules(flow, prefs = {}) {
  const defaults = flow === "exp" ? DEFAULT_EXPENSE_RULES : DEFAULT_INCOME_RULES;
  const customMap = flow === "exp" ? (prefs.rules || {}) : (prefs.incomeRules || {});
  const deleted = new Set(flow === "exp" ? (prefs.deletedExpenseCats || []) : (prefs.deletedIncomeCats || []));
  const renamed = prefs.renamedDefaults || {};
  const effective = {};

  for (const [defCat, defKws] of Object.entries(defaults)) {
    if (deleted.has(defCat)) continue;
    const name = renamed[defCat] || defCat;
    const extra = Array.isArray(customMap[name]) ? customMap[name] : [];
    effective[name] = Array.from(new Set([...defKws, ...extra]));
  }

  for (const [customCat, customKws] of Object.entries(customMap)) {
    if (!(customCat in effective)) {
      effective[customCat] = Array.isArray(customKws) ? [...customKws] : [];
    }
  }

  return effective;
}

export function getCategories(flow, prefs = {}, includeFallback = false) {
  const cats = Object.keys(getEffectiveRules(flow, prefs));
  if (includeFallback) {
    const fb = flow === "exp" ? DEFAULT_FALLBACK_EXPENSE : DEFAULT_FALLBACK_INCOME;
    if (!cats.includes(fb)) cats.push(fb);
  }
  return cats;
}

export function findOriginalDefaultKey(flow, currentName, prefs = {}) {
  const defaults = flow === "exp" ? DEFAULT_EXPENSE_RULES : DEFAULT_INCOME_RULES;
  const deleted = new Set(flow === "exp" ? (prefs.deletedExpenseCats || []) : (prefs.deletedIncomeCats || []));
  const renamed = prefs.renamedDefaults || {};
  for (const defCat of Object.keys(defaults)) {
    if (deleted.has(defCat)) continue;
    if ((renamed[defCat] || defCat) === currentName) return defCat;
  }
  return null;
}

export function resolveCategoryIconId(
  category,
  flow = "exp",
  prefs = {},
  { isInternalTransfer = false } = {}
) {
  if (isInternalTransfer) return "arrow";
  const cat = String(category || "").trim();
  if (!cat || cat === DEFAULT_FALLBACK_EXPENSE || cat === DEFAULT_FALLBACK_INCOME) {
    return "arrow";
  }
  const saved = prefs?.categoryIcons?.[cat];
  if (saved && isValidCategoryIconId(saved)) {
    return saved;
  }
  const origDef =
    findOriginalDefaultKey(flow, cat, prefs) ||
    findOriginalDefaultKey(flow === "exp" ? "inc" : "exp", cat, prefs);
  if (origDef && origDef in DEFAULT_CATEGORY_ICONS) {
    return DEFAULT_CATEGORY_ICONS[origDef];
  }
  return inferCategoryIconId(cat);
}

export function setCategoryIcon(prefs, catName, iconId) {
  const name = String(catName || "").trim();
  if (!name) return false;
  prefs.categoryIcons = prefs.categoryIcons && typeof prefs.categoryIcons === "object" ? prefs.categoryIcons : {};
  if (!iconId || iconId === "auto") {
    delete prefs.categoryIcons[name];
    return true;
  }
  if (!isValidCategoryIconId(iconId)) return false;
  prefs.categoryIcons[name] = iconId;
  return true;
}

export function hasModifiedDefaultCategories(flow, prefs = {}) {
  const defaults = flow === "exp" ? DEFAULT_EXPENSE_RULES : DEFAULT_INCOME_RULES;
  const deleted = flow === "exp" ? (prefs.deletedExpenseCats || []) : (prefs.deletedIncomeCats || []);
  if (deleted.length > 0) return true;
  const renamed = prefs.renamedDefaults || {};
  return Object.keys(defaults).some((k) => renamed[k] && renamed[k] !== k);
}

export function canonicalCatKey(str) {
  return foldText(str)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stemWord(w) {
  return w.length >= 4 && (w.endsWith("s") || w.endsWith("x")) ? w.slice(0, -1) : w;
}

function canonicalTokens(str) {
  return canonicalCatKey(str).split(" ").filter(Boolean).map(stemWord).join(" ");
}

export function findCategoryConflict(prefs, flow, rawName, excludeName = null) {
  const name = String(rawName || "").trim().replace(/\s+/g, " ");
  const key = canonicalCatKey(name);
  const toks = canonicalTokens(name);
  if (!key) return null;

  const fb = flow === "exp" ? DEFAULT_FALLBACK_EXPENSE : DEFAULT_FALLBACK_INCOME;
  if (canonicalCatKey(fb) === key || canonicalTokens(fb) === toks) {
    return {
      reason: "reserved",
      existing: fb,
      error: `« ${fb} » est réservée par le système.`,
    };
  }

  const existing = getCategories(flow, prefs, false);
  for (const c of existing) {
    if (excludeName && c === excludeName) continue;
    if (canonicalCatKey(c) === key || canonicalTokens(c) === toks) {
      return {
        reason: "name",
        existing: c,
        error: `La catégorie « ${c} » existe déjà.`,
      };
    }
  }

  for (const c of existing) {
    if (excludeName && c === excludeName) continue;
    const segments = c.split(/[/,&-]+/).map((s) => s.trim()).filter(Boolean);
    if (segments.length > 1) {
      const segMatch = segments.find((seg) => canonicalCatKey(seg) === key || canonicalTokens(seg) === toks);
      if (segMatch) {
        return {
          reason: "segment",
          existing: c,
          error: `« ${name} » correspond déjà à la catégorie « ${c} ».`,
        };
      }
    }
  }

  const effectiveRules = getEffectiveRules(flow, prefs);
  for (const [cat, kws] of Object.entries(effectiveRules)) {
    if (excludeName && cat === excludeName) continue;
    const kwMatch = kws.find((kw) => {
      const kwKey = canonicalCatKey(kw);
      return kwKey && (kwKey === key || canonicalTokens(kw) === toks);
    });
    if (kwMatch) {
      return {
        reason: "keyword",
        existing: cat,
        keyword: kwMatch,
        error: `« ${name} » est déjà un mot-clé de la catégorie « ${cat} ».`,
      };
    }
  }

  return null;
}

export function addKeywordRule(prefs, cat, rawKw) {
  const kw = foldText(rawKw);
  if (!kw) return { ok: false, error: "Saisissez un mot-clé." };
  const effectiveRules = getEffectiveRules("exp", prefs);
  for (const [otherCat, kws] of Object.entries(effectiveRules)) {
    if (kws.some((k) => foldText(k) === kw)) {
      if (otherCat === cat) {
        return { ok: false, error: `Le mot-clé « ${kw} » existe déjà dans « ${cat} ».` };
      }
      return { ok: false, error: `Le mot-clé « ${kw} » est déjà utilisé par « ${otherCat} ».` };
    }
  }
  prefs.rules = prefs.rules || {};
  prefs.rules[cat] = prefs.rules[cat] || [];
  prefs.rules[cat].push(kw);
  return { ok: true, kw };
}

export function addCategory(prefs, flow, rawName, iconId = "") {
  const name = String(rawName || "").trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Saisissez un nom de catégorie." };
  const conflict = findCategoryConflict(prefs, flow, name, null);
  if (conflict) return { ok: false, ...conflict };

  const ruleKey = flow === "exp" ? "rules" : "incomeRules";
  prefs[ruleKey] = prefs[ruleKey] || {};
  prefs[ruleKey][name] = [];
  if (iconId && isValidCategoryIconId(iconId)) {
    prefs.categoryIcons = prefs.categoryIcons && typeof prefs.categoryIcons === "object" ? prefs.categoryIcons : {};
    prefs.categoryIcons[name] = iconId;
  }
  return { ok: true, name };
}

export function renameCategory(prefs, flow, oldName, rawNewName) {
  const newName = String(rawNewName || "").trim().replace(/\s+/g, " ");
  if (!newName) return { ok: false, error: "Saisissez un nom de catégorie." };
  const fb = flow === "exp" ? DEFAULT_FALLBACK_EXPENSE : DEFAULT_FALLBACK_INCOME;
  if (oldName === fb) return { ok: false, error: `« ${fb} » ne peut pas être renommée.` };
  if (newName === oldName) return { ok: true, name: newName, unchanged: true };

  const conflict = findCategoryConflict(prefs, flow, newName, oldName);
  if (conflict) return { ok: false, ...conflict };

  const ruleKey = flow === "exp" ? "rules" : "incomeRules";
  const origDef = findOriginalDefaultKey(flow, oldName, prefs);
  if (origDef) {
    prefs.renamedDefaults = prefs.renamedDefaults || {};
    if (newName === origDef) delete prefs.renamedDefaults[origDef];
    else prefs.renamedDefaults[origDef] = newName;
  }

  prefs[ruleKey] = prefs[ruleKey] || {};
  if (oldName in prefs[ruleKey]) {
    prefs[ruleKey][newName] = prefs[ruleKey][oldName];
    delete prefs[ruleKey][oldName];
  } else if (!origDef) {
    prefs[ruleKey][newName] = [];
  }

  if (prefs.corrections) {
    for (const [k, v] of Object.entries(prefs.corrections)) {
      if (v === oldName) prefs.corrections[k] = newName;
    }
  }

  if (prefs.categoryIcons && oldName in prefs.categoryIcons) {
    prefs.categoryIcons[newName] = prefs.categoryIcons[oldName];
    delete prefs.categoryIcons[oldName];
  }

  if (flow === "exp") {
    if (prefs.budgets && oldName in prefs.budgets) {
      prefs.budgets[newName] = prefs.budgets[oldName];
      delete prefs.budgets[oldName];
    }
    if (prefs.refunds) {
      for (const [k, v] of Object.entries(prefs.refunds)) {
        if (v === oldName) prefs.refunds[k] = newName;
      }
    }
  }

  return { ok: true, name: newName };
}

export function deleteCategory(prefs, flow, catName, targetCat = "", currentTxs = []) {
  const fb = flow === "exp" ? DEFAULT_FALLBACK_EXPENSE : DEFAULT_FALLBACK_INCOME;
  if (catName === fb) return { ok: false, error: `« ${fb} » ne peut pas être supprimée.` };

  const reassignTo = targetCat && targetCat !== catName ? targetCat : fb;
  const ruleKey = flow === "exp" ? "rules" : "incomeRules";
  const deletedKey = flow === "exp" ? "deletedExpenseCats" : "deletedIncomeCats";

  const origDef = findOriginalDefaultKey(flow, catName, prefs);
  if (origDef) {
    prefs[deletedKey] = prefs[deletedKey] || [];
    if (!prefs[deletedKey].includes(origDef)) prefs[deletedKey].push(origDef);
    if (prefs.renamedDefaults && origDef in prefs.renamedDefaults) {
      delete prefs.renamedDefaults[origDef];
    }
  }

  if (prefs[ruleKey] && catName in prefs[ruleKey]) {
    delete prefs[ruleKey][catName];
  }

  if (prefs.categoryIcons && catName in prefs.categoryIcons) {
    delete prefs.categoryIcons[catName];
  }

  prefs.corrections = prefs.corrections || {};
  for (const [k, v] of Object.entries(prefs.corrections)) {
    if (v === catName) {
      if (reassignTo !== fb) prefs.corrections[k] = reassignTo;
      else delete prefs.corrections[k];
    }
  }

  if (reassignTo !== fb && Array.isArray(currentTxs)) {
    for (const tx of currentTxs) {
      if (tx.flow === flow && tx.category === catName) {
        prefs.corrections[tx.norm] = reassignTo;
      }
    }
  }

  if (flow === "exp") {
    if (prefs.budgets && catName in prefs.budgets) {
      delete prefs.budgets[catName];
    }
    if (prefs.refunds) {
      for (const [k, v] of Object.entries(prefs.refunds)) {
        if (v === catName) {
          if (reassignTo !== fb) prefs.refunds[k] = reassignTo;
          else delete prefs.refunds[k];
        }
      }
    }
  }

  return { ok: true, reassignTo };
}

export function restoreDefaultCategories(prefs, flow) {
  const defaults = flow === "exp" ? DEFAULT_EXPENSE_RULES : DEFAULT_INCOME_RULES;
  const deletedKey = flow === "exp" ? "deletedExpenseCats" : "deletedIncomeCats";
  if (prefs[deletedKey]) {
    delete prefs[deletedKey];
  }
  if (prefs.renamedDefaults) {
    for (const defCat of Object.keys(defaults)) {
      const renamed = prefs.renamedDefaults[defCat];
      if (renamed && renamed !== defCat) {
        renameCategory(prefs, flow, renamed, defCat);
      }
    }
  }
  return { ok: true };
}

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

export function resolveMerchantAlias(rawLabel, norm, prefs = {}) {
  const aliases = prefs?.aliases;
  if (!aliases || typeof aliases !== "object") return null;

  const normClean = String(norm || "").trim();
  const foldedRaw = foldText(rawLabel || "").replace(/\s+/g, " ").trim();

  let exactMatch = null;
  let bestExactLen = -1;
  let bestSubMatch = null;
  let bestSubLen = -1;

  for (const [rawPat, rawTarget] of Object.entries(aliases)) {
    const name = String(rawTarget || "").trim();
    const pat = foldText(rawPat).replace(/\s+/g, " ").trim();
    if (!pat || !name) continue;

    if (pat === normClean || (foldedRaw && pat === foldedRaw)) {
      if (!exactMatch || pat.length > bestExactLen) {
        exactMatch = { pattern: rawPat, name };
        bestExactLen = pat.length;
      }
      continue;
    }

    if ((normClean && normClean.includes(pat)) || (foldedRaw && foldedRaw.includes(pat))) {
      if (!exactMatch && pat.length > bestSubLen) {
        bestSubMatch = { pattern: rawPat, name };
        bestSubLen = pat.length;
      }
    }
  }

  return exactMatch || bestSubMatch;
}

export function setMerchantAlias(prefs, rawPattern, rawName) {
  const pattern = foldText(rawPattern).replace(/\s+/g, " ").trim();
  const name = String(rawName || "").trim().replace(/\s+/g, " ");
  if (!pattern) return { ok: false, error: "Saisissez le texte d'origine à remplacer." };
  if (!name) return { ok: false, error: "Saisissez le nom d'affichage du marchand." };
  prefs.aliases = {
    ...(prefs.aliases || {}),
    [pattern]: name,
  };
  return { ok: true, pattern, name };
}

export function deleteMerchantAlias(prefs, pattern) {
  if (!prefs?.aliases || typeof prefs.aliases !== "object") return false;
  if (!Object.prototype.hasOwnProperty.call(prefs.aliases, pattern)) return false;
  delete prefs.aliases[pattern];
  return true;
}

function categorizeRow(norm, amount, bankCat, tid, prefs, aliasName = "") {
  const corrections = prefs.corrections || {};
  if (corrections[tid]) return { category: corrections[tid], catReason: "Correction manuelle (cette opération)" };
  if (corrections[norm]) return { category: corrections[norm], catReason: "Correction manuelle (libellé)" };

  const rules = getEffectiveRules(amount < 0 ? "exp" : "inc", prefs);

  for (const [cat, keywords] of Object.entries(rules)) {
    const matched = keywords.find((kw) => kw && norm.includes(foldText(kw)));
    if (matched) {
      return { category: cat, catReason: `Règle « ${matched} »` };
    }
  }
  if (aliasName) {
    const foldedAlias = foldText(aliasName);
    for (const [cat, keywords] of Object.entries(rules)) {
      const matched = keywords.find((kw) => kw && foldedAlias.includes(foldText(kw)));
      if (matched) {
        return { category: cat, catReason: `Règle via alias « ${matched} »` };
      }
    }
  }
  if (bankCat) {
    const bc = foldText(bankCat);
    const match = Object.keys(rules).find((c) => foldText(c).includes(bc) || bc.includes(foldText(c)));
    if (match) return { category: match, catReason: `Catégorie banque « ${bankCat} »` };
  }
  return {
    category: amount < 0 ? DEFAULT_FALLBACK_EXPENSE : DEFAULT_FALLBACK_INCOME,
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

      const alias = resolveMerchantAlias(r.label, norm, prefs);
      const displayLabel = alias ? alias.name : r.label;
      const { category, catReason } = categorizeRow(
        norm,
        r.amount,
        r.bankCat,
        tid,
        prefs,
        alias ? alias.name : ""
      );
      const tags = (prefs.tags && (prefs.tags[tid] || prefs.tags[norm])) || [];
      const refundCat = r.amount > 0 && prefs.refunds ? (prefs.refunds[tid] || prefs.refunds[norm] || "") : "";
      const month = r.date.slice(0, 7);
      txs.push({
        id: tid,
        date: r.date,
        month,
        label: displayLabel,
        rawLabel: r.label,
        aliasPattern: alias ? alias.pattern : "",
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
        sourceId: src.id,
        account: r.account || src.account || "Compte principal",
        isManual: !!src.isManual,
        internalTransfer: false,
        transferPeerAccount: "",
        recurring: false,
      });
    }
  }

  txs.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  // Détection automatique des virements internes entre comptes distincts (même montant à ±2 jours)
  const distinctAccounts = new Set(txs.map((t) => t.account));
  if (distinctAccounts.size >= 2) {
    const incPool = txs.filter((t) => t.flow === "inc");
    const usedIncIds = new Set();
    for (const exp of txs) {
      if (exp.flow !== "exp") continue;
      const absExp = Math.abs(exp.amount);
      if (absExp <= 0) continue;
      const expMs = new Date(exp.date + "T00:00:00").getTime();
      let bestInc = null;
      let bestGap = Infinity;
      for (const inc of incPool) {
        if (usedIncIds.has(inc.id)) continue;
        if (inc.account === exp.account) continue;
        if (Math.abs(inc.amount - absExp) > 0.01) continue;
        const gapDays = Math.abs(Math.round((new Date(inc.date + "T00:00:00").getTime() - expMs) / 86400000));
        if (gapDays <= 2 && gapDays < bestGap) {
          bestGap = gapDays;
          bestInc = inc;
        }
      }
      if (bestInc) {
        usedIncIds.add(bestInc.id);
        exp.internalTransfer = true;
        exp.transferPeerAccount = bestInc.account;
        bestInc.internalTransfer = true;
        bestInc.transferPeerAccount = exp.account;
      }
    }
  }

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

  const expTxs = txs.filter((t) => t.flow === "exp" && !t.internalTransfer);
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
  const subAccounts = prefs?.subAccounts && typeof prefs.subAccounts === "object" ? prefs.subAccounts : {};

  for (const list of clusters.values()) {
    const months = new Set(list.map((t) => t.month));
    const hasForcedYes = list.some((t) => t._flag === true);
    const hasForcedNo = !hasForcedYes && list.some((t) => t._flag === false);
    const isSavings = list.every((t) => isSavingsCategory(t.category, prefs));

    const sortedAsc = [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const last = sortedAsc[sortedAsc.length - 1];
    const isPrlv = sortedAsc.some((t) => t.isPrlv);
    const isFixedCat = isFixedCategory(last.category, prefs);
    const ns = normStats.get(last.norm);
    const normOpsPerMonth = ns ? ns.count / Math.max(1, ns.months.size) : 1;
    const amounts = sortedAsc.map((t) => Math.abs(t.amount));
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const maxDev = Math.max(...amounts.map((a) => Math.abs(a - avg) / Math.max(1, avg)));
    const maxAbsDiff = Math.max(...amounts.map((a) => Math.abs(a - avg)));

    const gaps = [];
    for (let i = 1; i < sortedAsc.length; i++) {
      const d1 = new Date(sortedAsc[i - 1].date + "T00:00:00");
      const d2 = new Date(sortedAsc[i].date + "T00:00:00");
      const days = Math.round((d2 - d1) / 86400000);
      if (days > 0) gaps.push(days);
    }
    gaps.sort((a, b) => a - b);
    const medianGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 30;
    const erraticGaps =
      gaps.length >= 2 &&
      gaps[gaps.length - 1] - gaps[0] > Math.max(25, medianGap * 1.5);

    // Éviter les faux positifs (courses, restaurants, achats irréguliers)
    const likelyNonSub =
      !isPrlv &&
      !isFixedCat &&
      (normOpsPerMonth > 1.4 || (maxDev > 0.05 && maxAbsDiff > 1) || erraticGaps);
    const isRecurrent = (months.size >= 2 && !hasForcedNo && !isSavings && !likelyNonSub) || hasForcedYes;
    if (!isRecurrent) continue;

    for (const t of list) t.recurring = true;

    const refAmt = referenceAmount(amounts);
    const { label: cadence, perYear } = estimateFrequency(medianGap);

    const lastMs = new Date(last.date + "T00:00:00").getTime();
    const daysSinceLast = Math.round((maxDateMs - lastMs) / 86400000);
    const active = daysSinceLast <= Math.max(medianGap * 1.5, 45);
    const nextDate = addDaysISO(last.date, Math.max(1, medianGap));
    const detectedAccount = last.account || "Compte principal";
    const customAccount = String(subAccounts[last.norm] || "").trim();
    const effectiveAccount = customAccount || detectedAccount;

    subscriptions.push({
      norm: last.norm,
      label: last.label,
      category: last.category,
      account: effectiveAccount,
      detectedAccount,
      accountOverridden: Boolean(customAccount && customAccount !== detectedAccount),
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
  const allAccounts = Array.from(new Set(txs.map((t) => t.account))).sort((a, b) =>
    a.localeCompare(b, "fr")
  );
  const priceIncreases = detectPriceIncreases(subscriptions);
  return { txs, subscriptions, priceIncreases, allMonths, allAccounts };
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

export function detectUnusualExpenses(txs, selectedMonth, stdMult = 2, prefs = {}) {
  const expAll = txs.filter((t) => t.flow === "exp" && !t.internalTransfer && !isSavingsCategory(t.category, prefs));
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

export function computeForecast(txs, subscriptions, month, prefs = {}) {
  if (!month || month === "ALL") return null;
  const monthTxs = txs.filter((t) => t.month === month);
  if (!monthTxs.length) return null;

  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const maxDay = Math.max(...monthTxs.map((t) => Number(t.date.slice(8, 10))));
  const elapsed = Math.max(1, maxDay);
  const remaining = Math.max(0, daysInMonth - elapsed);

  const exp = monthTxs.filter((t) => t.flow === "exp" && !t.internalTransfer && !isSavingsCategory(t.category, prefs));
  const inc = monthTxs.filter((t) => t.flow === "inc" && !t.internalTransfer);
  const totalInc = inc.reduce((s, t) => s + t.amount, 0);

  const paidNorms = new Set(exp.filter((t) => t.recurring).map((t) => t.norm));
  const fixedPaid = exp.filter((t) => t.recurring || isFixedCategory(t.category, prefs)).reduce((s, t) => s + Math.abs(t.amount), 0);
  const varPaid = exp.filter((t) => !t.recurring && !isFixedCategory(t.category, prefs)).reduce((s, t) => s + Math.abs(t.amount), 0);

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

export function computeSummary(txs, selectedMonth, prefs = {}) {
  const scoped = selectedMonth === "ALL" ? txs : txs.filter((t) => t.month === selectedMonth);
  const exp = scoped.filter((t) => t.flow === "exp" && !t.internalTransfer && !isSavingsCategory(t.category, prefs));
  const refunds = scoped.filter((t) => t.flow === "inc" && !t.internalTransfer && t.refundCat);
  const inc = scoped.filter((t) => t.flow === "inc" && !t.internalTransfer && !t.refundCat);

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
    .filter((t) => t.recurring || isFixedCategory(t.category, prefs))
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

export function computeAccountBreakdown(txs, selectedMonth, prefs = {}) {
  const scoped = selectedMonth === "ALL" ? txs : txs.filter((t) => t.month === selectedMonth);
  const map = new Map();
  for (const t of scoped) {
    const acc = t.account || "Compte principal";
    if (!map.has(acc)) map.set(acc, { name: acc, inc: 0, exp: 0, count: 0 });
    const row = map.get(acc);
    row.count++;
    if (t.internalTransfer) continue;
    if (t.flow === "exp" && !isSavingsCategory(t.category, prefs)) {
      row.exp += Math.abs(t.amount);
    } else if (t.flow === "inc" && t.refundCat) {
      row.exp = Math.max(0, row.exp - t.amount);
    } else if (t.flow === "inc") {
      row.inc += t.amount;
    }
  }
  return Array.from(map.values())
    .map((r) => ({ ...r, balance: r.inc - r.exp }))
    .sort((a, b) => b.exp - a.exp || a.name.localeCompare(b.name, "fr"));
}

export function monthlySeries(txs, prefs = {}) {
  const map = new Map();
  for (const t of txs) {
    if (!map.has(t.month)) map.set(t.month, { month: t.month, exp: 0, inc: 0 });
    if (t.internalTransfer) continue;
    const row = map.get(t.month);
    if (t.flow === "exp" && !isSavingsCategory(t.category, prefs)) {
      row.exp += Math.abs(t.amount);
    } else if (t.flow === "inc" && t.refundCat) {
      row.exp = Math.max(0, row.exp - t.amount);
    } else if (t.flow === "inc") {
      row.inc += t.amount;
    }
  }
  return Array.from(map.values()).sort((a, b) => (a.month < b.month ? -1 : 1)).slice(-6);
}

export function categoryMonthlySeries(txs, category) {
  const months = Array.from(new Set(txs.map((t) => t.month))).sort().slice(-6);
  const map = new Map(months.map((m) => [m, 0]));
  for (const t of txs) {
    if (!map.has(t.month) || t.internalTransfer) continue;
    if (t.category === category) {
      map.set(t.month, map.get(t.month) + Math.abs(t.amount));
    } else if (t.flow === "inc" && t.refundCat === category) {
      map.set(t.month, Math.max(0, map.get(t.month) - t.amount));
    }
  }
  const series = months.map((month) => ({ month, total: map.get(month) || 0 }));
  const sum = series.reduce((acc, d) => acc + d.total, 0);
  const avg = series.length ? sum / series.length : 0;
  return { series, avg };
}

function resolveRefDateISO(txs, referenceDateISO = null) {
  if (referenceDateISO) return referenceDateISO;
  const today = new Date().toISOString().slice(0, 10);
  if (!txs || !txs.length) return today;
  const maxTxDate = txs[0].date;
  const diffDays = Math.abs(
    Math.round((new Date(today + "T00:00:00") - new Date(maxTxDate + "T00:00:00")) / 86400000)
  );
  return diffDays <= 45 ? today : maxTxDate;
}

export function getUpcomingAnnualRenewals(subscriptions, txs = [], referenceDateISO = null, horizonDays = 30) {
  const refISO = resolveRefDateISO(txs, referenceDateISO);
  const refMs = new Date(refISO + "T00:00:00").getTime();
  const res = [];
  for (const s of subscriptions) {
    if (!s.active || s.cadence !== "Annuelle") continue;
    const nextMs = new Date(s.nextDate + "T00:00:00").getTime();
    const daysUntil = Math.round((nextMs - refMs) / 86400000);
    if (daysUntil >= -7 && daysUntil <= horizonDays) {
      res.push({ ...s, daysUntil });
    }
  }
  return res.sort((a, b) => a.daysUntil - b.daysUntil);
}

export function computeUpcomingCalendar(txs, subscriptions, referenceDateISO = null, targetMonthOverride = null) {
  const refISO = resolveRefDateISO(txs, referenceDateISO);
  const targetMonth = targetMonthOverride || refISO.slice(0, 7);
  const [y, m] = targetMonth.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const firstWeekday = (new Date(y, m - 1, 1).getDay() + 6) % 7; // 0 = Lundi
  const monthStart = `${targetMonth}-01`;
  const monthEnd = `${targetMonth}-${String(daysInMonth).padStart(2, "0")}`;

  const paidTxs = txs.filter((t) => t.month === targetMonth && t.flow === "exp" && t.recurring);
  const paidNorms = new Set(paidTxs.map((t) => t.norm));

  const paidItems = paidTxs.map((t) => ({
    date: t.date,
    norm: t.norm,
    label: t.label,
    category: t.category,
    account: t.account || "Compte principal",
    cadence: "Prélevé",
    amount: Math.abs(t.amount),
    paid: true,
    overdue: false,
  }));

  const upcomingItems = [];

  for (const s of subscriptions) {
    if (!s.active) continue;
    const gap = Math.max(7, s.medianGap || 30);

    // Projeter les dates d'échéance dans le mois ciblé à partir de nextDate
    let d = s.nextDate;
    let guard = 0;
    while (d < monthStart && guard < 120) {
      const dt = new Date(d + "T00:00:00");
      dt.setDate(dt.getDate() + gap);
      d = dt.toISOString().slice(0, 10);
      guard++;
    }
    while (d <= monthEnd && guard < 240) {
      const alreadyPaidThisDate = paidItems.some((p) => p.norm === s.norm && p.date === d);
      if (!alreadyPaidThisDate && (d >= refISO || !paidNorms.has(s.norm))) {
        upcomingItems.push({
          date: d,
          norm: s.norm,
          label: s.label,
          category: s.category,
          account: s.account || "Compte principal",
          detectedAccount: s.detectedAccount || s.account || "Compte principal",
          cadence: s.cadence,
          amount: s.amount,
          paid: false,
          overdue: d < refISO,
        });
      }
      const dt = new Date(d + "T00:00:00");
      dt.setDate(dt.getDate() + gap);
      d = dt.toISOString().slice(0, 10);
      guard++;
    }
  }

  upcomingItems.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount));

  const allItems = [...paidItems, ...upcomingItems].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount
  );

  const itemsByDate = new Map();
  for (const it of allItems) {
    if (!itemsByDate.has(it.date)) itemsByDate.set(it.date, []);
    itemsByDate.get(it.date).push(it);
  }

  // Regrouper les restants par semaine (Lundi → Dimanche)
  const weekMap = new Map();
  for (const item of upcomingItems) {
    const dt = new Date(item.date + "T00:00:00");
    const dayOfWeek = (dt.getDay() + 6) % 7;
    const mon = new Date(dt);
    mon.setDate(dt.getDate() - dayOfWeek);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    const startISO = mon.toISOString().slice(0, 10);
    const endISO = sun.toISOString().slice(0, 10);
    if (!weekMap.has(startISO)) {
      const fmtD = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
      weekMap.set(startISO, {
        startDate: startISO,
        endDate: endISO,
        label: `Semaine du ${fmtD(startISO)} au ${fmtD(endISO)}`,
        total: 0,
        items: [],
      });
    }
    const w = weekMap.get(startISO);
    w.total += item.amount;
    w.items.push(item);
  }

  const weeks = Array.from(weekMap.values()).sort((a, b) => (a.startDate < b.startDate ? -1 : 1));
  const totalRemaining = upcomingItems.reduce((sum, x) => sum + x.amount, 0);
  const totalPaid = paidItems.reduce((sum, x) => sum + x.amount, 0);

  return {
    month: targetMonth,
    refDate: refISO,
    daysInMonth,
    firstWeekday,
    totalRemaining,
    totalPaid,
    countRemaining: upcomingItems.length,
    paidItems,
    upcomingItems,
    itemsByDate,
    allItems,
    weeks,
  };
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

function normalizeSearchText(str) {
  return foldText(String(str || "").replace(/[\u200B-\u200D\uFEFF]/g, ""));
}

export function matchesTransactionSearch(tx, query) {
  const q = normalizeSearchText(query);
  if (!q) return true;
  const tokens = q.split(" ").filter(Boolean);
  if (!tokens.length) return true;

  const dateIso = String(tx?.date || "");
  const dateFr = /^\d{4}-\d{2}-\d{2}$/.test(dateIso)
    ? dateIso.split("-").reverse().join("/")
    : "";
  const num = Number(tx?.amount);
  const amtDot = Number.isFinite(num) ? num.toFixed(2) : "";
  const amtComma = amtDot ? amtDot.replace(".", ",") : "";
  const absDot = Number.isFinite(num) ? Math.abs(num).toFixed(2) : "";
  const absInt = Number.isFinite(num) && Number.isInteger(num) ? String(Math.abs(num)) : "";
  const tagsFolded = Array.isArray(tx?.tags) ? tx.tags.map((tg) => normalizeSearchText(tg)) : [];

  const haystack = [
    normalizeSearchText(tx?.label),
    normalizeSearchText(tx?.rawLabel),
    normalizeSearchText(tx?.norm),
    normalizeSearchText(tx?.category),
    normalizeSearchText(tx?.bankCat),
    normalizeSearchText(tx?.account),
    normalizeSearchText(tx?.sourceName),
    normalizeSearchText(tx?.ref),
    dateIso,
    dateFr,
    amtDot,
    amtComma,
    absDot,
    absInt,
  ]
    .filter(Boolean)
    .join(" ");

  return tokens.every((tok) => {
    if (tok.startsWith("#")) {
      const tagQ = tok.slice(1);
      return tagQ ? tagsFolded.some((tg) => tg.includes(tagQ)) : tagsFolded.length > 0;
    }
    if (haystack.includes(tok)) return true;
    if (tok.includes(",") && haystack.includes(tok.replace(",", "."))) return true;
    return tagsFolded.some((tg) => tg.includes(tok));
  });
}

function sortTransactionList(list, sort = "date_desc") {
  const pool = [...list];
  if (sort === "date_asc") {
    pool.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  } else if (sort === "amount_desc") {
    pool.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  } else if (sort === "amount_asc") {
    pool.sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount));
  } else {
    pool.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }
  return pool;
}

export function searchTransactionsWithFallback(
  allTxs = [],
  {
    selectedAccount = "ALL",
    selectedMonth = "ALL",
    flowFilter = "ALL",
    categoryFilter = "ALL",
    searchQuery = "",
    sort = "date_desc",
  } = {}
) {
  const hasQuery = Boolean(normalizeSearchText(searchQuery));
  const applyFilters = (txs, { useAccount, useMonth, useTabFilters }) => {
    let res = txs;
    if (useAccount && selectedAccount !== "ALL") {
      res = res.filter((t) => t.account === selectedAccount);
    }
    if (useMonth && selectedMonth !== "ALL") {
      res = res.filter((t) => t.month === selectedMonth);
    }
    if (useTabFilters) {
      if (flowFilter === "exp") res = res.filter((t) => t.flow === "exp");
      else if (flowFilter === "inc") res = res.filter((t) => t.flow === "inc");
      else if (flowFilter === "other") res = res.filter((t) => t.category === DEFAULT_FALLBACK_EXPENSE);
      if (categoryFilter !== "ALL") res = res.filter((t) => t.category === categoryFilter);
    }
    if (hasQuery) {
      res = res.filter((t) => matchesTransactionSearch(t, searchQuery));
    }
    return sortTransactionList(res, sort);
  };

  const strictPool = applyFilters(allTxs, {
    useAccount: true,
    useMonth: true,
    useTabFilters: true,
  });

  if (!hasQuery) {
    return {
      pool: strictPool,
      displayPool: strictPool,
      broadenedKind: null,
      extraOtherMonths: 0,
    };
  }

  const allMonthsSameFilters =
    selectedMonth !== "ALL"
      ? applyFilters(allTxs, { useAccount: true, useMonth: false, useTabFilters: true })
      : strictPool;

  if (strictPool.length > 0) {
    return {
      pool: strictPool,
      displayPool: strictPool,
      broadenedKind: null,
      extraOtherMonths: Math.max(0, allMonthsSameFilters.length - strictPool.length),
    };
  }

  if (selectedMonth !== "ALL" && allMonthsSameFilters.length > 0) {
    return {
      pool: strictPool,
      displayPool: allMonthsSameFilters,
      broadenedKind: "all_months",
      extraOtherMonths: allMonthsSameFilters.length,
    };
  }

  const allHistoryMatches = applyFilters(allTxs, {
    useAccount: false,
    useMonth: false,
    useTabFilters: false,
  });
  if (allHistoryMatches.length > 0) {
    return {
      pool: strictPool,
      displayPool: allHistoryMatches,
      broadenedKind: "all_history",
      extraOtherMonths: 0,
    };
  }

  return {
    pool: strictPool,
    displayPool: strictPool,
    broadenedKind: null,
    extraOtherMonths: 0,
  };
}

