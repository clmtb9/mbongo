import {
  clearAllSources,
  deleteSource,
  exportBackupJSON,
  getAllSources,
  importBackupJSON,
  loadPrefs,
  savePrefs,
  saveSource,
} from "./store.js";
import { hashBuffer, parseBankCSV } from "./csv.js";
import {
  applyMixedCsvApiCutoff,
  buildApiSourceRecord,
  buildDefaultApiAccountName,
  computeSyncDateFrom,
  disambiguateApiSources,
  disconnectBank,
  fetchBanks,
  fetchConnections,
  mergeSyncedPrefs,
  normalizeWorkerUrl,
  pullEncryptedPrefs,
  pushEncryptedPrefs,
  shouldAutoSync,
  startBankConnect,
  syncAccountAllPages,
  testWorkerHealth,
} from "./api.js";
import {
  addCategory,
  addKeywordRule,
  buildDataset,
  canonicalCatKey,
  categoryMonthlySeries,
  computeAccountBreakdown,
  computeForecast,
  computeSummary,
  computeUpcomingCalendar,
  DEFAULT_FALLBACK_EXPENSE,
  DEFAULT_FALLBACK_INCOME,
  deleteCategory,
  deleteMerchantAlias,
  detectUnusualExpenses,
  fmtAmount,
  fmtMonthLabel,
  getCategories,
  getEffectiveDefaultName,
  getUpcomingAnnualRenewals,
  hasModifiedDefaultCategories,
  isFixedCategory,
  isSavingsCategory,
  matchesTransactionSearch,
  monthlySeries,
  renameCategory,
  resolveCategoryIconId,
  restoreDefaultCategories,
  searchTransactionsWithFallback,
  setCategoryIcon,
  setMerchantAlias,
} from "./engine.js";
import {
  ARROW_IN_SVG,
  ARROW_OUT_SVG,
  CATEGORY_ICON_BANK,
  getCategoryIconMeta,
  getCategoryIconSvg,
  getCategoryIconTone,
  inferCategoryIconId,
} from "./icons.js";

// Icônes SVG inline LaRuche (stroke="currentColor", stroke-width="2", round)
const ICONS = {
  home: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>',
  list: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/></svg>',
  repeat: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
  settings: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  eye: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M1 1l22 22"/></svg>',
  sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
  moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  in: ARROW_IN_SVG,
  out: ARROW_OUT_SVG,
  upload: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
  trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  edit: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
  x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  calendar: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  chevron: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
  check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  download: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  lock: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  backspace: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/></svg>',
  refresh: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/></svg>',
  clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  bank: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M3 10h18"/><path d="M5 6l7-3 7 3"/><path d="M4 10v11"/><path d="M20 10v11"/><path d="M8 14v3"/><path d="M12 14v3"/><path d="M16 14v3"/></svg>',
  link: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
};

function getIconToneClass(iconId) {
  const tone = getCategoryIconTone(iconId);
  return tone ? `ic-tone-${tone}` : "";
}

function getCatToneClass(catName, flow = "exp") {
  const iconId = resolveCategoryIconId(catName, flow, state.prefs);
  return getIconToneClass(iconId);
}

function getTxIconId(tx) {
  return resolveCategoryIconId(tx?.category, tx?.flow || "exp", state.prefs, {
    isInternalTransfer: Boolean(tx?.internalTransfer),
  });
}

function getTxIconSvg(tx) {
  return getCategoryIconSvg(getTxIconId(tx), tx?.flow || "exp");
}

function getTxIconClass(tx, extraClass = "") {
  const iconId = getTxIconId(tx);
  return ["item-icon", tx?.flow === "inc" ? "in" : "", getIconToneClass(iconId), extraClass]
    .filter(Boolean)
    .join(" ");
}

function renderTxIconHtml(tx, { extraClass = "", style = "", id = "" } = {}) {
  const cls = getTxIconClass(tx, extraClass);
  return `<span${id ? ` id="${esc(id)}"` : ""} class="${cls}"${
    style ? ` style="${esc(style)}"` : ""
  }>${getTxIconSvg(tx)}</span>`;
}

function renderCatIconSvg(catName, flow = "exp") {
  const iconId = resolveCategoryIconId(catName, flow, state.prefs);
  return getCategoryIconSvg(iconId, flow);
}

function renderIconBankGridHtml({ selectedId = "arrow", flow = "exp", dataAttr = "data-pick-icon" } = {}) {
  return `<div class="lr-icon-grid" role="listbox" aria-label="Banque de symboles">
    ${CATEGORY_ICON_BANK.map((item) => {
      const active = item.id === selectedId;
      const toneCls = getIconToneClass(item.id);
      return `<button type="button" class="lr-icon-choice ${toneCls} ${active ? "active" : ""}" ${dataAttr}="${esc(
        item.id
      )}" title="${esc(item.label)}" aria-label="${esc(item.label)}" aria-selected="${
        active ? "true" : "false"
      }">${getCategoryIconSvg(item.id, flow)}</button>`;
    }).join("")}
  </div>`;
}

function isStandalonePWA() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

async function triggerPWAInstall() {
  const promptEvt = window.__deferredInstallPrompt;
  if (!promptEvt) {
    toast("Utilisez le menu Chrome ⋮ → Ajouter à l'écran d'accueil");
    return;
  }
  promptEvt.prompt();
  const choice = await promptEvt.userChoice.catch(() => null);
  window.__deferredInstallPrompt = null;
  updateInstallUI();
  if (choice && choice.outcome === "accepted") {
    toast("Installation de Mbongo lancée");
  }
}

async function exportCurrentConfig() {
  const json = await exportBackupJSON();
  const blob = new Blob([json], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `mbongo_sauvegarde_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast("Sauvegarde exportée (.json)");
}

function getDataMode() {
  if (state.prefs.dataMode === "api") return "api";
  if (state.prefs.dataMode === "mixed") return "mixed";
  return "csv";
}

function getApiConfig() {
  const cfg = state.prefs.apiConfig || {};
  return {
    workerUrl: cfg.workerUrl || "",
    token: cfg.token || "",
    lastSyncAt: cfg.lastSyncAt || null,
    accountNames: cfg.accountNames || {},
    ignoredAccounts: Array.isArray(cfg.ignoredAccounts) ? cfg.ignoredAccounts : [],
    autoSyncOnOpen: cfg.autoSyncOnOpen !== false,
    lastPrefsSyncAt: cfg.lastPrefsSyncAt || null,
  };
}

function getIgnoredCsvSources() {
  return Array.isArray(state.prefs.ignoredCsvSources) ? state.prefs.ignoredCsvSources : [];
}

function isCsvSourceIgnored(sourceId) {
  return Boolean(sourceId && getIgnoredCsvSources().includes(sourceId));
}

function toggleCsvSourceIgnored(sourceId, displayName = "") {
  if (!sourceId) return;
  const prev = getIgnoredCsvSources();
  const wasIgnored = prev.includes(sourceId);
  state.prefs.ignoredCsvSources = wasIgnored
    ? prev.filter((id) => id !== sourceId)
    : [...prev, sourceId];
  savePrefs(state.prefs);
  rebuild();
  const label = displayName ? ` (${displayName})` : "";
  toast(wasIgnored ? `Fichier CSV réactivé${label}` : `Fichier CSV ignoré dans les calculs${label}`);
}

function isApiAccountIgnored(stableId) {
  if (!stableId) return false;
  return getApiConfig().ignoredAccounts.includes(stableId);
}

function toggleApiAccountIgnored(stableId, displayName = "", hasLocalSource = true) {
  if (!stableId) return;
  const cfg = getApiConfig();
  const prev = cfg.ignoredAccounts || [];
  const wasIgnored = prev.includes(stableId);
  const next = wasIgnored ? prev.filter((id) => id !== stableId) : [...prev, stableId];
  state.prefs.apiConfig = {
    ...cfg,
    ignoredAccounts: next,
  };
  savePrefs(state.prefs);
  rebuild();
  const label = displayName ? ` (${displayName})` : "";
  if (wasIgnored) {
    toast(
      hasLocalSource
        ? `Compte réactivé${label}`
        : `Compte réactivé${label} · lancez « Synchroniser » pour importer ses opérations`
    );
  } else {
    toast(`Compte ignoré dans les calculs et synchronisations${label}`);
  }
}

function isApiConfigured() {
  const cfg = getApiConfig();
  return Boolean(cfg.workerUrl && cfg.token);
}

function getActiveSources() {
  const mode = getDataMode();
  const ignoredApi = new Set(getApiConfig().ignoredAccounts);
  const ignoredCsv = new Set(getIgnoredCsvSources());
  const isActiveApi = (s) => s.kind === "api" && (s.isManual || !ignoredApi.has(s.stableId));
  const isActiveCsv = (s) => s.kind !== "api" && (s.isManual || !ignoredCsv.has(s.id));

  if (mode === "mixed") {
    return state.sources.filter((s) => isActiveApi(s) || isActiveCsv(s));
  }
  if (mode === "api") {
    return state.sources.filter(isActiveApi);
  }
  return state.sources.filter(isActiveCsv);
}

function getManualSourceId() {
  return getDataMode() === "api" ? "manual-entries-api" : "manual-entries";
}

function getScopedTxs() {
  return state.selectedAccount === "ALL"
    ? state.dataset.txs
    : state.dataset.txs.filter((t) => t.account === state.selectedAccount);
}

function getScopedPendingTxs() {
  return state.selectedAccount === "ALL"
    ? state.pendingTxs
    : state.pendingTxs.filter((t) => t.account === state.selectedAccount);
}

function setDataMode(mode) {
  const next = mode === "api" ? "api" : mode === "mixed" ? "mixed" : "csv";
  if (getDataMode() === next) return;
  state.prefs.dataMode = next;
  savePrefs(state.prefs);
  state._userPickedAll = false;
  state.selectedAccount = "ALL";
  state.categoryFilter = "ALL";
  state.batchMode = false;
  state.batchSelected.clear();
  rebuild();
  if ((next === "api" || next === "mixed") && isApiConfigured()) {
    refreshApiConnections(true);
  }
  toast(
    next === "mixed"
      ? "Mode Mixte (CSV + API) activé"
      : next === "api"
      ? "Mode API activé"
      : "Mode CSV activé"
  );
}

function getAllKnownAccounts() {
  return Array.from(
    new Set([
      "Compte principal",
      "Compte courant",
      "Compte joint",
      "Carte différée",
      "Espèces",
      ...(state.dataset.allAccounts || []),
      ...(state.prefs.accounts || []),
    ])
  );
}

function getManagedAccounts() {
  const fromSources = getActiveSources().map((s) => s.account).filter(Boolean);
  const list = Array.from(
    new Set([
      ...(state.dataset.allAccounts || []),
      ...fromSources,
      ...(state.prefs.accounts || []),
    ])
  );
  if (!list.length) list.push("Compte principal");
  return list.sort((a, b) => a.localeCompare(b, "fr"));
}

function getActiveAccountNames() {
  const names = new Set(state.dataset.allAccounts || []);
  const mode = getDataMode();
  if (mode === "api" || mode === "mixed") {
    for (const src of getActiveSources()) {
      if (src.kind === "api" && !src.isManual && src.account) {
        names.add(src.account);
      }
    }
  }
  for (const sub of state.dataset.subscriptions || []) {
    if (sub.active && sub.account) names.add(sub.account);
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b, "fr"));
}

function getCalendarSelectableAccounts(currentAccount = "") {
  const names = new Set([
    ...getActiveAccountNames(),
    ...getManagedAccounts(),
  ]);
  const mode = getDataMode();
  if ((mode === "api" || mode === "mixed") && Array.isArray(state.apiConnections)) {
    const cfg = getApiConfig();
    const customNames = cfg.accountNames || {};
    const ignoredSet = new Set(cfg.ignoredAccounts || []);
    const baseNameCounts = new Map();
    for (const c of state.apiConnections) {
      for (const a of c.accounts || []) {
        const baseKey = buildDefaultApiAccountName({
          bankName: c.aspspName,
          accountName: a.name,
        }).toLowerCase();
        baseNameCounts.set(baseKey, (baseNameCounts.get(baseKey) || 0) + 1);
      }
    }
    for (const c of state.apiConnections) {
      for (const a of c.accounts || []) {
        const stId = a.stableId || a.uid || "";
        if (stId && ignoredSet.has(stId)) continue;
        const baseKey = buildDefaultApiAccountName({
          bankName: c.aspspName,
          accountName: a.name,
        }).toLowerCase();
        const label =
          (stId && customNames[stId]) ||
          buildDefaultApiAccountName(
            {
              bankName: c.aspspName,
              accountName: a.name,
              ibanMasked: a.ibanMasked,
              stableId: stId,
            },
            { disambiguate: (baseNameCounts.get(baseKey) || 0) > 1 }
          );
        if (label) names.add(label);
      }
    }
  }
  if (currentAccount) names.add(currentAccount);
  if (!names.size) names.add("Compte principal");
  return Array.from(names).sort((a, b) => a.localeCompare(b, "fr"));
}

function remapSubAccounts(fromName, toName) {
  if (!fromName || !toName || fromName === toName) return;
  const subAccounts = state.prefs.subAccounts;
  if (!subAccounts || typeof subAccounts !== "object") return;
  for (const [norm, acc] of Object.entries(subAccounts)) {
    if (acc === fromName) subAccounts[norm] = toName;
  }
}

function addManagedAccount(rawName) {
  const name = String(rawName || "").trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Saisissez un nom de compte." };
  const key = canonicalCatKey(name);
  const existing = getManagedAccounts();
  const dup = existing.find((a) => canonicalCatKey(a) === key);
  if (dup) return { ok: false, error: `Le compte « ${dup} » existe déjà.` };
  state.prefs.accounts = Array.from(new Set([...(state.prefs.accounts || []), name]));
  savePrefs(state.prefs);
  return { ok: true, name };
}

async function renameManagedAccount(oldName, rawNewName) {
  const newName = String(rawNewName || "").trim().replace(/\s+/g, " ");
  if (!newName) return { ok: false, error: "Saisissez un nom de compte." };
  if (newName === oldName) return { ok: true, name: newName, unchanged: true };
  const key = canonicalCatKey(newName);
  const dup = getManagedAccounts().find((a) => a !== oldName && canonicalCatKey(a) === key);
  if (dup) return { ok: false, error: `Le compte « ${dup} » existe déjà.` };

  state.prefs.accounts = (state.prefs.accounts || []).map((a) => (a === oldName ? newName : a));
  if (!state.prefs.accounts.includes(newName)) state.prefs.accounts.push(newName);
  if (state.prefs.defaultImportAccount === oldName) state.prefs.defaultImportAccount = newName;
  if (state.selectedAccount === oldName) state.selectedAccount = newName;
  remapSubAccounts(oldName, newName);

  for (const s of getActiveSources()) {
    let changed = false;
    if ((s.account || "Compte principal") === oldName) {
      s.account = newName;
      changed = true;
      if (s.kind === "api" && s.stableId) {
        state.prefs.apiConfig = state.prefs.apiConfig || {};
        state.prefs.apiConfig.accountNames = state.prefs.apiConfig.accountNames || {};
        state.prefs.apiConfig.accountNames[s.stableId] = newName;
      }
    }
    if (Array.isArray(s.rows)) {
      for (const r of s.rows) {
        if (r.account === oldName) {
          r.account = newName;
          changed = true;
        }
      }
    }
    if (changed) await saveSource(s);
  }
  savePrefs(state.prefs);
  state.sources = await getAllSources();
  return { ok: true, name: newName };
}

async function deleteManagedAccount(accName, targetAcc) {
  const fallback = targetAcc && targetAcc !== accName ? targetAcc : "Compte principal";
  const prevPrefs = clonePrefs();
  const prevSources = JSON.parse(JSON.stringify(state.sources));

  state.prefs.accounts = (state.prefs.accounts || []).filter((a) => a !== accName);
  if (state.prefs.defaultImportAccount === accName) state.prefs.defaultImportAccount = fallback;
  if (state.selectedAccount === accName) state.selectedAccount = "ALL";
  remapSubAccounts(accName, fallback);

  for (const s of getActiveSources()) {
    let changed = false;
    if ((s.account || "Compte principal") === accName) {
      s.account = fallback;
      changed = true;
      if (s.kind === "api" && s.stableId) {
        state.prefs.apiConfig = state.prefs.apiConfig || {};
        state.prefs.apiConfig.accountNames = state.prefs.apiConfig.accountNames || {};
        state.prefs.apiConfig.accountNames[s.stableId] = fallback;
      }
    }
    if (Array.isArray(s.rows)) {
      for (const r of s.rows) {
        if (r.account === accName) {
          r.account = fallback;
          changed = true;
        }
      }
    }
    if (changed) await saveSource(s);
  }
  savePrefs(state.prefs);
  state.sources = await getAllSources();
  return { ok: true, prevPrefs, prevSources };
}

function getTransactionSearchResult() {
  return searchTransactionsWithFallback(state.dataset.txs, {
    selectedAccount: state.selectedAccount,
    selectedMonth: state.selectedMonth,
    flowFilter: state.flowFilter,
    categoryFilter: state.categoryFilter,
    searchQuery: state.searchQuery,
    sort: state.txSort || "date_desc",
  });
}

function getFilteredTransactions(respectTabFilters = true) {
  if (!respectTabFilters) {
    const base = getScopedTxs();
    return state.selectedMonth === "ALL"
      ? [...base]
      : base.filter((t) => t.month === state.selectedMonth);
  }
  return getTransactionSearchResult().pool;
}

function exportTransactionsCSV(pool) {
  if (!pool.length) {
    toast("Aucune opération à exporter");
    return;
  }
  const header = "Date;Libellé;Catégorie;Montant;Tags;Source";
  const lines = pool.map(
    (t) =>
      `${t.date};"${t.label.replace(/"/g, '""')}";"${t.category.replace(/"/g, '""')}";${t.amount
        .toFixed(2)
        .replace(".", ",")};"${(t.tags || []).join(", ").replace(/"/g, '""')}";"${(t.sourceName || "").replace(/"/g, '""')}"`
  );
  const csv = "\uFEFF" + [header, ...lines].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const suffix = state.selectedMonth === "ALL" ? new Date().toISOString().slice(0, 10) : state.selectedMonth;
  a.download = `mbongo_operations_${suffix}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(`${pool.length} opération${pool.length > 1 ? "s" : ""} exportée${pool.length > 1 ? "s" : ""}`);
}

function exportSubscriptionsCSV() {
  const subs = state.dataset.subscriptions || [];
  if (!subs.length) {
    toast("Aucun abonnement à exporter");
    return;
  }
  const header = "Libellé;Catégorie;Cadence;Montant;Coût mensuel;Coût annuel;Statut;Prochaine échéance";
  const lines = subs.map(
    (s) =>
      `"${s.label.replace(/"/g, '""')}";"${s.category.replace(/"/g, '""')}";"${s.cadence || "Mensuelle"}";${s.amount
        .toFixed(2)
        .replace(".", ",")};${(s.monthlyCost ?? s.amount).toFixed(2).replace(".", ",")};${(
        s.annualCost ?? s.amount * 12
      )
        .toFixed(2)
        .replace(".", ",")};"${s.active ? "Actif" : "Terminé"}";${s.active ? s.nextDate : ""}`
  );
  const csv = "\uFEFF" + [header, ...lines].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `mbongo_abonnements_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(`${subs.length} abonnement${subs.length > 1 ? "s" : ""} exporté${subs.length > 1 ? "s" : ""}`);
}

function exportSummaryPDF() {
  if (!state.dataset.txs.length) {
    toast("Aucune donnée à exporter");
    return;
  }
  const isPriv = !!state.prefs.private;
  const s = computeSummary(state.dataset.txs, state.selectedMonth, state.prefs);
  const budgets = state.prefs.budgets || {};
  const activeSubs = state.dataset.subscriptions.filter((x) => x.active);
  const periodLabel = state.selectedMonth === "ALL" ? "Toutes les périodes" : fmtMonthLabel(state.selectedMonth);
  const today = new Date().toLocaleDateString("fr-FR");

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Mbongo — Rapport ${esc(periodLabel)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #111113; margin: 24px; font-size: 13px; line-height: 1.45; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #52525b; margin: 22px 0 8px; }
    .meta { color: #71717a; font-size: 12px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
    .card { border: 1px solid #e4e4e7; border-radius: 10px; padding: 10px 12px; }
    .card-lbl { font-size: 11px; color: #71717a; text-transform: uppercase; letter-spacing: 0.05em; }
    .card-val { font-size: 17px; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums; }
    .ok { color: #16a34a; }
    .bad { color: #dc2626; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th, td { padding: 7px 8px; border-bottom: 1px solid #e4e4e7; text-align: left; }
    th { font-size: 11px; text-transform: uppercase; color: #71717a; letter-spacing: 0.04em; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    @media print { body { margin: 12mm; } }
  </style>
</head>
<body>
  <h1>Mbongo — Rapport de synthèse</h1>
  <div class="meta">Période : ${esc(periodLabel)} · Généré le ${esc(today)}${isPriv ? " · Mode confidentiel" : ""}</div>

  <div class="grid">
    <div class="card">
      <div class="card-lbl">Reste à vivre</div>
      <div class="card-val ${s.remainingToLive >= 0 ? "ok" : "bad"}">${esc(fmtAmount(s.remainingToLive, isPriv, true))}</div>
    </div>
    <div class="card">
      <div class="card-lbl">Revenus</div>
      <div class="card-val ok">${esc(fmtAmount(s.totalInc, isPriv))}</div>
    </div>
    <div class="card">
      <div class="card-lbl">Dépenses</div>
      <div class="card-val">${esc(fmtAmount(s.totalExp, isPriv))}</div>
    </div>
    <div class="card">
      <div class="card-lbl">Solde${s.savingsRate !== null ? ` (${s.savingsRate.toFixed(0)} %)` : ""}</div>
      <div class="card-val ${s.balance >= 0 ? "ok" : "bad"}">${esc(fmtAmount(s.balance, isPriv, true))}</div>
    </div>
  </div>

  <h2>Répartition par catégorie</h2>
  <table>
    <thead>
      <tr><th>Catégorie</th><th class="num">Part</th><th class="num">Montant</th><th class="num">Budget</th></tr>
    </thead>
    <tbody>
      ${s.categories
        .map((c) => {
          const b = Number(budgets[c.name] || 0);
          return `<tr>
            <td>${esc(c.name)}</td>
            <td class="num">${c.pct.toFixed(0)} %</td>
            <td class="num">${esc(fmtAmount(c.total, isPriv))}</td>
            <td class="num">${b > 0 ? esc(fmtAmount(b, isPriv)) : "—"}</td>
          </tr>`;
        })
        .join("")}
    </tbody>
  </table>

  ${
    activeSubs.length
      ? `<h2>Abonnements actifs (${activeSubs.length})</h2>
        <table>
          <thead>
            <tr><th>Libellé</th><th>Catégorie</th><th>Cadence</th><th class="num">Montant</th><th class="num">Coût annuel</th></tr>
          </thead>
          <tbody>
            ${activeSubs
              .map(
                (sub) => `<tr>
                  <td>${esc(sub.label)}</td>
                  <td>${esc(sub.category)}</td>
                  <td>${esc(sub.cadence || "Mensuelle")}</td>
                  <td class="num">${esc(fmtAmount(sub.amount, isPriv))}</td>
                  <td class="num">${esc(fmtAmount(sub.annualCost ?? sub.amount * 12, isPriv))}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>`
      : ""
  }
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow.document;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      setTimeout(() => iframe.remove(), 1500);
    }
  }, 150);
}

function openExportModal() {
  const periodLabel = state.selectedMonth === "ALL" ? "Tout" : fmtMonthLabel(state.selectedMonth);
  const txPool = getFilteredTransactions(state.tab === "txs");
  const subCount = state.dataset.subscriptions.length;
  const srcCount = getActiveSources().length;
  const exportMode = getDataMode();
  const modeLabel = exportMode === "api" ? "compte(s) API" : exportMode === "mixed" ? "source(s) mixtes" : "CSV";

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <h2>Exporter</h2>
        <small>Période active : ${esc(periodLabel)}</small>
      </div>
      <button class="btn btn-ghost" id="export-modal-close" style="padding:4px 8px;">Fermer</button>
    </div>

    <div class="lr-list">
      <button type="button" class="item" id="exp-opt-tx-csv" style="text-align:left;width:100%;">
        <div class="item-left">
          <span class="item-icon">${ICONS.list}</span>
          <div style="min-width:0;">
            <div class="item-title">Opérations (.csv)</div>
            <small class="tnum">${txPool.length} opération${txPool.length > 1 ? "s" : ""} · ${
              state.tab === "txs" ? "sélection actuelle" : esc(periodLabel)
            }</small>
          </div>
        </div>
        <small style="font-weight:600;">CSV</small>
      </button>

      <button type="button" class="item" id="exp-opt-pdf" style="text-align:left;width:100%;">
        <div class="item-left">
          <span class="item-icon">${ICONS.home}</span>
          <div style="min-width:0;">
            <div class="item-title">Rapport de synthèse (PDF)</div>
            <small>KPIs, catégories, budgets et abonnements</small>
          </div>
        </div>
        <small style="font-weight:600;">PDF</small>
      </button>

      <button type="button" class="item" id="exp-opt-subs-csv" style="text-align:left;width:100%;">
        <div class="item-left">
          <span class="item-icon">${ICONS.repeat}</span>
          <div style="min-width:0;">
            <div class="item-title">Abonnements (.csv)</div>
            <small class="tnum">${subCount} abonnement${subCount > 1 ? "s" : ""} détecté${subCount > 1 ? "s" : ""}</small>
          </div>
        </div>
        <small style="font-weight:600;">CSV</small>
      </button>

      <button type="button" class="item" id="exp-opt-json" style="text-align:left;width:100%;">
        <div class="item-left">
          <span class="item-icon">${ICONS.download}</span>
          <div style="min-width:0;">
            <div class="item-title">Sauvegarde complète (.json)</div>
            <small class="tnum">${srcCount} ${modeLabel} · catégories, règles et budgets</small>
          </div>
        </div>
        <small style="font-weight:600;">JSON</small>
      </button>
    </div>
  `;

  openModal();

  document.getElementById("export-modal-close").onclick = closeModal;
  document.getElementById("exp-opt-tx-csv").onclick = () => {
    closeModal();
    exportTransactionsCSV(txPool);
  };
  document.getElementById("exp-opt-pdf").onclick = () => {
    closeModal();
    exportSummaryPDF();
  };
  document.getElementById("exp-opt-subs-csv").onclick = () => {
    closeModal();
    exportSubscriptionsCSV();
  };
  document.getElementById("exp-opt-json").onclick = () => {
    closeModal();
    exportCurrentConfig();
  };
}

function updateInstallUI() {
  if (state.tab === "settings") {
    render();
  }
}

const state = {
  tab: "overview",
  sources: [],
  pendingTxs: [],
  prefs: loadPrefs(),
  dataset: { txs: [], subscriptions: [], allMonths: [], allAccounts: [] },
  selectedMonth: "ALL",
  selectedAccount: "ALL",
  searchQuery: "",
  flowFilter: "ALL",
  categoryFilter: "ALL",
  txSort: "date_desc",
  batchMode: false,
  batchSelected: new Set(),
  subsSubTab: "list",
  calMonth: null,
  calSelectedDate: null,
  catChartMonth: null,
  monthlyChartMonth: null,
  simInclHousing: false,
  simChecked: new Set(),
  catMgrFlow: "exp",
  catMgrNewIcon: "",
  _catMgrIconPickerOpen: false,
  apiConnections: null,
  apiConnLoading: false,
  apiConnError: null,
  apiSyncing: false,
  apiSyncProgress: "",
  apiAccountErrors: new Map(),
  apiAccountSyncMeta: new Map(),
  _apiConfigOpen: false,
  _apiAwaitReturn: false,
  _autoSyncAttemptedAt: 0,
  _aliasesOpen: false,
  prefsSyncBusy: false,
  mixedCsvReport: new Map(),
  mixedRelaySummary: [],
};

function clonePrefs() {
  return JSON.parse(JSON.stringify(state.prefs || {}));
}

function isModalOpen() {
  return !!document.getElementById("modal-backdrop")?.classList.contains("open");
}

let _pinKeyHandler = null;
let _pinMode = null;

function isPinEnabled() {
  return !!(state.prefs.pinHash && state.prefs.pinSalt);
}

function isPinScreenOpen() {
  const el = document.getElementById("pin-screen");
  return !!(el && !el.hidden);
}

async function hashPin(pin, salt) {
  const input = `${salt}:${pin}:mbongo-pin-v1`;
  if (window.crypto && window.crypto.subtle) {
    const bytes = new TextEncoder().encode(input);
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function makePinSalt() {
  const arr = new Uint8Array(12);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function closePinScreen() {
  const el = document.getElementById("pin-screen");
  if (el) {
    el.hidden = true;
    el.innerHTML = "";
  }
  if (_pinKeyHandler) {
    window.removeEventListener("keydown", _pinKeyHandler);
    _pinKeyHandler = null;
  }
  _pinMode = null;
  if (!isModalOpen()) {
    document.documentElement.classList.remove("modal-open");
    document.body.classList.remove("modal-open");
  }
}

function openPinScreen({ mode = "unlock", title, subtitle, onSuccess, onCancel } = {}) {
  const el = document.getElementById("pin-screen");
  if (!el) return;

  _pinMode = mode;
  let step = 1;
  let firstPin = "";
  let buffer = "";
  let busy = false;
  const cancellable = mode !== "unlock";

  const getHeaderCopy = () => {
    if (mode === "setup") {
      return step === 1
        ? { t: title || "Créer un code PIN", s: subtitle || "Choisissez 4 chiffres" }
        : { t: "Confirmer le code PIN", s: "Saisissez à nouveau les 4 chiffres" };
    }
    if (mode === "verify") {
      return { t: title || "Code PIN actuel", s: subtitle || "Confirmez votre identité" };
    }
    return { t: title || "Mbongo", s: subtitle || "Entrez votre code PIN" };
  };

  const renderPinUI = () => {
    const copy = getHeaderCopy();
    const isLight =
      state.prefs.theme === "light" ||
      ((!state.prefs.theme || state.prefs.theme === "auto") &&
        window.matchMedia("(prefers-color-scheme: light)").matches);
    const pinLogoSrc = isLight ? "./icons/logo-black-96x96.png" : "./icons/logo-white-96x96.png";
    el.innerHTML = `
      <div class="lr-pin-box">
        <div class="lr-pin-header">
          <span class="lr-logo" style="width:48px;height:48px;border-radius:14px;">
            <img src="${pinLogoSrc}" alt="" width="28" height="28" style="display:block;object-fit:contain;" />
          </span>
          <div class="lr-pin-title">${esc(copy.t)}</div>
          <small id="pin-sub">${esc(copy.s)}</small>
        </div>

        <div class="lr-pin-dots" id="pin-dots" aria-live="polite">
          ${[0, 1, 2, 3]
            .map((i) => `<span class="lr-pin-dot ${i < buffer.length ? "filled" : ""}"></span>`)
            .join("")}
        </div>

        <div class="lr-pin-pad">
          ${["1", "2", "3", "4", "5", "6", "7", "8", "9"]
            .map((d) => `<button type="button" class="lr-pin-key" data-pin-digit="${d}">${d}</button>`)
            .join("")}
          ${
            cancellable
              ? `<button type="button" class="lr-pin-key ghost" id="pin-cancel">Annuler</button>`
              : `<div></div>`
          }
          <button type="button" class="lr-pin-key" data-pin-digit="0">0</button>
          <button type="button" class="lr-pin-key ghost" id="pin-back" aria-label="Effacer">${ICONS.backspace}</button>
        </div>

        ${
          mode === "unlock"
            ? `<button type="button" class="btn btn-ghost" id="pin-forgot" style="font-size:0.82rem;margin-top:4px;">Code oublié ?</button>`
            : ""
        }
      </div>
    `;

    el.querySelectorAll("[data-pin-digit]").forEach((btn) => {
      btn.onclick = () => pushDigit(btn.dataset.pinDigit);
    });
    const backBtn = document.getElementById("pin-back");
    if (backBtn) backBtn.onclick = popDigit;
    const cancelBtn = document.getElementById("pin-cancel");
    if (cancelBtn) {
      cancelBtn.onclick = () => {
        closePinScreen();
        if (onCancel) onCancel();
      };
    }
    const forgotBtn = document.getElementById("pin-forgot");
    if (forgotBtn) {
      forgotBtn.onclick = async () => {
        const ok = window.confirm(
          "Réinitialiser le code PIN effacera toutes les données locales pour protéger votre confidentialité. Continuer ?"
        );
        if (!ok) return;
        await clearAllSources();
        state.sources = [];
        state.pendingTxs = [];
        state.apiConnections = null;
        delete state.prefs.pinHash;
        delete state.prefs.pinSalt;
        savePrefs(state.prefs);
        closePinScreen();
        rebuild();
        toast("Application réinitialisée");
      };
    }
  };

  const updateDots = () => {
    const dots = el.querySelectorAll(".lr-pin-dot");
    dots.forEach((d, i) => d.classList.toggle("filled", i < buffer.length));
  };

  const triggerError = (errMsg) => {
    busy = true;
    const dotsWrap = document.getElementById("pin-dots");
    const subEl = document.getElementById("pin-sub");
    if (subEl && errMsg) {
      subEl.textContent = errMsg;
      subEl.classList.add("bad");
    }
    if (dotsWrap) {
      dotsWrap.classList.add("error", "shake");
    }
    if (navigator.vibrate) navigator.vibrate([40, 40, 40]);
    setTimeout(() => {
      buffer = "";
      busy = false;
      if (dotsWrap) dotsWrap.classList.remove("error", "shake");
      if (subEl) {
        subEl.classList.remove("bad");
        subEl.textContent = getHeaderCopy().s;
      }
      updateDots();
    }, 480);
  };

  const handleComplete = async () => {
    busy = true;
    if (mode === "setup") {
      if (step === 1) {
        firstPin = buffer;
        buffer = "";
        step = 2;
        busy = false;
        renderPinUI();
        return;
      }
      if (buffer !== firstPin) {
        step = 1;
        firstPin = "";
        triggerError("Les codes ne correspondent pas");
        setTimeout(() => renderPinUI(), 490);
        return;
      }
      const salt = makePinSalt();
      const hash = await hashPin(buffer, salt);
      state.prefs.pinSalt = salt;
      state.prefs.pinHash = hash;
      savePrefs(state.prefs);
      closePinScreen();
      if (onSuccess) onSuccess();
      return;
    }

    const expected = state.prefs.pinHash;
    const salt = state.prefs.pinSalt || "";
    const actual = await hashPin(buffer, salt);
    if (actual === expected) {
      closePinScreen();
      if (onSuccess) onSuccess();
    } else {
      triggerError("Code PIN incorrect");
    }
  };

  const pushDigit = (d) => {
    if (busy || buffer.length >= 4) return;
    buffer += d;
    updateDots();
    if (buffer.length === 4) {
      setTimeout(handleComplete, 90);
    }
  };

  const popDigit = () => {
    if (busy || !buffer.length) return;
    buffer = buffer.slice(0, -1);
    updateDots();
  };

  if (_pinKeyHandler) window.removeEventListener("keydown", _pinKeyHandler);
  _pinKeyHandler = (e) => {
    if (el.hidden) return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      pushDigit(e.key);
    } else if (e.key === "Backspace") {
      e.preventDefault();
      popDigit();
    } else if (e.key === "Escape" && cancellable) {
      e.preventDefault();
      closePinScreen();
      if (onCancel) onCancel();
    }
  };
  window.addEventListener("keydown", _pinKeyHandler);

  el.hidden = false;
  document.documentElement.classList.add("modal-open");
  document.body.classList.add("modal-open");
  renderPinUI();
  if (cancellable) ensureBackTrap();
}

function hasActiveMode() {
  if (isPinScreenOpen() && _pinMode !== "unlock") return true;
  if (isModalOpen()) return true;
  if (state.batchMode) return true;
  if (state.tab === "txs" && (state.categoryFilter !== "ALL" || state.searchQuery || state.flowFilter !== "ALL")) {
    return true;
  }
  if (state.tab === "subs" && (state.calSelectedDate || state.subsSubTab !== "list")) {
    return true;
  }
  if (state.tab !== "overview") return true;
  return false;
}

function ensureBackTrap() {
  if (hasActiveMode() && !window.history.state?.mbongoTrap) {
    try {
      window.history.pushState({ mbongoTrap: true }, "");
    } catch {
      // ignore restricted history environments
    }
  }
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function openModal() {
  document.getElementById("modal-backdrop").classList.add("open");
  document.documentElement.classList.add("modal-open");
  document.body.classList.add("modal-open");
  ensureBackTrap();
}

function closeModal() {
  document.getElementById("modal-backdrop").classList.remove("open");
  document.documentElement.classList.remove("modal-open");
  document.body.classList.remove("modal-open");
}

function toast(msg, undoFn = null) {
  const el = document.getElementById("toast");
  clearTimeout(toast._t);
  if (typeof undoFn === "function") {
    el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="lr-toast-undo" id="toast-undo-btn">Annuler</button>`;
    const undoBtn = document.getElementById("toast-undo-btn");
    if (undoBtn) {
      undoBtn.onclick = async () => {
        clearTimeout(toast._t);
        el.classList.remove("show");
        await undoFn();
        toast("Action annulée");
      };
    }
  } else {
    el.textContent = msg;
  }
  el.classList.add("show");
  toast._t = setTimeout(() => el.classList.remove("show"), undoFn ? 5200 : 2600);
}

function applyThemeAttr() {
  const t = state.prefs.theme || "auto";
  if (t === "light" || t === "dark") {
    document.documentElement.setAttribute("data-theme", t);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
  const isLight = t === "light" || (t === "auto" && window.matchMedia("(prefers-color-scheme: light)").matches);
  const fav = document.getElementById("app-favicon");
  if (fav) {
    fav.href = isLight ? "./icons/icon-light-48x48.png" : "./icons/icon-dark-48x48.png";
  }
  const headerLogo = document.getElementById("app-header-logo");
  if (headerLogo) {
    headerLogo.src = isLight ? "./icons/logo-black-96x96.png" : "./icons/logo-white-96x96.png";
  }
  const metaTheme = document.getElementById("meta-theme-color");
  if (metaTheme) {
    metaTheme.setAttribute("content", isLight ? "#f6f6f7" : "#0e0e10");
  }
}

function updateHeader() {
  const mode = getDataMode();
  const activeSources = getActiveSources();
  const n = activeSources.length;
  const dot = document.getElementById("status-dot");
  const txt = document.getElementById("status-text");
  dot.className = `lr-dot ${n > 0 ? "ok" : "bad"}`;
  if (mode === "api") {
    txt.textContent = n > 0 ? `API · ${n} compte${n > 1 ? "s" : ""}` : "API · non sync.";
  } else if (mode === "mixed") {
    txt.textContent = n > 0 ? `Mixte · ${n} source${n > 1 ? "s" : ""}` : "Mixte · vide";
  } else {
    txt.textContent = n > 0 ? `CSV · ${n} source${n > 1 ? "s" : ""}` : "Aucune donnée";
  }

  const syncBtn = document.getElementById("btn-sync-api");
  if (syncBtn) {
    const showSync = (mode === "api" || mode === "mixed") && isApiConfigured();
    syncBtn.hidden = !showSync;
    if (showSync) {
      syncBtn.innerHTML = ICONS.refresh;
      syncBtn.classList.toggle("lr-spin", !!state.apiSyncing);
      syncBtn.disabled = !!state.apiSyncing;
      syncBtn.title = state.apiSyncProgress || "Synchroniser les banques";
    }
  }

  const privBtn = document.getElementById("btn-private");
  const isPriv = !!state.prefs.private;
  privBtn.innerHTML = isPriv ? ICONS.eyeOff : ICONS.eye;
  privBtn.className = `btn btn-icon ${isPriv ? "btn-primary" : "btn-ghost"}`;
}

function rebuild() {
  const rawActive = getActiveSources();
  let effectiveSources = rawActive;
  if (getDataMode() === "mixed") {
    const mixed = applyMixedCsvApiCutoff(rawActive);
    effectiveSources = mixed.sources;
    state.mixedCsvReport = mixed.reportBySourceId;
    state.mixedRelaySummary = mixed.accountsWithRelay;
  } else {
    state.mixedCsvReport = new Map();
    state.mixedRelaySummary = [];
  }

  state.dataset = buildDataset(effectiveSources, state.prefs);

  const pendingList = [];
  for (const src of effectiveSources) {
    if (!Array.isArray(src.pendingRows)) continue;
    const acc = src.account || "Compte bancaire";
    for (let i = 0; i < src.pendingRows.length; i++) {
      const pr = src.pendingRows[i];
      if (!pr || !pr.date || !Number.isFinite(Number(pr.amount))) continue;
      const amt = Number(pr.amount);
      pendingList.push({
        id: pr.ref ? `pdng:${pr.ref}` : `pdng:${src.id}:${i}`,
        date: pr.date,
        label: pr.label || "Opération en attente",
        amount: amt,
        currency: pr.currency || src.currency || "EUR",
        flow: amt < 0 ? "exp" : "inc",
        account: acc,
        bankName: src.bankName || "",
        sourceId: src.id,
      });
    }
  }
  pendingList.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  state.pendingTxs = pendingList;

  const months = state.dataset.allMonths;
  if (state.selectedMonth !== "ALL" && !months.includes(state.selectedMonth)) {
    state.selectedMonth = months.length ? months[months.length - 1] : "ALL";
  } else if (state.selectedMonth === "ALL" && months.length && !state._userPickedAll) {
    state.selectedMonth = months[months.length - 1];
  }
  const accounts = getActiveAccountNames();
  if (state.selectedAccount !== "ALL" && !accounts.includes(state.selectedAccount)) {
    state.selectedAccount = "ALL";
  }
  if (state.categoryFilter !== "ALL") {
    const validCats = new Set([
      ...getCategories("exp", state.prefs, true),
      ...getCategories("inc", state.prefs, true),
      ...state.dataset.txs.map((t) => t.category),
    ]);
    if (!validCats.has(state.categoryFilter)) {
      state.categoryFilter = "ALL";
    }
  }
  if (state.batchSelected.size) {
    const validIds = new Set(state.dataset.txs.map((t) => t.id));
    for (const id of Array.from(state.batchSelected)) {
      if (!validIds.has(id)) state.batchSelected.delete(id);
    }
    if (!state.batchSelected.size) state.batchMode = false;
  }
  updateHeader();
  render();
}

async function refreshApiConnections(silent = false) {
  if (!isApiConfigured()) {
    state.apiConnections = [];
    state.apiConnError = null;
    return [];
  }
  state.apiConnLoading = true;
  state.apiConnError = null;
  if (!silent && state.tab === "settings") render();
  try {
    const res = await fetchConnections(getApiConfig());
    state.apiConnections = Array.isArray(res.connections) ? res.connections : [];
    state.apiConnLoading = false;
    if (state.tab === "settings" || (getDataMode() !== "csv" && state.tab === "overview")) {
      render();
    }
    return state.apiConnections;
  } catch (err) {
    state.apiConnLoading = false;
    state.apiConnError = err.message || "Erreur de chargement des connexions";
    if (!silent) toast(state.apiConnError);
    if (state.tab === "settings") render();
    return null;
  }
}

async function maybeRunAutoSync(conns = null) {
  if (getDataMode() === "csv" || !isApiConfigured()) return false;
  const cfg = getApiConfig();
  if (!cfg.autoSyncOnOpen || state.apiSyncing || isPinScreenOpen()) return false;
  const now = Date.now();
  if (!shouldAutoSync(cfg.lastSyncAt, now, 6)) return false;
  if (state._autoSyncAttemptedAt && now - state._autoSyncAttemptedAt < 15 * 60 * 1000) {
    return false;
  }

  let connList = Array.isArray(conns)
    ? conns
    : Array.isArray(state.apiConnections)
    ? state.apiConnections
    : null;
  if (!connList) {
    connList = await refreshApiConnections(true);
  }
  if (!Array.isArray(connList) || !connList.length) return false;

  const ignoredSet = new Set(cfg.ignoredAccounts || []);
  const hasSyncableAccount = connList.some(
    (c) => !c.expired && (c.accounts || []).some((a) => !ignoredSet.has(a.stableId || a.uid))
  );
  if (!hasSyncableAccount) return false;

  state._autoSyncAttemptedAt = Date.now();
  await runApiSync(null, { silentIfEmpty: true });
  return true;
}

async function runApiSync(targetConnectionId = null, { silentIfEmpty = false } = {}) {
  if (state.apiSyncing) return;
  if (!isApiConfigured()) {
    toast("Configurez d'abord le relais Cloudflare dans Réglages");
    state.tab = "settings";
    state._apiConfigOpen = true;
    render();
    return;
  }

  state.apiSyncing = true;
  state.apiSyncProgress = "Vérification des connexions…";
  updateHeader();
  if (state.tab === "settings") render();

  let syncedAccounts = 0;
  let newBookedTotal = 0;
  let pendingTotal = 0;
  let expiredWarning = false;
  let lastError = null;
  const failedAccounts = [];

  try {
    const cfg = getApiConfig();
    const connData = await fetchConnections(cfg);
    const conns = Array.isArray(connData.connections) ? connData.connections : [];
    state.apiConnections = conns;

    const selected = targetConnectionId
      ? conns.filter((c) => c.id === targetConnectionId)
      : conns;

    const ignoredSet = new Set(cfg.ignoredAccounts || []);
    const baseNameCounts = new Map();
    for (const c of conns) {
      for (const acc of c.accounts || []) {
        const baseKey = buildDefaultApiAccountName({
          bankName: c.aspspName,
          accountName: acc.name,
        }).toLowerCase();
        baseNameCounts.set(baseKey, (baseNameCounts.get(baseKey) || 0) + 1);
      }
    }

    const tasks = [];
    let ignoredCount = 0;
    for (const c of selected) {
      if (c.expired) {
        expiredWarning = true;
        continue;
      }
      for (const acc of c.accounts || []) {
        const stId = acc.stableId || acc.uid;
        if (stId && ignoredSet.has(stId)) {
          ignoredCount++;
          continue;
        }
        tasks.push({ conn: c, acc });
      }
    }

    if (!tasks.length) {
      if (!silentIfEmpty) {
        if (expiredWarning) {
          toast("Consentement bancaire expiré : cliquez sur Renouveler");
        } else if (ignoredCount > 0) {
          toast("Tous les comptes connectés sont ignorés. Réactivez-en au moins un dans Réglages.");
        } else {
          toast("Aucun compte bancaire connecté. Connectez une banque dans Réglages.");
        }
      }
      return;
    }

    const customNames = cfg.accountNames || {};
    for (let i = 0; i < tasks.length; i++) {
      const { conn, acc } = tasks[i];
      state.apiSyncProgress = `Synchro ${i + 1}/${tasks.length} · ${conn.aspspName}…`;
      updateHeader();
      if (state.tab === "settings") render();

      const stId = acc.stableId || acc.uid;
      const existingId = `api:${stId}`;
      const existingSource = state.sources.find((s) => s.id === existingId) || null;
      const prevCount = existingSource?.rows?.length || 0;
      const { full, dateFrom } = computeSyncDateFrom(existingSource);

      try {
        const syncRes = await syncAccountAllPages(cfg, {
          connectionId: conn.id,
          accountUid: acc.uid,
          dateFrom,
          full,
        });
        if (stId) {
          state.apiAccountErrors.delete(stId);
          state.apiAccountSyncMeta.set(stId, {
            rawCount: syncRes.rawCount || 0,
            droppedCount: syncRes.droppedCount || 0,
            bookedCount: syncRes.booked?.length || 0,
            pendingCount: syncRes.pending?.length || 0,
            effectiveStrategy: syncRes.effectiveStrategy ?? null,
            effectiveDateFrom: syncRes.effectiveDateFrom ?? null,
            at: syncRes.syncedAt || new Date().toISOString(),
          });
        }
        const customAcc = customNames[stId] || "";
        const baseLower = buildDefaultApiAccountName({
          bankName: conn.aspspName,
          accountName: acc.name,
        }).toLowerCase();
        const needsDisambig =
          !customAcc &&
          (baseNameCounts.get(baseLower) || 0) > 1 &&
          (!existingSource?.account || existingSource.account.trim().toLowerCase() === baseLower);
        const nextSource = buildApiSourceRecord(existingSource, syncRes, customAcc, {
          disambiguate: needsDisambig,
        });
        await saveSource(nextSource);
        syncedAccounts++;
        newBookedTotal += Math.max(0, nextSource.rows.length - prevCount);
        pendingTotal += nextSource.pendingRows.length;
      } catch (err) {
        const errMsg = err.message || "Erreur lors de la synchronisation";
        if (stId) {
          state.apiAccountErrors.set(stId, {
            code: err.code || "SYNC_ERROR",
            message: errMsg,
            at: new Date().toISOString(),
          });
        }
        if (err.code === "EXPIRED_SESSION" || err.status === 410) {
          expiredWarning = true;
          conn.expired = true;
          conn.status = "expired";
        } else {
          lastError = err;
          failedAccounts.push({
            bank: conn.aspspName,
            account: acc.name || "",
            message: errMsg,
          });
        }
      }
    }

    if (syncedAccounts > 0) {
      state.prefs.apiConfig = {
        ...getApiConfig(),
        lastSyncAt: new Date().toISOString(),
      };
      savePrefs(state.prefs);
    }
    state.sources = await getAllSources();
    const disambiguated = disambiguateApiSources(state.sources, getApiConfig().accountNames);
    if (disambiguated.length) {
      for (const updated of disambiguated) {
        await saveSource(updated);
      }
      state.sources = await getAllSources();
    }
    state._userPickedAll = false;
    rebuild();

    if (syncedAccounts > 0) {
      const parts = [`${syncedAccounts} compte${syncedAccounts > 1 ? "s" : ""} synchronisé${syncedAccounts > 1 ? "s" : ""}`];
      if (newBookedTotal > 0) parts.push(`+${newBookedTotal} nouvelle${newBookedTotal > 1 ? "s" : ""}`);
      if (pendingTotal > 0) parts.push(`${pendingTotal} en attente`);
      if (expiredWarning) parts.push("1 connexion expirée à renouveler");
      if (failedAccounts.length > 0) {
        parts.push(
          `${failedAccounts.length} erreur${failedAccounts.length > 1 ? "s" : ""} (${failedAccounts[0].bank} : ${failedAccounts[0].message})`
        );
      }
      toast(parts.join(" · "));
    } else if (expiredWarning) {
      toast("Consentement bancaire expiré : renouvelez la connexion dans Réglages");
    } else if (failedAccounts.length > 0) {
      toast(`${failedAccounts[0].bank} : ${failedAccounts[0].message}`);
    } else if (lastError) {
      toast(lastError.message || "Erreur lors de la synchronisation");
    }
  } catch (err) {
    toast(err.message || "Erreur de synchronisation API");
  } finally {
    state.apiSyncing = false;
    state.apiSyncProgress = "";
    updateHeader();
    render();
  }
}

function renderPendingBanner(isPriv) {
  const scopedPending = getScopedPendingTxs();
  if (!scopedPending.length) return "";
  const netPending = scopedPending.reduce((sum, t) => sum + t.amount, 0);
  const cnt = scopedPending.length;
  return `
    <button type="button" class="banner warn-ring lr-pending-banner" id="btn-open-pending">
      <div class="item-left">
        <span class="item-icon" style="border-color:rgba(245,158,11,0.35);background:rgba(245,158,11,0.12);">${ICONS.clock}</span>
        <div style="min-width:0;">
          <div class="item-title" style="color:#f59e0b;">${cnt} opération${cnt > 1 ? "s" : ""} en attente</div>
          <small>Exclues des calculs · Voir le détail</small>
        </div>
      </div>
      <div class="item-right" style="display:flex;align-items:center;gap:6px;">
        <div class="item-amount tnum warn">${esc(fmtAmount(netPending, isPriv, true))}</div>
        ${ICONS.chevron}
      </div>
    </button>
  `;
}

function openPendingModal() {
  const isPriv = !!state.prefs.private;
  const list = getScopedPendingTxs();
  const totalOut = list.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0);
  const totalIn = list.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <h2>Opérations en attente (${list.length})</h2>
        <small>Autorisations provisoires ignorées dans la synthèse, les budgets et les abonnements</small>
      </div>
      <button class="btn btn-ghost" id="pending-modal-close" type="button" style="padding:4px 8px;">Fermer</button>
    </div>

    ${
      list.length
        ? `<div class="lr-grid">
            <div class="lr-card" style="padding:12px;">
              <h2>Débits en attente</h2>
              <div class="lr-card-val tnum warn" style="font-size:1.05rem;">−${esc(fmtAmount(totalOut, isPriv))}</div>
            </div>
            <div class="lr-card" style="padding:12px;">
              <h2>Crédits en attente</h2>
              <div class="lr-card-val tnum ok" style="font-size:1.05rem;">+${esc(fmtAmount(totalIn, isPriv))}</div>
            </div>
          </div>
          <div class="lr-list" style="max-height:52vh;overflow-y:auto;">
            ${list
              .map(
                (t) => `
              <div class="opt" style="padding:10px 12px;align-items:center;">
                <div class="item-left">
                  <span class="item-icon" style="border-color:rgba(245,158,11,0.35);background:rgba(245,158,11,0.10);">${ICONS.clock}</span>
                  <div style="min-width:0;">
                    <div class="item-title">${esc(t.label)}</div>
                    <small class="tnum">${esc(t.date.split("-").reverse().join("/"))} · ${esc(t.account)}</small>
                  </div>
                </div>
                <div class="item-right">
                  <div class="item-amount tnum ${t.flow === "inc" ? "ok" : "warn"}">${esc(
                    fmtAmount(t.amount, isPriv, t.flow === "inc")
                  )}</div>
                  <span class="lr-badge warn" style="margin-top:2px;">En attente</span>
                </div>
              </div>
            `
              )
              .join("")}
          </div>`
        : `<div class="banner"><small>Aucune opération en attente actuellement.</small></div>`
    }
  `;

  openModal();
  document.getElementById("pending-modal-close").onclick = closeModal;
}

function openConnectBankModal(replaceConnectionId = null, prefillCountry = "FR") {
  if (!isApiConfigured()) {
    toast("Enregistrez d'abord l'URL et le jeton du relais Cloudflare");
    return;
  }

  let selectedCountry = prefillCountry;
  let banksList = [];
  let loading = true;
  let loadError = "";
  let query = "";

  const modal = document.getElementById("modal-content");
  const renderBody = () => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? banksList.filter(
          (b) =>
            b.name.toLowerCase().includes(q) ||
            String(b.bic || "").toLowerCase().includes(q)
        )
      : banksList;

    modal.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div>
          <h2>${replaceConnectionId ? "Renouveler la connexion" : "Connecter une banque"}</h2>
          <small>Caisse d'Épargne : pays FR (choisissez votre caisse régionale) · N26 : FR ou DE selon votre IBAN</small>
        </div>
        <button class="btn btn-ghost" id="bank-modal-close" type="button" style="padding:4px 8px;">Fermer</button>
      </div>

      <div style="display:grid;grid-template-columns:auto 1fr;gap:8px;">
        <select id="bank-country-sel" aria-label="Pays de la banque" style="width:auto;">
          ${[
            ["FR", "France (FR)"],
            ["DE", "Allemagne (DE)"],
            ["BE", "Belgique (BE)"],
            ["ES", "Espagne (ES)"],
            ["IT", "Italie (IT)"],
            ["LU", "Luxembourg (LU)"],
            ["NL", "Pays-Bas (NL)"],
          ]
            .map(
              ([code, label]) =>
                `<option value="${code}" ${code === selectedCountry ? "selected" : ""}>${label}</option>`
            )
            .join("")}
        </select>
        <input type="search" id="bank-search-input" placeholder="Rechercher (Caisse d'Epargne, N26…)" value="${esc(query)}" />
      </div>

      ${
        loading
          ? `<div class="banner"><small>Chargement des banques (${esc(selectedCountry)})…</small></div>`
          : loadError
          ? `<div class="banner bad-ring"><small class="bad">${esc(loadError)}</small></div>`
          : filtered.length === 0
          ? `<div class="banner"><small>Aucune banque trouvée pour « ${esc(query)} ».</small></div>`
          : `<div class="lr-cat-list" style="max-height:46vh;">
              ${filtered
                .slice(0, 80)
                .map(
                  (b, idx) => `
                <button type="button" class="lr-cat-opt" data-pick-bank-idx="${idx}">
                  <div style="min-width:0;display:flex;flex-direction:column;gap:2px;">
                    <span style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(b.name)}</span>
                    <small>${esc(b.country)}${b.maxConsentValidity ? ` · consentement ${Math.round(b.maxConsentValidity / 86400)} j` : ""}</small>
                  </div>
                  ${ICONS.link}
                </button>
              `
                )
                .join("")}
            </div>`
      }
      <small style="text-align:center;">En mode gratuit Enable Banking, assurez-vous d'avoir lié vos comptes perso dans leur Control Panel.</small>
    `;

    document.getElementById("bank-modal-close").onclick = closeModal;
    const countrySel = document.getElementById("bank-country-sel");
    if (countrySel) {
      countrySel.onchange = (e) => {
        selectedCountry = e.target.value;
        loadBanksList();
      };
    }
    const searchEl = document.getElementById("bank-search-input");
    if (searchEl) {
      searchEl.oninput = (e) => {
        query = e.target.value;
        const pos = e.target.selectionStart;
        renderBody();
        const again = document.getElementById("bank-search-input");
        if (again) {
          again.focus();
          again.setSelectionRange(pos, pos);
        }
      };
    }

    modal.querySelectorAll("[data-pick-bank-idx]").forEach((btn) => {
      btn.onclick = async () => {
        const picked = filtered[Number(btn.dataset.pickBankIdx)];
        if (!picked) return;
        btn.disabled = true;
        try {
          const psuType = Array.isArray(picked.psuTypes) && picked.psuTypes.includes("personal")
            ? "personal"
            : picked.psuTypes?.[0] || "personal";
          const res = await startBankConnect(getApiConfig(), {
            aspspName: picked.name,
            country: picked.country || selectedCountry,
            psuType,
            replaceConnectionId,
            maxConsentValidity: picked.maxConsentValidity,
          });
          if (!res.authUrl) throw new Error("Lien d'autorisation absent");
          state._apiAwaitReturn = true;
          closeModal();
          const win = window.open(res.authUrl, "_blank", "noopener");
          if (!win) {
            window.location.href = res.authUrl;
          } else {
            toast(`Finalisez l'autorisation chez ${picked.name}, puis revenez ici`);
          }
        } catch (err) {
          btn.disabled = false;
          toast(err.message || "Impossible de démarrer la connexion");
        }
      };
    });
  };

  const loadBanksList = async () => {
    loading = true;
    loadError = "";
    renderBody();
    try {
      const res = await fetchBanks(getApiConfig(), selectedCountry);
      banksList = Array.isArray(res.banks) ? res.banks : [];
      loading = false;
    } catch (err) {
      loading = false;
      loadError = err.message || "Erreur de chargement des banques";
    }
    renderBody();
  };

  openModal();
  loadBanksList();
}

async function handleFiles(fileList) {
  let added = 0;
  const importAcc = state.prefs.defaultImportAccount || "Compte principal";
  for (const file of fileList) {
    try {
      const buf = await file.arrayBuffer();
      const id = await hashBuffer(buf);
      const { rows } = parseBankCSV(buf, file.name);
      await saveSource({
        id,
        kind: "csv",
        name: file.name,
        account: importAcc,
        importedAt: new Date().toISOString(),
        rows,
      });
      added++;
    } catch (err) {
      if (err.needsMapping && err.headers?.length >= 2) {
        const buf = await file.arrayBuffer();
        const id = await hashBuffer(buf);
        openMappingModal(buf, id, file.name, err.headers, err.guess);
      } else {
        toast(err.message || `Erreur sur ${file.name}`);
      }
    }
  }
  if (added > 0) {
    state.sources = await getAllSources();
    state._userPickedAll = false;
    rebuild();
    toast(
      getDataMode() === "api"
        ? `${added} CSV importé${added > 1 ? "s" : ""} (visible en Mode CSV ou Mixte)`
        : `${added} fichier${added > 1 ? "s" : ""} importé${added > 1 ? "s" : ""} (${importAcc})`
    );
  }
}

function openMappingModal(buffer, id, fileName, headers, guess) {
  const opts = headers.map((h, i) => `<option value="${i}">${esc(h || `Colonne ${i + 1}`)}</option>`).join("");
  const optNone = `<option value="-1">(aucune)</option>${opts}`;

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div>
      <h2>Associer les colonnes</h2>
      <div style="font-weight:700;margin-top:4px;">${esc(fileName)}</div>
      <small>Choisissez les colonnes de votre relevé bancaire.</small>
    </div>
    <div>
      <small>Colonne Date</small>
      <select id="map-date">${opts}</select>
    </div>
    <div>
      <small>Colonne Libellé</small>
      <select id="map-label">${opts}</select>
    </div>
    <div>
      <small>Colonne Montant (si unique)</small>
      <select id="map-amount">${optNone}</select>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <div>
        <small>Débit (sinon)</small>
        <select id="map-debit">${optNone}</select>
      </div>
      <div>
        <small>Crédit (sinon)</small>
        <select id="map-credit">${optNone}</select>
      </div>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="map-cancel">Annuler</button>
      <button class="btn btn-primary" id="map-import">Importer</button>
    </div>
  `;

  document.getElementById("map-date").value = String(guess.dateIdx ?? 0);
  document.getElementById("map-label").value = String(guess.labelIdx ?? 1);
  document.getElementById("map-amount").value = String(guess.amountIdx ?? -1);
  document.getElementById("map-debit").value = String(guess.debitIdx ?? -1);
  document.getElementById("map-credit").value = String(guess.creditIdx ?? -1);

  openModal();

  document.getElementById("map-cancel").onclick = closeModal;
  document.getElementById("map-import").onclick = async () => {
    const amountIdx = Number(document.getElementById("map-amount").value);
    const debitIdx = Number(document.getElementById("map-debit").value);
    const creditIdx = Number(document.getElementById("map-credit").value);
    const custom = {
      dateIdx: Number(document.getElementById("map-date").value),
      labelIdx: Number(document.getElementById("map-label").value),
      amountIdx,
      debitIdx,
      creditIdx,
      bankCatIdx: guess.bankCatIdx ?? -1,
      refIdx: guess.refIdx ?? -1,
      split: amountIdx < 0 && (debitIdx >= 0 || creditIdx >= 0),
    };
    try {
      const { rows } = parseBankCSV(buffer, fileName, custom);
      const importAcc = state.prefs.defaultImportAccount || "Compte principal";
      await saveSource({ id, kind: "csv", name: fileName, account: importAcc, importedAt: new Date().toISOString(), rows });
      closeModal();
      state.sources = await getAllSources();
      state._userPickedAll = false;
      rebuild();
      toast(`${fileName} importé (${rows.length} opérations)`);
    } catch (err) {
      toast(err.message || "Colonnes invalides");
    }
  };
}

function renderPeriodBar() {
  const months = state.dataset.allMonths;
  if (!months.length) return "";
  const recent = months.slice(-6).reverse();
  return `
    <div class="lr-period-bar" id="period-bar">
      ${recent
        .map(
          (m) =>
            `<button class="lr-chip ${state.selectedMonth === m ? "active" : ""}" data-month="${m}">${esc(
              fmtMonthLabel(m)
            )}</button>`
        )
        .join("")}
      <button class="lr-chip ${state.selectedMonth === "ALL" ? "active" : ""}" data-month="ALL">Tout</button>
    </div>
  `;
}

function renderAccountBar() {
  const accounts = getActiveAccountNames();
  if (accounts.length <= 1) return "";
  return `
    <div class="lr-period-bar" id="account-bar" style="margin-top:-16px;">
      <button class="lr-chip ${state.selectedAccount === "ALL" ? "active" : ""}" data-account="ALL">Tous les comptes</button>
      ${accounts
        .map(
          (acc) =>
            `<button class="lr-chip ${state.selectedAccount === acc ? "active" : ""}" data-account="${esc(acc)}">${esc(
              acc
            )}</button>`
        )
        .join("")}
    </div>
  `;
}

function renderMonthlySVG(series, isPriv) {
  if (!series.length) return "";
  const maxVal = Math.max(1, ...series.flatMap((d) => [d.inc, d.exp]));
  const activeMonth =
    (state.monthlyChartMonth && series.some((d) => d.month === state.monthlyChartMonth) && state.monthlyChartMonth) ||
    (state.selectedMonth !== "ALL" && series.some((d) => d.month === state.selectedMonth) && state.selectedMonth) ||
    series[series.length - 1].month;
  const active = series.find((d) => d.month === activeMonth) || series[series.length - 1];
  const bal = active.inc - active.exp;

  return `
    <div class="lr-card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
        <small>Revenus vs Dépenses (${series.length} derniers mois)</small>
        <small><span class="ok">●</span> Entrées &nbsp; <span class="bad">●</span> Sorties</small>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
        <strong style="font-size:0.88rem;">${esc(fmtMonthLabel(active.month))}</strong>
        <small class="tnum" style="color:var(--text);font-weight:600;">
          <span class="ok">+${esc(fmtAmount(active.inc, isPriv))}</span> ·
          <span class="bad">−${esc(fmtAmount(active.exp, isPriv))}</span> ·
          Solde <span class="${bal >= 0 ? "ok" : "bad"}">${esc(fmtAmount(bal, isPriv, true))}</span>
        </small>
      </div>
      <div style="display:grid;grid-template-columns:repeat(${series.length},1fr);gap:6px;align-items:end;height:112px;">
        ${series
          .map((d) => {
            const hInc = d.inc > 0 ? Math.max(3, Math.round((d.inc / maxVal) * 82)) : 2;
            const hExp = d.exp > 0 ? Math.max(3, Math.round((d.exp / maxVal) * 82)) : 2;
            const isSel = activeMonth === d.month;
            return `
              <button type="button" data-monthly-chart-month="${esc(d.month)}" style="background:${
                isSel ? "var(--card-hover)" : "transparent"
              };border:1px solid ${
                isSel ? "var(--line)" : "transparent"
              };border-radius:10px;padding:4px 2px;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end;font-family:inherit;transition:background-color 0.12s ease;" title="${esc(
                fmtMonthLabel(d.month)
              )} : ${isPriv ? "•••" : fmtAmount(d.inc)} / ${isPriv ? "•••" : fmtAmount(-d.exp)}">
                <div style="display:flex;align-items:flex-end;gap:3px;height:84px;">
                  <div style="width:10px;height:${hInc}px;background:var(--ok);border-radius:4px;opacity:${isSel ? 1 : 0.72};"></div>
                  <div style="width:10px;height:${hExp}px;background:var(--bad);border-radius:4px;opacity:${isSel ? 1 : 0.72};"></div>
                </div>
                <small style="font-size:0.72rem;${isSel ? "color:var(--text);font-weight:700;" : ""}">${esc(
                  fmtMonthLabel(d.month).split(" ")[0]
                )}</small>
              </button>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function renderCategoryEvolutionSVG(category, txs, isPriv) {
  const { series, avg } = categoryMonthlySeries(txs, category);
  if (!series.length) return "";
  const maxVal = Math.max(1, ...series.map((d) => d.total));
  const activeMonth =
    (state.catChartMonth && series.some((d) => d.month === state.catChartMonth) && state.catChartMonth) ||
    (state.selectedMonth !== "ALL" && series.some((d) => d.month === state.selectedMonth) && state.selectedMonth) ||
    series[series.length - 1].month;
  const activePoint = series.find((d) => d.month === activeMonth) || series[series.length - 1];

  return `
    <div class="lr-card" style="padding:14px 16px;">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:4px;flex-wrap:wrap;">
        <small style="font-weight:600;color:var(--text);">Évolution · ${esc(category)} (${series.length} mois)</small>
        <small class="tnum">Moy. ${esc(fmtAmount(avg, isPriv))}/mois</small>
      </div>
      <div style="display:flex;justify-content:flex-end;margin-bottom:10px;">
        <span class="tnum" style="font-size:0.9rem;font-weight:700;color:var(--text);">${esc(
          fmtMonthLabel(activePoint.month)
        )} : ${esc(fmtAmount(activePoint.total, isPriv))}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(${series.length},1fr);gap:6px;align-items:end;height:98px;">
        ${series
          .map((d) => {
            const h = d.total > 0 ? Math.max(4, Math.round((d.total / maxVal) * 68)) : 2;
            const isSel = activeMonth === d.month;
            return `
              <button type="button" data-cat-chart-month="${esc(d.month)}" style="background:none;border:none;padding:0;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end;font-family:inherit;" title="${esc(
                fmtMonthLabel(d.month)
              )} : ${isPriv ? "•••" : fmtAmount(d.total)}">
                <div style="width:18px;height:${h}px;background:${
                  isSel ? "var(--accent)" : d.total > 0 ? "var(--muted)" : "var(--line)"
                };border-radius:5px;transition:background-color 0.12s ease;"></div>
                <small style="font-size:0.72rem;${isSel ? "color:var(--text);font-weight:700;" : ""}">${esc(
                  fmtMonthLabel(d.month).split(" ")[0]
                )}</small>
              </button>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function renderConsentExpiryBanner() {
  if (getDataMode() === "csv" || !isApiConfigured() || !Array.isArray(state.apiConnections)) {
    return "";
  }
  const alerting = state.apiConnections.filter(
    (c) =>
      c.expired ||
      (c.daysRemaining !== null && c.daysRemaining !== undefined && Number(c.daysRemaining) <= 14)
  );
  if (!alerting.length) return "";
  const hasExpired = alerting.some((c) => c.expired);
  return `
    <div class="banner ${hasExpired ? "bad-ring" : "warn-ring"}" style="flex-direction:column;align-items:stretch;gap:8px;">
      <h2 style="color:${hasExpired ? "var(--bad)" : "#f59e0b"};">
        ${hasExpired ? "Connexion bancaire expirée" : "Consentement bancaire à renouveler"}
      </h2>
      ${alerting
        .map(
          (c) => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="min-width:0;">
            <span style="font-weight:600;">${esc(c.aspspName)}</span>
            <small class="tnum ${c.expired ? "bad" : "warn"}" style="margin-left:6px;">
              ${c.expired ? "Expiré" : `Expire dans ${Number(c.daysRemaining)} j`}
            </small>
          </div>
          <button type="button" class="btn btn-secondary" data-api-renew="${esc(c.id)}" data-api-country="${esc(
            c.country || "FR"
          )}" style="padding:5px 10px;font-size:0.78rem;">Renouveler</button>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

function renderOverview() {
  const isPriv = !!state.prefs.private;
  const expiryBanner = renderConsentExpiryBanner();
  if (!state.dataset.txs.length) {
    const mode = getDataMode();
    if (mode === "api" || mode === "mixed") {
      const configured = isApiConfigured();
      const conns = state.apiConnections || [];
      const hasConns = conns.length > 0;
      const apiCard = `
        <section class="lr-section">
          <h2>${mode === "mixed" ? "Mode Mixte · Connexion API" : "Mode API · Connexion bancaire"}</h2>
          <div class="lr-card" style="display:flex;flex-direction:column;gap:12px;text-align:center;padding:24px 20px;">
            <div style="display:flex;justify-content:center;color:var(--muted);">${ICONS.bank}</div>
            <div style="font-weight:700;font-size:1rem;">
              ${
                !configured
                  ? "Configurez votre relais Cloudflare"
                  : !hasConns
                  ? "Connectez Caisse d'Épargne ou N26"
                  : "Prêt à synchroniser"
              }
            </div>
            <small>
              ${
                !configured
                  ? "Renseignez l'URL de votre Worker Cloudflare et votre jeton secret dans Réglages pour récupérer vos opérations en lecture seule."
                  : !hasConns
                  ? "Aucune banque n'est encore autorisée sur votre relais Cloudflare."
                  : state.apiSyncing
                  ? state.apiSyncProgress || "Synchronisation en cours…"
                  : `${conns.length} banque${conns.length > 1 ? "s" : ""} connectée${conns.length > 1 ? "s" : ""}. Lancez la première synchronisation.`
              }
            </small>
            <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:4px;">
              ${
                !configured
                  ? `<button type="button" class="btn btn-primary" id="btn-empty-api-cfg">Configurer le relais API</button>`
                  : !hasConns
                  ? `<button type="button" class="btn btn-primary" id="btn-empty-api-connect">Connecter une banque</button>`
                  : `<button type="button" class="btn btn-primary" id="btn-empty-api-sync" ${
                      state.apiSyncing ? "disabled" : ""
                    }>${state.apiSyncing ? "Synchronisation…" : "Synchroniser mes comptes"}</button>`
              }
              ${
                mode === "api"
                  ? `<button type="button" class="btn btn-secondary" id="btn-empty-switch-csv">Basculer en mode CSV</button>`
                  : ""
              }
            </div>
          </div>
        </section>
      `;
      if (mode === "api") {
        return `
          ${expiryBanner}
          ${renderPendingBanner(isPriv)}
          ${apiCard}
        `;
      }
      return `
        ${expiryBanner}
        ${renderPendingBanner(isPriv)}
        <section class="lr-section">
          <h2>Mode Mixte · Importer un CSV</h2>
          <div class="lr-dropzone" id="empty-dropzone" role="button" tabindex="0">
            ${ICONS.upload}
            <div style="font-weight:600;">Déposer ou choisir un CSV bancaire</div>
            <small>100 % local sur votre appareil · Fusion automatique avec l'API</small>
            <input type="file" accept="*/*" multiple id="empty-file-input" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;" />
          </div>
        </section>
        ${apiCard}
      `;
    }

    return `
      <section class="lr-section">
        <h2>Importer vos relevés</h2>
        <div class="lr-dropzone" id="empty-dropzone" role="button" tabindex="0">
          ${ICONS.upload}
          <div style="font-weight:600;">Déposer ou choisir un CSV bancaire</div>
          <small>100 % local sur votre appareil · Aucun serveur</small>
          <input type="file" accept="*/*" multiple id="empty-file-input" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;" />
        </div>
      </section>
    `;
  }

  const scopedTxs = getScopedTxs();
  const s = computeSummary(scopedTxs, state.selectedMonth, state.prefs);
  const rtlCls = s.remainingToLive > 0 ? "ok" : s.remainingToLive < 0 ? "bad" : "";
  const rateTxt = s.savingsRate !== null ? `${s.savingsRate.toFixed(0)} %` : "—";
  const budgets = state.prefs.budgets || {};

  // Alertes de dépassement / approche de budget (>= 80 %) sur le mois sélectionné
  const budgetAlerts = state.selectedMonth !== "ALL"
    ? s.categories
        .map((c) => {
          const b = Number(budgets[c.name] || 0);
          if (b <= 0) return null;
          const pct = (c.total / b) * 100;
          if (pct < 80) return null;
          return { name: c.name, total: c.total, budget: b, pct, over: c.total > b, diff: c.total - b };
        })
        .filter(Boolean)
        .sort((a, b) => b.pct - a.pct)
    : [];
  const hasOverBudget = budgetAlerts.some((a) => a.over);
  const budgetAlertBanner = budgetAlerts.length
    ? `<div class="banner ${hasOverBudget ? "bad-ring" : "warn-ring"}" style="flex-direction:column;align-items:stretch;gap:6px;">
        <h2 style="color:${hasOverBudget ? "var(--bad)" : "#f59e0b"};">Alertes budget (${budgetAlerts.length})</h2>
        ${budgetAlerts
          .map(
            (a) => `
          <div data-cat-filter="${esc(a.name)}" style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;cursor:pointer;">
            <span style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(a.name)}</span>
            <small class="tnum ${a.over ? "bad" : "warn"}" style="flex-shrink:0;font-weight:600;">${
              a.over
                ? `Dépassé +${esc(fmtAmount(a.diff, isPriv))}`
                : `Reste ${esc(fmtAmount(a.budget - a.total, isPriv))} (${a.pct.toFixed(0)} %)`
            }</small>
          </div>
        `
          )
          .join("")}
      </div>`
    : "";

  const upcomingSubs = state.dataset.subscriptions.filter((sub) => sub.active).slice(0, 4);
  const series = monthlySeries(scopedTxs, state.prefs);
  const latestMonth = state.dataset.allMonths[state.dataset.allMonths.length - 1];
  const selIdx = state.dataset.allMonths.indexOf(state.selectedMonth);
  const prevMonth = state.selectedMonth !== "ALL" && selIdx > 0 ? state.dataset.allMonths[selIdx - 1] : null;
  const prevSummary = prevMonth ? computeSummary(scopedTxs, prevMonth, state.prefs) : null;
  const prevCatMap = prevSummary ? new Map(prevSummary.categories.map((c) => [c.name, c.total])) : null;
  const expDeltaPct =
    prevSummary && prevSummary.totalExp > 0
      ? ((s.totalExp / prevSummary.totalExp) - 1) * 100
      : null;

  const forecast = state.selectedMonth === latestMonth
    ? computeForecast(scopedTxs, state.dataset.subscriptions, latestMonth, state.prefs)
    : null;
  const unusual = detectUnusualExpenses(scopedTxs, state.selectedMonth, 2, state.prefs);

  const apiBalanceByAcc = new Map();
  if (getDataMode() === "api" || getDataMode() === "mixed") {
    for (const src of getActiveSources()) {
      if (src.kind === "api" && src.balance && Number.isFinite(Number(src.balance.amount))) {
        apiBalanceByAcc.set(
          src.account,
          (apiBalanceByAcc.get(src.account) || 0) + Number(src.balance.amount)
        );
      }
    }
  }

  return `
    ${renderPeriodBar()}
    ${renderAccountBar()}
    ${expiryBanner}
    ${budgetAlertBanner}

    <section class="lr-section">
      <div class="lr-card-hero ${rtlCls ? rtlCls + "-ring" : ""}">
        <h2>Reste à vivre</h2>
        <div class="lr-hero-val ${rtlCls}">${esc(fmtAmount(s.remainingToLive, isPriv, true))}</div>
        <small class="tnum">Revenus <span class="ok">${esc(fmtAmount(s.totalInc, isPriv))}</span> · Solde <span class="${
    s.balance >= 0 ? "ok" : "bad"
  }">${esc(fmtAmount(s.balance, isPriv, true))}</span> · Épargne ${esc(rateTxt)}</small>
      </div>

      ${renderPendingBanner(isPriv)}

      ${
        forecast
          ? `<details class="banner" style="display:block;cursor:pointer;">
              <summary style="display:flex;justify-content:space-between;align-items:center;list-style:none;font-size:0.84rem;color:var(--muted);">
                <span>Prévision fin de mois (${esc(fmtMonthLabel(forecast.month))})</span>
                <span class="tnum ${forecast.projectedBalance !== null && forecast.projectedBalance < 0 ? "bad" : ""}" style="font-weight:600;color:var(--text);">
                  ${
                    forecast.projectedBalance !== null
                      ? esc(fmtAmount(forecast.projectedBalance, isPriv, true))
                      : esc(fmtAmount(forecast.projectedTotal, isPriv))
                  }
                </span>
              </summary>
              <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:4px;">
                <div style="display:flex;justify-content:space-between;"><small>Charges fixes attendues</small><small class="tnum">${esc(fmtAmount(forecast.fixedPending, isPriv))}</small></div>
                <div style="display:flex;justify-content:space-between;"><small>Variables projetées (${esc(fmtAmount(forecast.dailyRate, isPriv))}/j · ${forecast.remaining} j)</small><small class="tnum">${esc(fmtAmount(forecast.varProjected, isPriv))}</small></div>
                <div style="display:flex;justify-content:space-between;"><small style="color:var(--text);font-weight:600;">Total dépenses projeté</small><small class="tnum" style="color:var(--text);font-weight:600;">${esc(fmtAmount(forecast.projectedTotal, isPriv))}</small></div>
              </div>
            </details>`
          : ""
      }

      <div class="lr-grid">
        <div class="lr-card">
          <h2>Dépenses</h2>
          <div class="lr-card-val">${esc(fmtAmount(s.totalExp, isPriv))}</div>
          <small>${s.exp.length} op.${
    expDeltaPct !== null
      ? ` · <span class="${expDeltaPct > 0 ? "bad" : "ok"}">${expDeltaPct >= 0 ? "+" : ""}${expDeltaPct.toFixed(0)} %</span>`
      : ""
  }</small>
        </div>
        <div class="lr-card">
          <h2>Abonnements</h2>
          <div class="lr-card-val">${esc(fmtAmount(s.recurringExp, isPriv))}</div>
          <small>${s.totalExp > 0 ? Math.round((s.recurringExp / s.totalExp) * 100) : 0} % du total</small>
        </div>
        <div class="lr-card">
          <h2>Uniques</h2>
          <div class="lr-card-val">${esc(fmtAmount(s.oneshotExp, isPriv))}</div>
          <small>${s.totalExp > 0 ? Math.round((s.oneshotExp / s.totalExp) * 100) : 0} % du total</small>
        </div>
      </div>
    </section>

    ${(() => {
      if (state.selectedAccount !== "ALL") return "";
      const accNames = getActiveAccountNames();
      if (!(accNames.length > 1 || (accNames.length === 1 && apiBalanceByAcc.size > 0))) return "";

      const upcomingCal = computeUpcomingCalendar(
        state.dataset.txs,
        state.dataset.subscriptions,
        null,
        null
      );
      const upcomingByAcc = new Map();
      for (const it of upcomingCal.upcomingItems) {
        const acc = it.account || "Compte principal";
        const cur = upcomingByAcc.get(acc) || { total: 0, count: 0 };
        cur.total += Number(it.amount) || 0;
        cur.count += 1;
        upcomingByAcc.set(acc, cur);
      }

      const breakdownByAcc = new Map(
        computeAccountBreakdown(state.dataset.txs, state.selectedMonth, state.prefs).map((r) => [
          r.name,
          r,
        ])
      );

      const accountCards = accNames
        .map((accName) => {
          const hasBankBal = apiBalanceByAcc.has(accName);
          const bankBal = hasBankBal ? apiBalanceByAcc.get(accName) : null;
          const fallbackRow = breakdownByAcc.get(accName) || null;
          const upcoming = upcomingByAcc.get(accName) || { total: 0, count: 0 };
          return {
            name: accName,
            hasBankBal,
            bankBal,
            fallbackRow,
            upcoming,
          };
        })
        .sort((a, b) => {
          if (a.hasBankBal !== b.hasBankBal) return a.hasBankBal ? -1 : 1;
          if (a.hasBankBal && b.hasBankBal && b.bankBal !== a.bankBal) {
            return b.bankBal - a.bankBal;
          }
          const aFb = Math.abs(a.fallbackRow?.balance || 0);
          const bFb = Math.abs(b.fallbackRow?.balance || 0);
          if (bFb !== aFb) return bFb - aFb;
          return a.name.localeCompare(b.name, "fr");
        });

      return `
        <section class="lr-section">
          <h2>Par compte</h2>
          <div class="lr-list">
            ${accountCards
              .map((c) => {
                const rightTop = c.hasBankBal
                  ? `<div class="item-amount ${c.bankBal < 0 ? "bad" : ""}">${esc(
                      fmtAmount(c.bankBal, isPriv)
                    )}</div>
                     <small>Solde actuel</small>`
                  : c.fallbackRow
                  ? `<div class="item-amount ${c.fallbackRow.balance >= 0 ? "ok" : "bad"}">${esc(
                      fmtAmount(c.fallbackRow.balance, isPriv, true)
                    )}</div>
                     <small>Flux période</small>`
                  : `<div class="item-amount">—</div>
                     <small>Solde indisponible</small>`;
                return `
              <div class="item" data-account="${esc(c.name)}">
                <div class="item-left">
                  <div style="min-width:0;">
                    <div class="item-title">${esc(c.name)}</div>
                    <small class="tnum">${
                      c.upcoming.count > 0
                        ? `<span class="warn">À venir : −${esc(
                            fmtAmount(c.upcoming.total, isPriv)
                          )}</span> (${c.upcoming.count} éch.)`
                        : "Aucune dépense à venir"
                    }</small>
                  </div>
                </div>
                <div class="item-right">
                  ${rightTop}
                </div>
              </div>
            `;
              })
              .join("")}
          </div>
        </section>
      `;
    })()}

    ${
      upcomingSubs.length
        ? `
    <section class="lr-section">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h2>Prochaines échéances</h2>
        <button class="btn btn-ghost" data-goto="subs" style="padding:4px 8px;font-size:0.8rem;">Voir tout</button>
      </div>
      <div class="lr-list">
        ${upcomingSubs
          .map(
            (sub) => `
          <div class="item" data-sub-norm="${esc(sub.norm)}">
            <div class="item-left">
              <span class="item-icon ${getCatToneClass(sub.category, "exp")}">${renderCatIconSvg(sub.category, "exp")}</span>
              <div style="min-width:0;">
                <div class="item-title">${esc(sub.label)}</div>
                <small class="tnum">Prévu le ${esc(sub.nextDate.split("-").reverse().join("/"))} · ${esc(
              sub.account || "Compte principal"
            )}</small>
              </div>
            </div>
            <div class="item-right">
              <div class="item-amount">${esc(fmtAmount(-sub.amount, isPriv))}</div>
              <small>${esc(sub.category)}</small>
            </div>
          </div>
        `
          )
          .join("")}
      </div>
    </section>`
        : ""
    }

    <section class="lr-section">
      <h2>Répartition par catégorie</h2>
      <div class="lr-list">
        ${s.categories
          .map((cat) => {
            const b = Number(budgets[cat.name] || 0);
            const ratio = b > 0 ? Math.min(100, (cat.total / b) * 100) : cat.pct;
            const fillCls = b > 0 ? (cat.total > b ? "bad" : cat.total >= b * 0.8 ? "warn" : "ok") : "";
            const prevTot = prevCatMap ? prevCatMap.get(cat.name) : null;
            const catDelta = prevTot && prevTot > 0 ? ((cat.total / prevTot) - 1) * 100 : null;
            const budgetInfo = b > 0
              ? cat.total > b
                ? `<small class="tnum bad" style="font-weight:600;">Dépassé +${esc(fmtAmount(cat.total - b, isPriv))} / ${esc(fmtAmount(b, isPriv))}</small>`
                : `<small class="tnum ${cat.total >= b * 0.8 ? "warn" : "ok"}">Reste ${esc(fmtAmount(b - cat.total, isPriv))} / ${esc(fmtAmount(b, isPriv))}</small>`
              : "";
            return `
              <div class="lr-card" style="padding:12px 14px;cursor:pointer;" data-cat-filter="${esc(cat.name)}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <span style="display:inline-flex;align-items:center;gap:8px;min-width:0;font-weight:600;">
                    <span class="lr-cat-inline-icon ${getCatToneClass(cat.name, "exp")}">${renderCatIconSvg(cat.name, "exp")}</span>
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(cat.name)}</span>
                  </span>
                  <span class="tnum" style="font-weight:700;flex-shrink:0;">${esc(fmtAmount(cat.total, isPriv))}</span>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-top:2px;flex-wrap:wrap;">
                  <small>${cat.pct.toFixed(0)} % des dépenses${
                    catDelta !== null
                      ? ` · <span class="${catDelta > 0 ? "bad" : "ok"}">${catDelta >= 0 ? "+" : ""}${catDelta.toFixed(0)} %</span>`
                      : ""
                  }</small>
                  ${budgetInfo}
                </div>
                <div class="lr-bar-track">
                  <div class="lr-bar-fill ${fillCls}" style="width:${ratio.toFixed(1)}%;"></div>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    </section>

    <section class="lr-section">
      <h2>Évolution mensuelle</h2>
      ${renderMonthlySVG(series, isPriv)}
    </section>

    ${
      unusual.length
        ? `<section class="lr-section">
            <h2>Dépenses inhabituelles</h2>
            <div class="lr-list">
              ${unusual
                .map(
                  (t) => `
                <div class="item" data-tx-id="${esc(t.id)}">
                  <div class="item-left">
                    ${renderTxIconHtml(t, { extraClass: "bad" })}
                    <div style="min-width:0;">
                      <div class="item-title">${esc(t.label)}</div>
                      <small>${esc(t.date.split("-").reverse().join("/"))} · ${esc(t.category)}</small>
                    </div>
                  </div>
                  <div class="item-right">
                    <div class="item-amount bad">${esc(fmtAmount(t.amount, isPriv))}</div>
                  </div>
                </div>
              `
                )
                .join("")}
            </div>
          </section>`
        : ""
    }
  `;
}

function renderTransactionsResultsHtml(isPriv) {
  const res = getTransactionSearchResult();
  const displayPool = res.displayPool;
  const visiblePool = displayPool.slice(0, 200);
  const allVisibleSelected =
    visiblePool.length > 0 && visiblePool.every((t) => state.batchSelected.has(t.id));
  const hasQuery = Boolean(String(state.searchQuery || "").trim());
  const matchingPending = hasQuery
    ? (state.pendingTxs || []).filter((t) => matchesTransactionSearch(t, state.searchQuery))
    : [];

  const broadenedBannerHtml =
    res.broadenedKind === "all_months"
      ? `<div class="banner" style="gap:8px;flex-wrap:wrap;">
          <small>Aucun résultat en <strong>${esc(fmtMonthLabel(state.selectedMonth))}</strong> · <strong>${
          displayPool.length
        }</strong> résultat${displayPool.length > 1 ? "s" : ""} sur les autres mois</small>
          <button type="button" class="btn btn-secondary" id="btn-search-all-months" style="padding:4px 10px;font-size:0.78rem;flex-shrink:0;">Passer sur Tout</button>
        </div>`
      : res.broadenedKind === "all_history"
      ? `<div class="banner" style="gap:8px;flex-wrap:wrap;">
          <small>Aucun résultat avec les filtres actifs · <strong>${
          displayPool.length
        }</strong> résultat${displayPool.length > 1 ? "s" : ""} dans tout l'historique</small>
          <button type="button" class="btn btn-secondary" id="btn-search-reset-filters" style="padding:4px 10px;font-size:0.78rem;flex-shrink:0;">Réinitialiser</button>
        </div>`
      : "";

  const pendingMatchHtml =
    matchingPending.length > 0
      ? `<button type="button" class="banner warn-ring" id="btn-search-open-pending" style="cursor:pointer;text-align:left;width:100%;">
          <small style="color:#f59e0b;font-weight:600;">${matchingPending.length} opération${
          matchingPending.length > 1 ? "s" : ""
        } en attente correspond${matchingPending.length > 1 ? "ent" : ""} à « ${esc(
          state.searchQuery.trim()
        )} » · Voir</small>
          ${ICONS.chevron}
        </button>`
      : "";

  return `
    ${broadenedBannerHtml}
    ${pendingMatchHtml}
    ${
      state.batchMode
        ? `<div class="lr-batch-bar">
            <strong class="tnum" style="font-size:0.88rem;">${state.batchSelected.size} sélectionnée${
              state.batchSelected.size > 1 ? "s" : ""
            }</strong>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary" id="batch-select-all" style="padding:5px 10px;font-size:0.8rem;">${
                allVisibleSelected ? "Aucun" : "Tout"
              }</button>
              <button type="button" class="btn btn-primary" id="batch-cat-btn" style="padding:5px 10px;font-size:0.8rem;">Catégorie</button>
              <button type="button" class="btn btn-secondary" id="batch-tag-btn" style="padding:5px 10px;font-size:0.8rem;">Tag</button>
              <button type="button" class="btn btn-ghost btn-icon" id="batch-cancel-btn" title="Quitter la sélection" style="width:30px;height:30px;">${ICONS.x}</button>
            </div>
          </div>`
        : `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <small class="tnum">${displayPool.length} opération${displayPool.length > 1 ? "s" : ""}</small>
              ${
                res.extraOtherMonths > 0 && !res.broadenedKind
                  ? `<button type="button" class="btn btn-ghost" id="btn-search-all-months" style="padding:2px 8px;font-size:0.76rem;">+${
                      res.extraOtherMonths
                    } sur d'autres mois</button>`
                  : ""
              }
            </div>
            ${displayPool.length ? `<small style="font-size:0.76rem;">Appui long : sélection multiple</small>` : ""}
          </div>`
    }

    <div class="lr-list">
      ${
        displayPool.length === 0
          ? `<div class="banner"><small>Aucune opération trouvée.</small></div>`
          : visiblePool
              .map((t) => {
                const isSel = state.batchMode && state.batchSelected.has(t.id);
                return `
              <div class="item ${isSel ? "selected" : ""}" data-tx-id="${esc(t.id)}" data-tx-list-item="1">
                <div class="item-left">
                  ${
                    state.batchMode
                      ? `<input type="checkbox" ${isSel ? "checked" : ""} style="width:18px;height:18px;pointer-events:none;flex-shrink:0;" />`
                      : renderTxIconHtml(t)
                  }
                  <div style="min-width:0;">
                    <div class="item-title">${esc(t.label)}</div>
                    <small>${esc(t.date.split("-").reverse().join("/"))} · ${
                  t.internalTransfer
                    ? `Virement interne${t.transferPeerAccount ? ` ↔ ${esc(t.transferPeerAccount)}` : ""}`
                    : esc(t.category)
                }${
                  t.recurring ? " · Récurrent" : ""
                }${t.isManual ? " · Manuel" : ""}${
                  (state.dataset.allAccounts || []).length > 1 ? ` · ${esc(t.account)}` : ""
                }</small>
                  </div>
                </div>
                <div class="item-right">
                  <div class="item-amount ${t.flow === "inc" ? "ok" : ""}">${esc(
                  fmtAmount(t.amount, isPriv, t.flow === "inc")
                )}</div>
                </div>
              </div>
            `;
              })
              .join("")
      }
    </div>
    ${
      displayPool.length
        ? `<button class="btn btn-secondary" id="btn-export-tx-csv" style="margin-top:4px;">Exporter cette sélection (.csv)</button>`
        : ""
    }
  `;
}

function renderTransactions() {
  const isPriv = !!state.prefs.private;
  const scopedTxs = getScopedTxs();

  return `
    ${renderPeriodBar()}
    ${renderAccountBar()}
    <section class="lr-section">
      <div style="display:grid;grid-template-columns:1fr;gap:8px;">
        <input type="search" id="tx-search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Rechercher (libellé, catégorie, montant, #tag…)" value="${esc(
          state.searchQuery
        )}" />
        <div style="display:grid;grid-template-columns:1fr auto;gap:8px;">
          <button type="button" class="lr-select-btn" id="tx-cat-btn" aria-label="Filtrer par catégorie">
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${
              state.categoryFilter === "ALL" ? "Toutes les catégories" : esc(state.categoryFilter)
            }</span>
            ${ICONS.chevron}
          </button>
          <select id="tx-sort" aria-label="Trier les opérations" style="width:auto;">
            <option value="date_desc" ${state.txSort === "date_desc" ? "selected" : ""}>Date ↓</option>
            <option value="date_asc" ${state.txSort === "date_asc" ? "selected" : ""}>Date ↑</option>
            <option value="amount_desc" ${state.txSort === "amount_desc" ? "selected" : ""}>Montant ↓</option>
            <option value="amount_asc" ${state.txSort === "amount_asc" ? "selected" : ""}>Montant ↑</option>
          </select>
        </div>
      </div>
      <div class="lr-period-bar">
        ${[
          ["ALL", "Toutes"],
          ["exp", "Dépenses"],
          ["inc", "Revenus"],
          ["other", "À trier"],
        ]
          .map(
            ([k, lbl]) =>
              `<button class="lr-chip ${state.flowFilter === k ? "active" : ""}" data-flow="${k}">${lbl}</button>`
          )
          .join("")}
      </div>

      ${renderPendingBanner(isPriv)}

      ${
        state.categoryFilter !== "ALL"
          ? renderCategoryEvolutionSVG(state.categoryFilter, scopedTxs, isPriv)
          : ""
      }

      <div id="tx-results-wrap" style="display:flex;flex-direction:column;gap:10px;">
        ${renderTransactionsResultsHtml(isPriv)}
      </div>
    </section>
  `;
}

function renderSubscriptions() {
  const isPriv = !!state.prefs.private;
  const scopedTxs = getScopedTxs();
  const subs =
    state.selectedAccount === "ALL"
      ? state.dataset.subscriptions
      : state.dataset.subscriptions.filter((x) => x.account === state.selectedAccount);
  const activeSubs = subs.filter((x) => x.active);
  const monthlyTotal = activeSubs.reduce((s, x) => s + (x.monthlyCost ?? x.amount), 0);
  const annualTotal = activeSubs.reduce((s, x) => s + (x.annualCost ?? x.amount * 12), 0);

  const subTabsHtml = `
    <div class="lr-period-bar">
      <button class="lr-chip ${state.subsSubTab === "list" ? "active" : ""}" data-subs-tab="list">Échéancier</button>
      <button class="lr-chip ${state.subsSubTab === "cal" ? "active" : ""}" data-subs-tab="cal">Calendrier</button>
      <button class="lr-chip ${state.subsSubTab === "sim" ? "active" : ""}" data-subs-tab="sim">Simulateur d'économies</button>
    </div>
    ${renderAccountBar()}
  `;

  const annualRenewals = getUpcomingAnnualRenewals(subs, scopedTxs, null, 30);
  const annualBanner = annualRenewals.length
    ? `<div class="banner warn-ring" style="flex-direction:column;align-items:stretch;gap:6px;">
        <h2 style="color:#f59e0b;">Renouvellements annuels (≤ 30 j)</h2>
        ${annualRenewals
          .map(
            (r) => `
          <div data-sub-norm="${esc(r.norm)}" style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;cursor:pointer;">
            <span style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.label)}</span>
            <small class="tnum warn" style="flex-shrink:0;font-weight:600;">${
              r.daysUntil <= 0 ? "Échéance proche" : `Dans ${r.daysUntil} j`
            } (${esc(r.nextDate.split("-").reverse().join("/"))}) · ${esc(fmtAmount(r.amount, isPriv))}</small>
          </div>
        `
          )
          .join("")}
      </div>`
    : "";

  if (state.subsSubTab === "cal") {
    const cal = computeUpcomingCalendar(scopedTxs, subs, null, state.calMonth);
    const subByNorm = new Map(state.dataset.subscriptions.map((x) => [x.norm, x]));
    const baseAccOptions = getCalendarSelectableAccounts();
    const upcomingByAccCal = new Map();
    for (const it of cal.upcomingItems) {
      const acc = it.account || "Compte principal";
      upcomingByAccCal.set(acc, (upcomingByAccCal.get(acc) || 0) + (Number(it.amount) || 0));
    }
    const calAccBreakdown = Array.from(upcomingByAccCal.entries()).sort((a, b) => b[1] - a[1]);

    const [cy, cm] = cal.month.split("-").map(Number);
    const fullMonths = [
      "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
      "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre",
    ];
    const monthTitle = `${fullMonths[cm - 1] || cm} ${cy}`;
    const selectedDay =
      state.calSelectedDate && state.calSelectedDate.startsWith(cal.month) ? state.calSelectedDate : null;
    const shownItems = selectedDay ? (cal.itemsByDate.get(selectedDay) || []) : cal.allItems;

    const leadingBlanks = Array.from({ length: cal.firstWeekday }, () => `<div></div>`).join("");
    const dayCells = Array.from({ length: cal.daysInMonth }, (_, idx) => {
      const dayNum = idx + 1;
      const iso = `${cal.month}-${String(dayNum).padStart(2, "0")}`;
      const dayItems = cal.itemsByDate.get(iso) || [];
      const dayTotal = dayItems.reduce((acc, it) => acc + it.amount, 0);
      const isToday = iso === cal.refDate;
      const isActive = iso === selectedDay;
      const hasDue = dayItems.length > 0;
      const dots = dayItems
        .slice(0, 3)
        .map((it) => `<span class="lr-cal-dot ${it.paid ? "paid" : ""}"></span>`)
        .join("");
      return `
        <button type="button" class="lr-cal-cell ${hasDue ? "has-due" : ""} ${isToday ? "today" : ""} ${
          isActive ? "active" : ""
        }" data-cal-day="${iso}" aria-label="${dayNum} ${esc(monthTitle)}${
          hasDue ? `, ${dayItems.length} échéance(s)` : ""
        }">
          <span class="lr-cal-num">${dayNum}</span>
          ${hasDue ? `<span class="lr-cal-dots">${dots}</span>` : ""}
          ${hasDue && !isPriv ? `<span class="lr-cal-amt">${Math.round(dayTotal)}€</span>` : ""}
        </button>
      `;
    }).join("");

    return `
      ${subTabsHtml}
      ${annualBanner}
      <section class="lr-section">
        <div class="lr-card-hero">
          <h2>Reste à prélever · ${esc(monthTitle)}</h2>
          <div class="lr-hero-val">${esc(fmtAmount(cal.totalRemaining, isPriv))}</div>
          <small class="tnum">${cal.countRemaining} échéance${cal.countRemaining > 1 ? "s" : ""} à venir · Déjà prélevé ${esc(
      fmtAmount(cal.totalPaid, isPriv)
    )}</small>
          ${
            state.selectedAccount === "ALL" && calAccBreakdown.length > 0
              ? `<small class="tnum" style="display:block;margin-top:4px;">${calAccBreakdown
                  .map(([accName, amt]) => `${esc(accName)} : ${esc(fmtAmount(amt, isPriv))}`)
                  .join(" · ")}</small>`
              : ""
          }
        </div>
      </section>

      <section class="lr-section">
        <div class="lr-card" style="padding:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:8px;">
            <button type="button" class="btn btn-secondary btn-icon" data-cal-nav="-1" data-cal-cur="${cal.month}" aria-label="Mois précédent">‹</button>
            <div style="text-align:center;">
              <div style="font-weight:700;font-size:0.98rem;">${esc(monthTitle)}</div>
              <small style="font-size:0.72rem;"><span class="ok">●</span> Prélevé &nbsp; <span class="warn">●</span> À venir</small>
            </div>
            <button type="button" class="btn btn-secondary btn-icon" data-cal-nav="1" data-cal-cur="${cal.month}" aria-label="Mois suivant">›</button>
          </div>
          <div class="lr-cal-head">
            <span>Lun</span><span>Mar</span><span>Mer</span><span>Jeu</span><span>Ven</span><span>Sam</span><span>Dim</span>
          </div>
          <div class="lr-cal-grid">
            ${leadingBlanks}
            ${dayCells}
          </div>
        </div>
      </section>

      <section class="lr-section">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <h2>${
            selectedDay
              ? `Échéances du ${esc(selectedDay.split("-").reverse().join("/"))}`
              : `Toutes les échéances · ${esc(monthTitle)}`
          }</h2>
          ${
            selectedDay
              ? `<button type="button" class="btn btn-ghost" id="cal-clear-day" style="padding:4px 8px;font-size:0.8rem;">Tout le mois</button>`
              : ""
          }
        </div>
        <div class="lr-list">
          ${
            shownItems.length === 0
              ? `<div class="banner"><small>${
                  selectedDay ? "Aucun prélèvement prévu ce jour." : "Aucun prélèvement prévu ce mois-ci."
                }</small></div>`
              : shownItems
                  .map((it) => {
                    const itemAcc = it.account || "Compte principal";
                    const accOpts = Array.from(new Set([...baseAccOptions, itemAcc])).sort((a, b) =>
                      a.localeCompare(b, "fr")
                    );
                    const subRef = subByNorm.get(it.norm);
                    return `
                  <div class="item lr-cal-item" data-sub-norm="${esc(it.norm)}">
                    <div class="lr-cal-item-top">
                      <div class="item-left">
                        <span class="item-icon ${it.paid ? "in" : ""}">${ICONS.calendar}</span>
                        <div style="min-width:0;">
                          <div class="item-title">${esc(it.label)}</div>
                          <small class="tnum">${esc(it.date.split("-").reverse().join("/"))} · ${esc(it.category)} · ${
                      it.paid ? "Prélevé" : esc(it.cadence || "Mensuelle")
                    }${!it.paid && it.overdue ? " · Attendu" : ""}</small>
                        </div>
                      </div>
                      <div class="item-right">
                        <div class="item-amount ${it.paid ? "ok" : ""}">${esc(fmtAmount(-it.amount, isPriv))}</div>
                      </div>
                    </div>
                    <div class="lr-cal-item-acc">
                      ${
                        it.paid
                          ? `<small>Prélevé sur</small>
                             <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                               <span class="lr-badge" style="font-size:0.74rem;">${esc(itemAcc)}</span>
                               ${
                                 subRef && subRef.account !== itemAcc
                                   ? `<small class="warn">→ prochain : ${esc(subRef.account)}</small>`
                                   : ""
                               }
                             </div>`
                          : `<small>Compte prélevé</small>
                             <select class="lr-cal-acc-select" data-sub-account="${esc(it.norm)}" aria-label="Compte prélevé pour ${esc(
                              it.label
                            )}">
                               ${accOpts
                                 .map(
                                   (acc) =>
                                     `<option value="${esc(acc)}" ${acc === itemAcc ? "selected" : ""}>${esc(
                                       acc
                                     )}</option>`
                                 )
                                 .join("")}
                             </select>`
                      }
                    </div>
                  </div>
                `;
                  })
                  .join("")
          }
        </div>
      </section>
    `;
  }

  if (state.subsSubTab === "sim") {
    const housingCat = getEffectiveDefaultName("Logement/Énergie", state.prefs);
    const pool = state.simInclHousing || !housingCat
      ? activeSubs
      : activeSubs.filter((x) => x.category !== housingCat);
    const subKey = (x) => `${x.norm}|${x.amount}`;
    const chosen = pool.filter((x) => state.simChecked.has(subKey(x)));
    const savedAnnual = chosen.reduce((s, x) => s + (x.annualCost ?? x.amount * 12), 0);
    const poolAnnual = pool.reduce((s, x) => s + (x.annualCost ?? x.amount * 12), 0);
    const savedPct = poolAnnual > 0 ? Math.round((savedAnnual / poolAnnual) * 100) : 0;

    return `
      ${subTabsHtml}
      <section class="lr-section">
        <small>Cochez les abonnements à résilier ou renégocier pour mesurer l'impact immédiat.</small>
        <div class="lr-grid">
          <div class="lr-card">
            <h2>Économie / mois</h2>
            <div class="lr-card-val ${savedAnnual > 0 ? "ok" : ""}">${esc(fmtAmount(savedAnnual / 12, isPriv))}</div>
            <small>${chosen.length} coché${chosen.length > 1 ? "s" : ""}</small>
          </div>
          <div class="lr-card">
            <h2>Économie / an</h2>
            <div class="lr-card-val ${savedAnnual > 0 ? "ok" : ""}">${esc(fmtAmount(savedAnnual, isPriv))}</div>
            <small>${savedPct} % des abonnements</small>
          </div>
          <div class="lr-card">
            <h2>Gain sur 3 ans</h2>
            <div class="lr-card-val ${savedAnnual > 0 ? "ok" : ""}">${esc(fmtAmount(savedAnnual * 3, isPriv))}</div>
            <small>Projection 36 mois</small>
          </div>
        </div>
      </section>

      <section class="lr-section">
        ${
          housingCat
            ? `<div class="opt">
                <span>Inclure « ${esc(housingCat)} »</span>
                <input type="checkbox" id="sim-incl-housing" ${state.simInclHousing ? "checked" : ""} style="width:18px;height:18px;" />
              </div>`
            : ""
        }

        <div class="lr-list">
          ${
            pool.length === 0
              ? `<div class="banner"><small>Aucun abonnement actif dans cette sélection.</small></div>`
              : pool
                  .map((sub) => {
                    const k = subKey(sub);
                    const checked = state.simChecked.has(k);
                    return `
                      <div class="item" data-sim-toggle="${esc(k)}">
                        <div class="item-left">
                          <input type="checkbox" ${checked ? "checked" : ""} style="width:18px;height:18px;pointer-events:none;flex-shrink:0;" />
                          <div style="min-width:0;">
                            <div class="item-title">${esc(sub.label)}</div>
                            <small class="tnum">${esc(sub.cadence || "Mensuelle")} · ${esc(sub.category)}</small>
                          </div>
                        </div>
                        <div class="item-right">
                          <div class="item-amount ${checked ? "ok" : ""}">${esc(fmtAmount(sub.annualCost ?? sub.amount * 12, isPriv))}/an</div>
                          <small class="tnum">${esc(fmtAmount(sub.amount, isPriv))}</small>
                        </div>
                      </div>
                    `;
                  })
                  .join("")
          }
        </div>
      </section>
    `;
  }

  const increases = state.dataset.priceIncreases || [];
  const increasesBanner = increases.length
    ? `<div class="banner bad-ring" style="flex-direction:column;align-items:stretch;gap:6px;">
        <h2 style="color:var(--bad);">Hausses de tarif détectées</h2>
        ${increases
          .map(
            (inc) => `
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
            <span style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(inc.label)}</span>
            <small class="tnum bad" style="flex-shrink:0;font-weight:600;">+${inc.pct.toFixed(1)} % (${esc(fmtAmount(inc.oldAmount, isPriv))} → ${esc(fmtAmount(inc.newAmount, isPriv))})</small>
          </div>
        `
          )
          .join("")}
      </div>`
    : "";

  const listAccOptions = getCalendarSelectableAccounts();

  return `
    ${subTabsHtml}
    ${annualBanner}
    ${increasesBanner}
    <section class="lr-section">
      <div class="lr-grid">
        <div class="lr-card">
          <h2>Coût mensuel</h2>
          <div class="lr-card-val">${esc(fmtAmount(monthlyTotal, isPriv))}</div>
          <small>${activeSubs.length} actif${activeSubs.length > 1 ? "s" : ""}</small>
        </div>
        <div class="lr-card">
          <h2>Coût annuel</h2>
          <div class="lr-card-val">${esc(fmtAmount(annualTotal, isPriv))}</div>
          <small>Projection 12 mois</small>
        </div>
      </div>
    </section>

    <section class="lr-section">
      <h2>Abonnements &amp; Prélèvements détectés</h2>
      <div class="lr-list">
        ${
          subs.length === 0
            ? `<div class="banner"><small>Aucun abonnement ou prélèvement détecté pour le moment.</small></div>`
            : subs
                .map((sub) => {
                  const subAcc = sub.account || "Compte principal";
                  const accOpts = Array.from(new Set([...listAccOptions, subAcc])).sort((a, b) =>
                    a.localeCompare(b, "fr")
                  );
                  return `
              <div class="item lr-cal-item" data-sub-norm="${esc(sub.norm)}" style="${sub.active ? "" : "opacity:0.55;"}">
                <div class="lr-cal-item-top">
                  <div class="item-left">
                    <span class="item-icon">${ICONS.repeat}</span>
                    <div style="min-width:0;">
                      <div class="item-title">${esc(sub.label)}</div>
                      <small class="tnum">${esc(sub.cadence || "Mensuelle")} · ${esc(sub.category)} · ${
                    sub.active
                      ? `Prochain : ${esc(sub.nextDate.split("-").reverse().join("/"))}`
                      : "Terminé"
                  }</small>
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                    <div class="item-right">
                      <div class="item-amount">${esc(fmtAmount(-sub.amount, isPriv))}</div>
                      <small>${sub.count}×${sub.manual ? " · Manuel" : ""}</small>
                    </div>
                    <button type="button" class="btn btn-ghost btn-icon" data-exclude-sub="${esc(sub.norm)}" title="Ne pas compter comme abonnement" aria-label="Retirer ${esc(sub.label)} des abonnements">${ICONS.x}</button>
                  </div>
                </div>
                <div class="lr-cal-item-acc">
                  <small>Compte prélevé</small>
                  <select class="lr-cal-acc-select" data-sub-account="${esc(sub.norm)}" aria-label="Compte prélevé pour ${esc(
                    sub.label
                  )}">
                    ${accOpts
                      .map(
                        (acc) =>
                          `<option value="${esc(acc)}" ${acc === subAcc ? "selected" : ""}>${esc(acc)}</option>`
                      )
                      .join("")}
                  </select>
                </div>
              </div>
            `;
                })
                .join("")
        }
      </div>
    </section>

    ${(() => {
      const recFlags = state.prefs.recFlags || {};
      const excludedNorms = Object.entries(recFlags)
        .filter(([k, v]) => v === false && !k.startsWith("tx:") && !k.startsWith("ref:"))
        .map(([k]) => k);
      if (!excludedNorms.length) return "";
      const labelByNorm = new Map();
      for (const t of state.dataset.txs) {
        if (t.flow === "exp" && !labelByNorm.has(t.norm)) labelByNorm.set(t.norm, t.label);
      }
      return `
        <section class="lr-section">
          <details class="lr-card" id="excluded-subs-details" style="padding:14px 16px;" ${state._excludedSubsOpen ? "open" : ""}>
            <summary style="cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center;">
              <span>Exclus des abonnements</span>
              <small class="tnum">${excludedNorms.length}</small>
            </summary>
            <div class="lr-list" style="margin-top:10px;">
              ${excludedNorms
                .map(
                  (norm) => `
                <div class="opt" style="padding:8px 12px;">
                  <span class="item-title" style="font-size:0.9rem;">${esc(labelByNorm.get(norm) || norm)}</span>
                  <button type="button" class="btn btn-secondary" data-restore-sub="${esc(norm)}" style="padding:5px 10px;font-size:0.8rem;flex-shrink:0;">Rétablir</button>
                </div>
              `
                )
                .join("")}
            </div>
          </details>
        </section>
      `;
    })()}
  `;
}

function renderApiSettingsSection(apiSources, embedded = false) {
  const cfg = getApiConfig();
  const configured = isApiConfigured();
  const conns = Array.isArray(state.apiConnections) ? state.apiConnections : [];
  const isPriv = !!state.prefs.private;
  const apiNonManual = apiSources.filter((s) => !s.isManual);
  const srcByStable = new Map(apiNonManual.map((s) => [s.stableId, s]));
  const ignoredSet = new Set(cfg.ignoredAccounts || []);
  const customNames = cfg.accountNames || {};

  const baseNameCounts = new Map();
  for (const c of conns) {
    for (const a of c.accounts || []) {
      const baseKey = buildDefaultApiAccountName({
        bankName: c.aspspName,
        accountName: a.name,
      }).toLowerCase();
      baseNameCounts.set(baseKey, (baseNameCounts.get(baseKey) || 0) + 1);
    }
  }

  const lastSyncTxt = cfg.lastSyncAt
    ? new Date(cfg.lastSyncAt).toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Jamais";
  const lastPrefsSyncTxt = cfg.lastPrefsSyncAt
    ? new Date(cfg.lastPrefsSyncAt).toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  return `
    ${embedded ? `<div style="display:flex;flex-direction:column;gap:12px;">` : `<section class="lr-section"><h2>Synchronisation bancaire (API)</h2>` }

      <details class="lr-card" id="api-config-details" style="padding:14px 16px;" ${
        !configured || state._apiConfigOpen ? "open" : ""
      }>
        <summary style="cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span>Relais Cloudflare Worker</span>
          <span class="lr-badge ${configured ? "ok" : "warn"}">${configured ? "Configuré" : "À configurer"}</span>
        </summary>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px;">
          <div>
            <small>URL du Worker Cloudflare</small>
            <input type="url" id="api-worker-url" placeholder="https://mbongo-bank-proxy.xxx.workers.dev" value="${esc(
              cfg.workerUrl
            )}" style="margin-top:4px;" />
          </div>
          <div>
            <small>Jeton secret (API_TOKEN)</small>
            <input type="password" id="api-worker-token" placeholder="Votre jeton personnel" value="${esc(
              cfg.token
            )}" style="margin-top:4px;" />
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="btn-api-save-cfg">Enregistrer</button>
            <button type="button" class="btn btn-secondary" id="btn-api-test-cfg">Tester la connexion</button>
          </div>
          <small>Aucune transaction n'est stockée sur Cloudflare : les opérations restent 100 % locales dans Mbongo.</small>
        </div>
      </details>

      ${
        configured
          ? `
        <div class="lr-grid">
          <button type="button" class="btn btn-primary" id="btn-api-sync-all" ${
            state.apiSyncing ? "disabled" : ""
          }>${state.apiSyncing ? esc(state.apiSyncProgress || "Synchronisation…") : "Synchroniser maintenant"}</button>
          <button type="button" class="btn btn-secondary" id="btn-api-connect-bank" ${
            state.apiSyncing ? "disabled" : ""
          }>Connecter une banque</button>
        </div>
        <small class="tnum">Dernière synchro : ${esc(lastSyncTxt)}</small>

        <div class="opt">
          <div style="min-width:0;flex:1;">
            <div style="font-weight:600;font-size:0.88rem;">Synchro auto à l'ouverture (> 6 h)</div>
            <small>Évite les limites bancaires (~4 appels/j max par compte)</small>
          </div>
          <button type="button" class="lr-toggle ${cfg.autoSyncOnOpen ? "on" : ""}" id="toggle-api-autosync" role="switch" aria-checked="${
            cfg.autoSyncOnOpen ? "true" : "false"
          }" aria-label="Synchro automatique à l'ouverture"></button>
        </div>

        <div class="lr-card" style="padding:12px 14px;display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-weight:600;font-size:0.88rem;">Synchro réglages PC ↔ Mobile (chiffrée)</span>
            ${
              lastPrefsSyncTxt
                ? `<small class="tnum">MàJ ${esc(lastPrefsSyncTxt)}</small>`
                : `<span class="lr-badge">AES-GCM</span>`
            }
          </div>
          <small>Catégories, règles, alias, budgets et noms de comptes chiffrés en AES-256-GCM dans votre navigateur.</small>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary" id="btn-prefs-push" ${
              state.prefsSyncBusy ? "disabled" : ""
            } style="flex:1;min-width:120px;">${
              state.prefsSyncBusy ? "Synchro…" : "Envoyer"
            }</button>
            <button type="button" class="btn btn-secondary" id="btn-prefs-pull" ${
              state.prefsSyncBusy ? "disabled" : ""
            } style="flex:1;min-width:120px;">${
              state.prefsSyncBusy ? "Synchro…" : "Récupérer"
            }</button>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
          <h2>Banques connectées</h2>
          <button type="button" class="btn btn-ghost" id="btn-api-refresh-conns" style="padding:4px 8px;font-size:0.78rem;">Actualiser</button>
        </div>

        ${
          state.apiConnLoading && state.apiConnections === null
            ? `<div class="banner"><small>Chargement des connexions…</small></div>`
            : state.apiConnError
            ? `<div class="banner bad-ring"><small class="bad">${esc(state.apiConnError)}</small></div>`
            : conns.length === 0
            ? `<div class="banner"><small>Aucune banque connectée sur le relais. Cliquez sur « Connecter une banque » (Caisse d'Épargne, N26…).</small></div>`
            : `<div class="lr-list">
                ${conns
                  .map((c) => {
                    const statusBadge = c.expired
                      ? `<span class="lr-badge bad">Expiré</span>`
                      : c.daysRemaining !== null && c.daysRemaining <= 14
                      ? `<span class="lr-badge warn">Expire dans ${c.daysRemaining} j</span>`
                      : c.daysRemaining !== null
                      ? `<span class="lr-badge ok">Actif · ${c.daysRemaining} j</span>`
                      : `<span class="lr-badge ok">Actif</span>`;
                    const accs = Array.isArray(c.accounts) ? c.accounts : [];
                    const activeInConn = accs.filter(
                      (a) => !ignoredSet.has(a.stableId || a.uid)
                    ).length;
                    const countLabel =
                      activeInConn < accs.length
                        ? `${activeInConn}/${accs.length} compte${accs.length > 1 ? "s" : ""} actif${activeInConn > 1 ? "s" : ""}`
                        : `${accs.length} compte${accs.length > 1 ? "s" : ""}`;
                    return `
                      <div class="lr-card" style="padding:14px 16px;display:flex;flex-direction:column;gap:10px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                          <div style="min-width:0;">
                            <div class="item-title">${esc(c.aspspName)}</div>
                            <small>${esc(c.country || "")} · ${countLabel}</small>
                          </div>
                          ${statusBadge}
                        </div>
                        ${
                          accs.length
                            ? `<div class="lr-list">
                                ${accs
                                  .map((a) => {
                                    const stId = a.stableId || a.uid || "";
                                    const localSrc =
                                      srcByStable.get(a.stableId) ||
                                      (stId ? apiNonManual.find((s) => s.stableId === stId) : null);
                                    const isIgnored = isApiAccountIgnored(stId);
                                    const baseKey = buildDefaultApiAccountName({
                                      bankName: c.aspspName,
                                      accountName: a.name,
                                    }).toLowerCase();
                                    const needsDisambig = (baseNameCounts.get(baseKey) || 0) > 1;
                                    const displayName =
                                      (stId && customNames[stId]) ||
                                      localSrc?.account ||
                                      buildDefaultApiAccountName(
                                        {
                                          bankName: c.aspspName,
                                          accountName: a.name,
                                          ibanMasked: a.ibanMasked,
                                          stableId: stId,
                                        },
                                        { disambiguate: needsDisambig }
                                      );
                                    const balAmt = localSrc?.balance?.amount;
                                    const balText =
                                      balAmt !== undefined &&
                                      balAmt !== null &&
                                      Number.isFinite(Number(balAmt))
                                        ? fmtAmount(Number(balAmt), isPriv)
                                        : "";
                                    const accErr = stId ? state.apiAccountErrors.get(stId) : null;
                                    const accMeta = stId ? state.apiAccountSyncMeta.get(stId) : null;
                                    return `
                                      <div class="opt lr-api-acc-row ${isIgnored ? "is-ignored" : ""}" style="padding:8px 10px;background:var(--bg);gap:8px;flex-wrap:wrap;">
                                        <div style="min-width:0;flex:1;">
                                          <div style="font-weight:600;font-size:0.88rem;display:flex;align-items:center;gap:6px;min-width:0;">
                                            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                                              displayName
                                            )}</span>
                                            ${
                                              isIgnored
                                                ? `<span class="lr-badge" style="font-size:0.7rem;flex-shrink:0;">Ignoré</span>`
                                                : ""
                                            }
                                          </div>
                                          <small class="tnum">${esc(a.ibanMasked || a.currency || "EUR")}${
                                      localSrc
                                        ? ` · ${localSrc.rows.length} op.${
                                            localSrc.pendingRows?.length
                                              ? ` · ${localSrc.pendingRows.length} en attente`
                                              : ""
                                          }`
                                        : ""
                                    }</small>
                                          ${
                                            accErr
                                              ? `<div class="bad" style="font-size:0.76rem;margin-top:2px;">Erreur synchro : ${esc(
                                                  accErr.message
                                                )}</div>`
                                              : localSrc && localSrc.rows.length === 0 && accMeta
                                              ? `<small style="display:block;margin-top:2px;">0 op. reçue de la banque${
                                                  accMeta.droppedCount > 0
                                                    ? ` (${accMeta.droppedCount} ignorée(s))`
                                                    : ""
                                                }</small>`
                                              : ""
                                          }
                                        </div>
                                        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;margin-left:auto;">
                                          ${
                                            balText
                                              ? `<div class="tnum" style="font-weight:700;font-size:0.88rem;">${esc(
                                                  balText
                                                )}</div>`
                                              : ""
                                          }
                                          ${
                                            stId
                                              ? `<button type="button" class="btn btn-ghost btn-icon" style="width:28px;height:28px;" data-api-rename-acc="${esc(
                                                  stId
                                                )}" data-api-acc-label="${esc(
                                                  displayName
                                                )}" data-api-acc-iban="${esc(
                                                  a.ibanMasked || ""
                                                )}" data-api-acc-bank="${esc(
                                                  c.aspspName || ""
                                                )}" data-api-acc-bal="${esc(
                                                  balText
                                                )}" title="Renommer ce compte" aria-label="Renommer ${esc(
                                                  displayName
                                                )}">${ICONS.edit}</button>
                                                <button type="button" class="lr-toggle ${
                                                  isIgnored ? "" : "on"
                                                }" data-api-toggle-acc="${esc(
                                                  stId
                                                )}" data-api-acc-label="${esc(
                                                  displayName
                                                )}" data-api-has-local="${
                                                  localSrc ? "1" : "0"
                                                }" role="switch" aria-checked="${
                                                  isIgnored ? "false" : "true"
                                                }" title="${
                                                  isIgnored
                                                    ? "Activer ce compte"
                                                    : "Ignorer ce compte"
                                                }" aria-label="${
                                                  isIgnored ? "Activer" : "Ignorer"
                                                } ${esc(displayName)}"></button>`
                                              : ""
                                          }
                                        </div>
                                      </div>
                                    `;
                                  })
                                  .join("")}
                              </div>`
                            : `<small class="warn">Aucun compte retourné par Enable Banking : vérifiez qu'il est bien lié dans le Control Panel (Linked accounts), puis cliquez sur « Renouveler ».</small>`
                        }
                        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
                          <button type="button" class="btn btn-secondary" data-api-sync-conn="${esc(
                            c.id
                          )}" ${
                      state.apiSyncing || c.expired ? "disabled" : ""
                    } style="padding:6px 10px;font-size:0.8rem;">Synchroniser</button>
                          <button type="button" class="btn btn-secondary" data-api-renew="${esc(
                            c.id
                          )}" data-api-country="${esc(c.country || "FR")}" style="padding:6px 10px;font-size:0.8rem;">Renouveler</button>
                          <button type="button" class="btn btn-ghost" data-api-disconnect="${esc(
                            c.id
                          )}" data-api-bank="${esc(
                      c.aspspName
                    )}" style="padding:6px 10px;font-size:0.8rem;color:var(--bad);">Déconnecter</button>
                        </div>
                      </div>
                    `;
                  })
                  .join("")}
              </div>`
        }

        ${
          apiSources.length
            ? `<div style="margin-top:4px;">
                <h2 style="margin-bottom:8px;">Comptes synchronisés (local)</h2>
                <div class="lr-list">
                  ${apiSources
                    .map((s) => {
                      const acc = s.account || "Compte principal";
                      const accOpts = Array.from(new Set([...getAllKnownAccounts(), acc]));
                      const pdngCnt = Array.isArray(s.pendingRows) ? s.pendingRows.length : 0;
                      const isIgnored = !s.isManual && isApiAccountIgnored(s.stableId);
                      const balAmt = s.balance?.amount;
                      const balText =
                        !s.isManual &&
                        balAmt !== undefined &&
                        balAmt !== null &&
                        Number.isFinite(Number(balAmt))
                          ? fmtAmount(Number(balAmt), isPriv)
                          : "";
                      const subParts = [];
                      if (!s.isManual && s.ibanMasked) subParts.push(esc(s.ibanMasked));
                      subParts.push(`${s.rows.length} opération${s.rows.length > 1 ? "s" : ""}`);
                      if (pdngCnt > 0) subParts.push(`${pdngCnt} en attente`);
                      if (balText) subParts.push(esc(balText));
                      return `
                        <div class="opt lr-api-acc-row ${isIgnored ? "is-ignored" : ""}" style="flex-wrap:wrap;gap:8px;">
                          <div style="min-width:0;flex:1;">
                            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
                              <div class="item-title">${esc(s.isManual ? s.name : acc)}</div>
                              ${
                                isIgnored
                                  ? `<span class="lr-badge" style="font-size:0.7rem;flex-shrink:0;">Ignoré</span>`
                                  : ""
                              }
                            </div>
                            <small class="tnum">${subParts.join(" · ")}</small>
                          </div>
                          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;max-width:100%;margin-left:auto;">
                            ${
                              s.isManual
                                ? `<span class="lr-badge">Manuel</span>`
                                : `${
                                    s.stableId
                                      ? `<button type="button" class="btn btn-ghost btn-icon" style="width:28px;height:28px;" data-api-rename-acc="${esc(
                                          s.stableId
                                        )}" data-api-acc-label="${esc(
                                          acc
                                        )}" data-api-acc-iban="${esc(
                                          s.ibanMasked || ""
                                        )}" data-api-acc-bank="${esc(
                                          s.bankName || ""
                                        )}" data-api-acc-bal="${esc(
                                          balText
                                        )}" title="Renommer ce compte" aria-label="Renommer ${esc(
                                          acc
                                        )}">${ICONS.edit}</button>`
                                      : ""
                                  }<select data-source-account="${esc(s.id)}" aria-label="Compte pour ${esc(
                                    acc
                                  )}" style="width:auto;max-width:180px;min-width:0;padding:6px 28px 6px 10px;font-size:0.82rem;">
                                    ${accOpts
                                      .map(
                                        (a) =>
                                          `<option value="${esc(a)}" ${a === acc ? "selected" : ""}>${esc(a)}</option>`
                                      )
                                      .join("")}
                                    <option value="__NEW__">+ Nouveau compte…</option>
                                  </select>`
                            }
                            <button class="btn btn-ghost btn-icon" data-del-source="${esc(s.id)}" title="Supprimer localement">${ICONS.trash}</button>
                          </div>
                        </div>
                      `;
                    })
                    .join("")}
                </div>
              </div>`
            : ""
        }
      `
          : ""
      }
      ${embedded ? `</div>` : `</section>`}
  `;
}

function renderSettings() {
  const mode = getDataMode();
  const csvSources = state.sources.filter((s) => s.kind !== "api");
  const apiSources = state.sources.filter((s) => s.kind === "api");
  const ignoredSet = new Set(getApiConfig().ignoredAccounts || []);
  const ignoredCsvSet = new Set(getIgnoredCsvSources());
  const activeApiCount = apiSources.filter((s) => s.isManual || !ignoredSet.has(s.stableId)).length;
  const activeCsvCount = csvSources.filter((s) => s.isManual || !ignoredCsvSet.has(s.id)).length;
  const theme = state.prefs.theme || "auto";
  const expCats = getCategories("exp", state.prefs, false);
  const incCats = getCategories("inc", state.prefs, false);
  const catFlow = state.catMgrFlow === "inc" ? "inc" : "exp";
  const managedCats = catFlow === "inc" ? incCats : expCats;
  const fallbackName = catFlow === "inc" ? DEFAULT_FALLBACK_INCOME : DEFAULT_FALLBACK_EXPENSE;
  const catCounts = new Map();
  for (const t of state.dataset.txs) {
    if (t.flow === catFlow) {
      catCounts.set(t.category, (catCounts.get(t.category) || 0) + 1);
    }
  }
  const hasModDefaults = hasModifiedDefaultCategories(catFlow, state.prefs);

  const budgets = state.prefs.budgets || {};
  const customRules = state.prefs.rules || {};
  const ruleCat = expCats.includes(state.ruleEditCat) ? state.ruleEditCat : (expCats[0] || "");
  const customKws = (ruleCat && customRules[ruleCat]) || [];
  const fmtRelayDate = (iso) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  };

  const csvBodyHtml = `
    <div class="opt" style="flex-wrap:wrap;gap:8px;">
      <span>Compte par défaut à l'import</span>
      <select id="import-account-select" style="width:auto;max-width:100%;min-width:0;">
        ${Array.from(new Set([...getAllKnownAccounts(), state.prefs.defaultImportAccount || "Compte principal"]))
          .map(
            (a) =>
              `<option value="${esc(a)}" ${
                a === (state.prefs.defaultImportAccount || "Compte principal") ? "selected" : ""
              }>${esc(a)}</option>`
          )
          .join("")}
      </select>
    </div>
    <div class="lr-dropzone" id="settings-dropzone" role="button" tabindex="0">
      ${ICONS.upload}
      <div style="font-weight:600;">Ajouter des relevés bancaires (.csv)</div>
      <small>Détection automatique UTF-8 / Windows-1252, séparateur et colonnes</small>
      <input type="file" accept="*/*" multiple id="settings-file-input" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none;" />
    </div>

    ${
      csvSources.length
        ? `<div class="lr-list">
            ${csvSources
              .map((s) => {
                const acc = s.account || (s.isManual ? "Espèces" : "Compte principal");
                const accOpts = Array.from(new Set([...getAllKnownAccounts(), acc]));
                const isIgnored = !s.isManual && ignoredCsvSet.has(s.id);
                const relayReport =
                  mode === "mixed" && !isIgnored ? state.mixedCsvReport.get(s.id) : null;
                const relayInfoTxt =
                  relayReport && relayReport.totalDropped > 0
                    ? ` · Relais API dès le ${esc(fmtRelayDate(relayReport.cutoffDate))} (${relayReport.totalDropped} op. masquée${relayReport.totalDropped > 1 ? "s" : ""}${
                        relayReport.droppedBoundary > 0
                          ? ` dont ${relayReport.droppedBoundary} frontière`
                          : ""
                      })`
                    : "";
                return `
              <div class="opt lr-api-acc-row ${isIgnored ? "is-ignored" : ""}" style="flex-wrap:wrap;gap:8px;">
                <div style="min-width:0;flex:1;">
                  <div style="display:flex;align-items:center;gap:6px;min-width:0;">
                    <div class="item-title">${esc(s.name)}</div>
                    ${
                      isIgnored
                        ? `<span class="lr-badge" style="font-size:0.7rem;flex-shrink:0;">Ignoré</span>`
                        : relayReport && relayReport.totalDropped > 0
                        ? `<span class="lr-badge ok" style="font-size:0.7rem;flex-shrink:0;">Relais API</span>`
                        : ""
                    }
                  </div>
                  <small class="tnum">${s.rows.length} opération${s.rows.length > 1 ? "s" : ""}${relayInfoTxt}</small>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;max-width:100%;margin-left:auto;">
                  ${
                    s.isManual
                      ? `<span class="lr-badge">Manuel</span>`
                      : `<select data-source-account="${esc(s.id)}" aria-label="Compte pour ${esc(s.name)}" style="width:auto;max-width:180px;min-width:0;padding:6px 28px 6px 10px;font-size:0.82rem;">
                          ${accOpts.map((a) => `<option value="${esc(a)}" ${a === acc ? "selected" : ""}>${esc(a)}</option>`).join("")}
                          <option value="__NEW__">+ Nouveau compte…</option>
                        </select>
                        <button type="button" class="lr-toggle ${isIgnored ? "" : "on"}" data-csv-toggle-src="${esc(
                          s.id
                        )}" data-csv-label="${esc(s.name)}" role="switch" aria-checked="${
                          isIgnored ? "false" : "true"
                        }" title="${
                          isIgnored ? "Activer ce fichier CSV" : "Ignorer ce fichier CSV"
                        }" aria-label="${isIgnored ? "Activer" : "Ignorer"} ${esc(s.name)}"></button>`
                  }
                  <button class="btn btn-ghost btn-icon" data-del-source="${esc(s.id)}" title="Supprimer">${ICONS.trash}</button>
                </div>
              </div>
            `;
              })
              .join("")}
          </div>`
        : ""
    }
  `;

  const mixedBannerHtml =
    mode === "mixed" && state.mixedRelaySummary.length > 0
      ? `
        <div class="banner" style="flex-direction:column;align-items:flex-start;gap:4px;margin-top:8px;">
          <div style="font-weight:600;font-size:0.84rem;">Coupure automatique CSV → API active</div>
          ${state.mixedRelaySummary
            .map(
              (r) =>
                `<small class="tnum">${esc(r.account)} : API dès le ${esc(
                  fmtRelayDate(r.cutoffDate)
                )} · ${r.totalDropped} ligne${r.totalDropped > 1 ? "s" : ""} CSV masquée${
                  r.totalDropped > 1 ? "s" : ""
                }${
                  r.droppedBoundary > 0 ? ` (dont ${r.droppedBoundary} frontière ±2 j)` : ""
                }</small>`
            )
            .join("")}
          <small>Vos fichiers CSV locaux restent intacts et réversibles à 100 %.</small>
        </div>
      `
      : `<small>Utilisez CSV ou API séparément, ou combinez-les en mode Mixte avec relais automatique par date (catégories, règles et budgets partagés).</small>`;

  return `
    <section class="lr-section">
      <h2>Mode de données</h2>
      <div class="lr-mode-switch" role="group" aria-label="Source de données active">
        <button type="button" class="lr-mode-btn ${mode === "csv" ? "active" : ""}" data-set-mode="csv">
          <span>CSV</span>
          <small>${activeCsvCount} source${activeCsvCount > 1 ? "s" : ""}</small>
        </button>
        <button type="button" class="lr-mode-btn ${mode === "api" ? "active" : ""}" data-set-mode="api">
          <span>API</span>
          <small>${activeApiCount} compte${activeApiCount > 1 ? "s" : ""}</small>
        </button>
        <button type="button" class="lr-mode-btn ${mode === "mixed" ? "active" : ""}" data-set-mode="mixed">
          <span>Mixte</span>
          <small>${activeCsvCount + activeApiCount} actif${activeCsvCount + activeApiCount > 1 ? "s" : ""}</small>
        </button>
      </div>
      ${mixedBannerHtml}
    </section>

    ${
      mode === "mixed"
        ? `
      ${renderApiSettingsSection(apiSources, false)}
      <section class="lr-section">
        <h2>Relevés CSV (Mode Mixte)</h2>
        ${csvBodyHtml}
      </section>
    `
        : mode === "api"
        ? `
      ${renderApiSettingsSection(apiSources, false)}
      <section class="lr-section">
        <h2>Relevés CSV (Mode CSV)</h2>
        <details class="lr-card" id="csv-settings-details" style="padding:14px 16px;" ${state._csvSettingsOpen ? "open" : ""}>
          <summary style="cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center;">
            <span>Gérer les fichiers CSV</span>
            <small class="tnum">${activeCsvCount} actif${activeCsvCount > 1 ? "s" : ""}</small>
          </summary>
          <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px;">
            ${csvBodyHtml}
          </div>
        </details>
      </section>
    `
        : `
      <section class="lr-section">
        <h2>Importer des CSV</h2>
        ${csvBodyHtml}
      </section>
      <section class="lr-section">
        <h2>Connexion bancaire (Mode API)</h2>
        <details class="lr-card" id="api-section-details" style="padding:14px 16px;" ${state._apiSectionOpen ? "open" : ""}>
          <summary style="cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center;">
            <span>Relais Cloudflare · Enable Banking</span>
            <span class="lr-badge ${isApiConfigured() ? "ok" : ""}">${isApiConfigured() ? "Configuré" : "Optionnel"}</span>
          </summary>
          <div style="margin-top:12px;display:flex;flex-direction:column;gap:12px;">
            ${renderApiSettingsSection(apiSources, true)}
          </div>
        </details>
      </section>
    `
    }

    <section class="lr-section">
      <h2>Apparence LaRuche</h2>
      <div class="opt" style="flex-wrap:wrap;gap:8px;">
        <span>Thème de l'interface</span>
        <select id="select-theme" style="width:auto;max-width:100%;min-width:0;">
          <option value="auto" ${theme === "auto" ? "selected" : ""}>Auto (Système)</option>
          <option value="dark" ${theme === "dark" ? "selected" : ""}>Sombre</option>
          <option value="light" ${theme === "light" ? "selected" : ""}>Clair</option>
        </select>
      </div>
    </section>

    <section class="lr-section">
      <h2>Sécurité (Code PIN)</h2>
      ${
        isPinEnabled()
          ? `<div class="opt" style="flex-wrap:wrap;gap:8px;">
              <div>
                <div style="font-weight:600;">Code PIN activé</div>
                <small>Verrouillage automatique à l'ouverture</small>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary" id="btn-pin-lock" style="padding:6px 10px;font-size:0.82rem;">Verrouiller</button>
                <button type="button" class="btn btn-secondary" id="btn-pin-change" style="padding:6px 10px;font-size:0.82rem;">Modifier</button>
                <button type="button" class="btn btn-ghost" id="btn-pin-disable" style="padding:6px 10px;font-size:0.82rem;color:var(--bad);">Désactiver</button>
              </div>
            </div>`
          : `<div class="opt">
              <div>
                <div style="font-weight:600;">Verrouillage par code PIN</div>
                <small>Protège l'accès avec un code à 4 chiffres</small>
              </div>
              <button type="button" class="btn btn-primary" id="btn-pin-enable" style="flex-shrink:0;">Activer</button>
            </div>`
      }
    </section>

    ${(() => {
      const managedAccounts = getManagedAccounts();
      const accCounts = new Map();
      for (const t of state.dataset.txs) {
        accCounts.set(t.account, (accCounts.get(t.account) || 0) + 1);
      }
      return `
        <section class="lr-section">
          <h2>Comptes</h2>
          <details class="lr-card" id="accounts-details" style="padding:14px 16px;" ${state._accountsOpen ? "open" : ""}>
            <summary style="cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center;">
              <span>Gérer les comptes</span>
              <small class="tnum">${managedAccounts.length} compte${managedAccounts.length > 1 ? "s" : ""}</small>
            </summary>
            <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;gap:8px;">
                <input type="text" id="accmgr-new-input" placeholder="Nouveau compte (ex. Compte joint, Revolut…)" style="flex:1;min-width:0;" />
                <button class="btn btn-primary" id="accmgr-add-btn" type="button" style="flex-shrink:0;">Ajouter</button>
              </div>
              <div class="lr-list">
                ${managedAccounts
                  .map((acc) => {
                    const cnt = accCounts.get(acc) || 0;
                    return `
                      <div class="opt" style="padding:10px 12px;">
                        <div style="min-width:0;flex:1;">
                          <div class="item-title">${esc(acc)}</div>
                          <small class="tnum">${cnt} opération${cnt > 1 ? "s" : ""}</small>
                        </div>
                        <div style="display:flex;gap:4px;flex-shrink:0;">
                          <button type="button" class="btn btn-ghost btn-icon" data-acc-rename="${esc(acc)}" title="Renommer" aria-label="Renommer ${esc(acc)}">${ICONS.edit}</button>
                          ${
                            managedAccounts.length > 1
                              ? `<button type="button" class="btn btn-ghost btn-icon" data-acc-delete="${esc(acc)}" title="Supprimer" aria-label="Supprimer ${esc(acc)}">${ICONS.trash}</button>`
                              : ""
                          }
                        </div>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          </details>
        </section>
      `;
    })()}

    <section class="lr-section">
      <h2>Catégories</h2>
      <details class="lr-card" id="cats-details" style="padding:14px 16px;" ${state._catsOpen ? "open" : ""}>
        <summary style="cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center;">
          <span>Gérer les catégories</span>
          <small class="tnum">${expCats.length} dép. · ${incCats.length} rev.</small>
        </summary>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px;">
          <div class="lr-period-bar">
            <button type="button" class="lr-chip ${catFlow === "exp" ? "active" : ""}" data-catmgr-flow="exp">Dépenses (${expCats.length})</button>
            <button type="button" class="lr-chip ${catFlow === "inc" ? "active" : ""}" data-catmgr-flow="inc">Revenus (${incCats.length})</button>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button type="button" class="item-icon clickable ${catFlow === "inc" ? "in" : ""} ${getIconToneClass(
              state.catMgrNewIcon || "arrow"
            )}" id="catmgr-icon-btn" title="Choisir un symbole" aria-label="Choisir un symbole pour la nouvelle catégorie" aria-expanded="${
              state._catMgrIconPickerOpen ? "true" : "false"
            }">${getCategoryIconSvg(state.catMgrNewIcon || "arrow", catFlow)}</button>
            <input type="text" id="catmgr-new-input" placeholder="Nouvelle catégorie (${catFlow === "inc" ? "revenu" : "dépense"})…" style="flex:1;min-width:0;" />
            <button class="btn btn-primary" id="catmgr-add-btn" type="button" style="flex-shrink:0;">Ajouter</button>
          </div>
          ${
            state._catMgrIconPickerOpen
              ? `<div id="catmgr-icon-picker" class="lr-card" style="padding:10px 12px;border-radius:14px;background:var(--bg);display:flex;flex-direction:column;gap:8px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <small style="font-weight:600;color:var(--text);">Banque de symboles</small>
                    <small>${
                      state.catMgrNewIcon
                        ? esc(getCategoryIconMeta(state.catMgrNewIcon).label)
                        : "Auto selon le nom"
                    }</small>
                  </div>
                  ${renderIconBankGridHtml({
                    selectedId: state.catMgrNewIcon || "arrow",
                    flow: catFlow,
                    dataAttr: "data-catmgr-pick-icon",
                  })}
                </div>`
              : ""
          }
          <div class="lr-list">
            ${
              managedCats.length === 0
                ? `<small>Aucune catégorie. Ajoutez-en une ci-dessus ou rétablissez les catégories par défaut.</small>`
                : managedCats
                    .map((cat) => {
                      const cnt = catCounts.get(cat) || 0;
                      return `
                        <div class="opt" style="padding:10px 12px;">
                          <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                            <button type="button" class="item-icon clickable ${
                              catFlow === "inc" ? "in" : ""
                            } ${getCatToneClass(cat, catFlow)}" data-cat-edit="${esc(cat)}" title="Modifier le symbole ou le nom" aria-label="Modifier ${esc(
                        cat
                      )}">${renderCatIconSvg(cat, catFlow)}</button>
                            <div style="min-width:0;flex:1;">
                              <div class="item-title">${esc(cat)}</div>
                              <small class="tnum">${cnt} opération${cnt > 1 ? "s" : ""}</small>
                            </div>
                          </div>
                          <div style="display:flex;gap:4px;flex-shrink:0;">
                            <button type="button" class="btn btn-ghost btn-icon" data-cat-rename="${esc(cat)}" title="Modifier nom et symbole" aria-label="Modifier ${esc(cat)}">${ICONS.edit}</button>
                            <button type="button" class="btn btn-ghost btn-icon" data-cat-delete="${esc(cat)}" title="Supprimer" aria-label="Supprimer ${esc(cat)}">${ICONS.trash}</button>
                          </div>
                        </div>
                      `;
                    })
                    .join("")
            }
          </div>
          <small>Les opérations non classées vont automatiquement dans « ${esc(fallbackName)} ».</small>
          ${
            hasModDefaults
              ? `<button class="btn btn-secondary" id="catmgr-restore-btn" type="button">Rétablir les catégories par défaut</button>`
              : ""
          }
        </div>
      </details>
    </section>

    <section class="lr-section">
      <h2>Budgets mensuels (€)</h2>
      <div class="lr-list">
        ${expCats
          .map(
            (cat) => `
          <div class="opt">
            <span style="display:inline-flex;align-items:center;gap:8px;min-width:0;flex:1;">
              <span class="lr-cat-inline-icon ${getCatToneClass(cat, "exp")}">${renderCatIconSvg(cat, "exp")}</span>
              <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(cat)}</span>
            </span>
            <input type="number" min="0" step="10" placeholder="0" data-budget-cat="${esc(cat)}" value="${
              budgets[cat] || ""
            }" style="width:100px;flex-shrink:0;text-align:right;" />
          </div>
        `
          )
          .join("")}
      </div>
    </section>

    <section class="lr-section">
      <h2>Règles par mots-clés</h2>
      <details class="lr-card" id="rules-details" style="padding:14px 16px;" ${state._rulesOpen ? "open" : ""}>
        <summary style="cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center;">
          <span>Mots-clés personnalisés</span>
          <small>${Object.values(customRules).reduce((s, a) => s + a.length, 0)} règle(s)</small>
        </summary>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px;">
          ${
            expCats.length
              ? `<select id="rule-cat-select">
                  ${expCats.map((c) => `<option value="${esc(c)}" ${c === ruleCat ? "selected" : ""}>${esc(c)}</option>`).join("")}
                </select>
                <div style="display:flex;gap:8px;">
                  <input type="text" id="rule-kw-input" placeholder="Ajouter un mot-clé (ex. picard)" style="flex:1;min-width:0;" />
                  <button class="btn btn-primary" id="rule-kw-add" type="button" style="flex-shrink:0;">Ajouter</button>
                </div>
                ${
                  customKws.length
                    ? `<div style="display:flex;flex-wrap:wrap;gap:6px;">
                        ${customKws
                          .map(
                            (kw) =>
                              `<button class="lr-chip" data-del-kw="${esc(kw)}" title="Supprimer">${esc(kw)} ×</button>`
                          )
                          .join("")}
                      </div>`
                    : `<small>Aucun mot-clé personnalisé pour cette catégorie (les règles par défaut restent actives).</small>`
                }`
              : `<small>Créez d'abord une catégorie de dépenses pour ajouter des règles par mots-clés.</small>`
          }
        </div>
      </details>
    </section>

    <section class="lr-section">
      <h2>Alias de marchands</h2>
      <details class="lr-card" id="aliases-details" style="padding:14px 16px;" ${state._aliasesOpen ? "open" : ""}>
        <summary style="cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center;">
          <span>Renommage automatique</span>
          <small class="tnum">${Object.keys(state.prefs.aliases || {}).length} alias</small>
        </summary>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <input type="text" id="alias-pat-input" placeholder="Texte contenu (ex. amzn mktp)" style="flex:1;min-width:130px;" />
            <input type="text" id="alias-name-input" placeholder="Nom affiché (ex. Amazon)" style="flex:1;min-width:130px;" />
            <button class="btn btn-primary" id="alias-add-btn" type="button" style="flex-shrink:0;">Ajouter</button>
          </div>
          ${
            Object.keys(state.prefs.aliases || {}).length
              ? `<div class="lr-list">
                  ${Object.entries(state.prefs.aliases || {})
                    .sort((a, b) => a[1].localeCompare(b[1], "fr"))
                    .map(
                      ([pat, target]) => `
                        <div class="opt" style="padding:8px 10px;">
                          <div style="min-width:0;flex:1;">
                            <div style="font-weight:600;font-size:0.86rem;">${esc(target)}</div>
                            <small style="word-break:break-word;">contient « ${esc(pat)} »</small>
                          </div>
                          <button type="button" class="btn btn-ghost btn-icon" data-del-alias="${esc(
                            pat
                          )}" title="Supprimer">${ICONS.trash}</button>
                        </div>
                      `
                    )
                    .join("")}
                </div>`
              : `<small>Renommez automatiquement les libellés bancaires illisibles (ex. CB*AMZN MKTP → Amazon).</small>`
          }
        </div>
      </details>
    </section>

    <section class="lr-section">
      <h2>Sauvegarde locale</h2>
      <div class="lr-grid">
        <button class="btn btn-secondary" id="btn-export-json">Exporter (.json)</button>
        <label class="btn btn-secondary" style="cursor:pointer;">
          Restaurer (.json)
          <input type="file" accept=".json" hidden id="input-import-json" />
        </label>
      </div>
      ${
        state.sources.length
          ? `<button class="btn btn-danger" id="btn-clear-all">Effacer toutes les données</button>`
          : ""
      }
      ${
        isStandalonePWA()
          ? `<small style="text-align:center;display:block;color:var(--ok);">Application installée (mode autonome)</small>`
          : window.__deferredInstallPrompt
          ? `<button class="btn btn-primary" id="btn-install-app">Installer l'application (PWA)</button>`
          : `<small style="text-align:center;display:block;">Pour installer : Chrome Android → menu ⋮ → « Ajouter à l'écran d'accueil » → « Installer » (iOS : Partager → Sur l'écran d'accueil)</small>`
      }
      <button class="btn btn-secondary" id="btn-update-sw">Mettre à jour l'application (vider le cache)</button>
      <small style="text-align:center;display:block;margin-top:4px;">Mbongo PWA · v48</small>
    </section>
  `;
}

function openRenameCatModal(flow, catName) {
  const initialIcon = resolveCategoryIconId(catName, flow, state.prefs);
  let selectedIcon = initialIcon;

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div>
      <h2>Modifier la catégorie</h2>
      <div style="font-weight:700;margin-top:4px;">${esc(catName)}</div>
      <small>Les opérations, budgets, remboursements et règles associés suivront automatiquement.</small>
    </div>
    <div>
      <small>Nom</small>
      <input type="text" id="rename-cat-input" value="${esc(catName)}" style="margin-top:4px;" />
    </div>
    <div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
        <small>Symbole</small>
        <small id="rename-cat-icon-name">${esc(getCategoryIconMeta(selectedIcon).label)}</small>
      </div>
      ${renderIconBankGridHtml({
        selectedId: selectedIcon,
        flow,
        dataAttr: "data-modal-cat-icon",
      })}
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="rename-cat-cancel" type="button">Annuler</button>
      <button class="btn btn-primary" id="rename-cat-save" type="button">Enregistrer</button>
    </div>
  `;
  openModal();

  const iconNameEl = document.getElementById("rename-cat-icon-name");
  modal.querySelectorAll("[data-modal-cat-icon]").forEach((btn) => {
    btn.onclick = () => {
      selectedIcon = btn.dataset.modalCatIcon;
      modal.querySelectorAll("[data-modal-cat-icon]").forEach((b) => {
        const isAct = b.dataset.modalCatIcon === selectedIcon;
        b.classList.toggle("active", isAct);
        b.setAttribute("aria-selected", isAct ? "true" : "false");
      });
      if (iconNameEl) {
        iconNameEl.textContent = getCategoryIconMeta(selectedIcon).label;
      }
    };
  });

  const input = document.getElementById("rename-cat-input");
  input.focus();
  input.select();

  const submit = () => {
    const res = renameCategory(state.prefs, flow, catName, input.value);
    if (!res.ok) {
      toast(res.error);
      input.focus();
      return;
    }
    const finalName = res.name;
    const iconChanged = selectedIcon !== initialIcon;
    if (iconChanged) {
      setCategoryIcon(state.prefs, finalName, selectedIcon);
    }
    if (!res.unchanged || iconChanged) {
      if (!res.unchanged) {
        if (state.categoryFilter === catName) state.categoryFilter = finalName;
        if (state.ruleEditCat === catName) state.ruleEditCat = finalName;
      }
      savePrefs(state.prefs);
      state._catsOpen = true;
      closeModal();
      rebuild();
      toast(
        !res.unchanged
          ? `Catégorie mise à jour : ${finalName}`
          : `Symbole mis à jour : ${finalName}`
      );
    } else {
      closeModal();
    }
  };

  document.getElementById("rename-cat-cancel").onclick = closeModal;
  document.getElementById("rename-cat-save").onclick = submit;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };
}

function openDeleteCatModal(flow, catName) {
  const fb = flow === "inc" ? DEFAULT_FALLBACK_INCOME : DEFAULT_FALLBACK_EXPENSE;
  const affectedCount = state.dataset.txs.filter((t) => t.flow === flow && t.category === catName).length;
  const otherCats = getCategories(flow, state.prefs, false).filter((c) => c !== catName);

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div>
      <h2>Supprimer la catégorie</h2>
      <div style="font-weight:700;margin-top:4px;">${esc(catName)}</div>
      <small class="tnum">${
        affectedCount > 0
          ? `${affectedCount} opération${affectedCount > 1 ? "s utilisent" : " utilise"} actuellement cette catégorie.`
          : "Aucune opération n'utilise actuellement cette catégorie."
      }</small>
    </div>
    <div>
      <small>Réaffecter les opérations vers</small>
      <select id="del-cat-target" style="margin-top:4px;">
        <option value="${esc(fb)}">${esc(fb)} (par défaut)</option>
        ${otherCats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
      </select>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="del-cat-cancel" type="button">Annuler</button>
      <button class="btn btn-danger" id="del-cat-confirm" type="button">Supprimer</button>
    </div>
  `;
  openModal();

  document.getElementById("del-cat-cancel").onclick = closeModal;
  document.getElementById("del-cat-confirm").onclick = () => {
    const prevPrefs = clonePrefs();
    const target = document.getElementById("del-cat-target").value;
    const res = deleteCategory(state.prefs, flow, catName, target, state.dataset.txs);
    if (!res.ok) {
      toast(res.error);
      return;
    }
    if (state.categoryFilter === catName) state.categoryFilter = "ALL";
    if (state.ruleEditCat === catName) state.ruleEditCat = "";
    savePrefs(state.prefs);
    state._catsOpen = true;
    closeModal();
    rebuild();
    toast(`Catégorie « ${catName} » supprimée`, () => {
      state.prefs = prevPrefs;
      savePrefs(state.prefs);
      rebuild();
    });
  };
}

function openCatFilterModal() {
  const allCats = Array.from(
    new Set([
      ...getCategories("exp", state.prefs, true),
      ...getCategories("inc", state.prefs, true),
      ...state.dataset.txs.map((t) => t.category),
    ])
  ).sort((a, b) => a.localeCompare(b, "fr"));
  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h2>Filtrer par catégorie</h2>
      <button class="btn btn-ghost" id="cat-filter-close" style="padding:4px 8px;">Fermer</button>
    </div>
    <div class="lr-cat-list" style="max-height:55vh;">
      <button type="button" class="lr-cat-opt ${state.categoryFilter === "ALL" ? "active" : ""}" data-pick-filter="ALL">
        <span>Toutes les catégories</span>
        ${state.categoryFilter === "ALL" ? ICONS.check : ""}
      </button>
      ${allCats
        .map(
          (c) => `
        <button type="button" class="lr-cat-opt ${state.categoryFilter === c ? "active" : ""}" data-pick-filter="${esc(c)}">
          <span>${esc(c)}</span>
          ${state.categoryFilter === c ? ICONS.check : ""}
        </button>
      `
        )
        .join("")}
    </div>
  `;
  openModal();
  document.getElementById("cat-filter-close").onclick = closeModal;
  modal.querySelectorAll("[data-pick-filter]").forEach((el) => {
    el.onclick = () => {
      state.categoryFilter = el.dataset.pickFilter;
      closeModal();
      render();
    };
  });
}

function openTxModal(tx) {
  const isPriv = !!state.prefs.private;
  const baseCats = getCategories(tx.flow, state.prefs, true);
  const cats = Array.from(new Set([...baseCats, tx.category].filter(Boolean)));

  const buildBadgesHtml = (t) => {
    const tType = t.flow === "inc" ? "Revenu" : t.recurring ? "Récurrent" : "Ponctuel";
    const tFixed = t.recurring || isFixedCategory(t.category, state.prefs);
    const tNature =
      t.flow === "inc"
        ? "Entrée"
        : isSavingsCategory(t.category, state.prefs)
        ? "Épargne / Interne"
        : tFixed
        ? "Charge fixe"
        : "Dépense variable";
    return `
      <span class="lr-badge ${t.flow === "inc" || t.recurring ? "ok" : ""}">${esc(tType)}</span>
      <span class="lr-badge">${esc(tNature)}</span>
      ${t.internalTransfer ? `<span class="lr-badge">Virement interne${t.transferPeerAccount ? ` ↔ ${esc(t.transferPeerAccount)}` : ""}</span>` : ""}
      ${t.refundCat ? `<span class="lr-badge ok">Remb. ${esc(t.refundCat)}</span>` : ""}
    `;
  };

  const sub = tx.flow === "exp"
    ? state.dataset.subscriptions.find((s) => s.norm === tx.norm && s.active) ||
      state.dataset.subscriptions.find((s) => s.norm === tx.norm)
    : null;

  const similar = state.dataset.txs.filter((t) => t.norm === tx.norm && t.id !== tx.id);
  const similarTotal = similar.reduce((s, t) => s + Math.abs(t.amount), Math.abs(tx.amount));
  const tagsStr = (tx.tags || []).join(", ");
  let currentCat = tx.category;

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
      <div style="display:flex;align-items:flex-start;gap:10px;min-width:0;">
        ${renderTxIconHtml(tx, { style: "margin-top:2px;", id: "modal-tx-icon" })}
        <div style="min-width:0;">
          <h2>Détail de l'opération</h2>
          <div id="modal-tx-title" style="font-weight:700;font-size:1.08rem;margin-top:3px;word-break:break-word;">${esc(tx.label)}</div>
          <small id="modal-raw-label" style="display:${
            tx.rawLabel && tx.rawLabel !== tx.label ? "block" : "none"
          };opacity:0.75;">${
            tx.rawLabel && tx.rawLabel !== tx.label ? `Libellé banque : ${esc(tx.rawLabel)}` : ""
          }</small>
          <small id="modal-cat-reason">${esc(tx.catReason || "Classement automatique")}</small>
        </div>
      </div>
      <div class="tnum ${tx.flow === "inc" ? "ok" : "bad"}" style="font-size:1.25rem;font-weight:700;flex-shrink:0;">
        ${esc(fmtAmount(tx.amount, isPriv, tx.flow === "inc"))}
      </div>
    </div>

    <div id="modal-badges" style="display:flex;flex-wrap:wrap;gap:6px;">
      ${buildBadgesHtml(tx)}
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <div class="lr-card" style="padding:10px 12px;border-radius:14px;">
        <h2>Date</h2>
        <div class="tnum" style="font-weight:600;margin-top:2px;">${esc(tx.date.split("-").reverse().join("/"))}</div>
        <small id="modal-tx-account-meta">${esc(tx.account)} · ${esc(tx.sourceName)}</small>
      </div>
      <div class="lr-card" style="padding:10px 12px;border-radius:14px;">
        <h2>Occurrences</h2>
        <div class="tnum" style="font-weight:600;margin-top:2px;">${similar.length + 1}×</div>
        <small class="tnum">Total ${esc(fmtAmount(similarTotal, isPriv))}</small>
      </div>
    </div>

    ${
      sub
        ? `<div class="banner" style="padding:10px 14px;border-color:rgba(34,197,94,0.30);">
            <div>
              <div style="font-weight:600;">Abonnement ${esc(sub.cadence.toLowerCase())}</div>
              <small class="tnum">${sub.count}× · Coût annuel ${esc(fmtAmount(sub.annualCost, isPriv))}</small>
            </div>
            <small class="tnum ${sub.active ? "ok" : ""}" style="font-weight:600;">${sub.active ? `Prochain : ${esc(sub.nextDate.split("-").reverse().join("/"))}` : "Terminé"}</small>
          </div>`
        : ""
    }

    <div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <h2>Catégorie</h2>
        <button type="button" class="btn btn-ghost" id="modal-manage-cats" style="padding:2px 8px;font-size:0.78rem;">Gérer</button>
      </div>
      <button type="button" class="lr-select-btn" id="modal-cat-btn">
        <span id="modal-cat-label">${esc(currentCat)}</span>
        ${ICONS.chevron}
      </button>
      <div id="modal-cat-picker" style="display:none;margin-top:8px;">
        <div class="lr-cat-list" id="modal-cat-list">
          ${cats
            .map(
              (c) => `
            <button type="button" class="lr-cat-opt ${c === currentCat ? "active" : ""}" data-pick-cat="${esc(c)}">
              <span style="display:inline-flex;align-items:center;gap:8px;min-width:0;">
                <span class="lr-cat-inline-icon ${getCatToneClass(c, tx.flow)}">${renderCatIconSvg(c, tx.flow)}</span>
                <span>${esc(c)}</span>
              </span>
              ${c === currentCat ? ICONS.check : ""}
            </button>
          `
            )
            .join("")}
        </div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <input type="text" id="modal-new-cat" placeholder="Nouvelle catégorie…" />
          <button class="btn btn-primary" id="modal-new-cat-btn" type="button" style="flex-shrink:0;">Créer</button>
        </div>
      </div>
      ${tx.bankCat ? `<small style="display:block;margin-top:4px;">Catégorie banque : ${esc(tx.bankCat)}</small>` : ""}
    </div>

    ${
      tx.isManual
        ? `<div>
            <h2 style="margin-bottom:6px;">Compte</h2>
            <select id="modal-tx-account">
              ${getManagedAccounts()
                .map((a) => `<option value="${esc(a)}" ${a === tx.account ? "selected" : ""}>${esc(a)}</option>`)
                .join("")}
            </select>
          </div>`
        : ""
    }

    <div>
      <h2 style="margin-bottom:6px;">Alias marchand</h2>
      <div style="display:flex;gap:8px;align-items:center;">
        <input type="text" id="modal-alias-input" value="${esc(
          tx.aliasPattern ? tx.label : ""
        )}" placeholder="Renommer ce marchand (ex. Amazon, Carrefour…)" />
        <button type="button" class="btn btn-secondary" id="modal-alias-save" style="flex-shrink:0;">Appliquer</button>
        <button type="button" class="btn btn-ghost" id="modal-alias-clear" style="flex-shrink:0;color:var(--bad);display:${
          tx.aliasPattern ? "inline-flex" : "none"
        };">Retirer</button>
      </div>
      <small>Appliqué automatiquement à toutes les opérations similaires passées et futures.</small>
    </div>

    <div>
      <h2 style="margin-bottom:6px;">Tags</h2>
      <input type="text" id="modal-tags-input" placeholder="ex. vacances, pro (séparés par virgule)" value="${esc(tagsStr)}" />
    </div>

    ${
      tx.flow === "exp"
        ? `
      <div class="opt">
        <span>Marquer comme abonnement récurrent</span>
        <input type="checkbox" id="modal-rec-toggle" ${tx.recurring ? "checked" : ""} style="width:18px;height:18px;" />
      </div>`
        : `
      <div>
        <h2 style="margin-bottom:6px;">Remboursement</h2>
        <select id="modal-refund-select">
          <option value="">Non (revenu normal)</option>
          ${getCategories("exp", state.prefs, false)
            .map(
              (c) => `<option value="${esc(c)}" ${c === tx.refundCat ? "selected" : ""}>Déduire de : ${esc(c)}</option>`
            )
            .join("")}
        </select>
      </div>`
    }

    ${
      similar.length
        ? `<div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <h2>Historique marchand</h2>
              <small class="tnum">${similar.length} autre${similar.length > 1 ? "s" : ""}</small>
            </div>
            <div class="lr-list" style="max-height:130px;overflow-y:auto;">
              ${similar
                .slice(0, 6)
                .map(
                  (s) => `
                <div class="opt" style="padding:8px 10px;">
                  <small class="tnum">${esc(s.date.split("-").reverse().join("/"))}</small>
                  <small class="tnum ${s.flow === "inc" ? "ok" : ""}" style="font-weight:600;${s.flow === "exp" ? "color:var(--text);" : ""}">${esc(fmtAmount(s.amount, isPriv, s.flow === "inc"))}</small>
                </div>
              `
                )
                .join("")}
            </div>
          </div>`
        : ""
    }

    <div style="display:flex;gap:8px;justify-content:${tx.isManual ? "space-between" : "flex-end"};margin-top:4px;">
      ${tx.isManual ? `<button class="btn btn-danger" id="modal-del-manual" type="button">Supprimer</button>` : ""}
      <button class="btn btn-secondary" id="modal-close" type="button">Fermer</button>
    </div>
  `;

  openModal();

  const delManualBtn = document.getElementById("modal-del-manual");
  if (delManualBtn) {
    delManualBtn.onclick = async () => {
      await deleteManualTx(tx);
      closeModal();
    };
  }

  const txAccSel = document.getElementById("modal-tx-account");
  if (txAccSel) {
    txAccSel.onchange = async () => {
      const nextAcc = txAccSel.value;
      const manualSrc = state.sources.find((s) => s.id === getManualSourceId() || s.id === tx.sourceId);
      if (!manualSrc) return;
      const row = manualSrc.rows.find((r) => r.ref === tx.ref);
      if (!row) return;
      row.account = nextAcc;
      await saveSource(manualSrc);
      state.sources = await getAllSources();
      tx.account = nextAcc;
      const metaEl = document.getElementById("modal-tx-account-meta");
      if (metaEl) metaEl.textContent = `${nextAcc} · ${tx.sourceName}`;
      rebuild();
      toast(`Compte : ${nextAcc}`);
    };
  }

  const catBtn = document.getElementById("modal-cat-btn");
  const catLabel = document.getElementById("modal-cat-label");
  const catPicker = document.getElementById("modal-cat-picker");
  const catList = document.getElementById("modal-cat-list");
  const newCatInput = document.getElementById("modal-new-cat");
  const newCatBtn = document.getElementById("modal-new-cat-btn");
  const manageCatsBtn = document.getElementById("modal-manage-cats");
  const tagsInput = document.getElementById("modal-tags-input");
  const recEl = document.getElementById("modal-rec-toggle");
  const refundEl = document.getElementById("modal-refund-select");

  if (manageCatsBtn) {
    manageCatsBtn.onclick = () => {
      state.catMgrFlow = tx.flow;
      state._catsOpen = true;
      state.tab = "settings";
      closeModal();
      render();
      const el = document.getElementById("cats-details");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  }

  const catReasonEl = document.getElementById("modal-cat-reason");
  const badgesEl = document.getElementById("modal-badges");

  const renderModalCatList = () => {
    const liveCats = Array.from(new Set([...getCategories(tx.flow, state.prefs, true), currentCat].filter(Boolean)));
    catList.innerHTML = liveCats
      .map(
        (c) => `
      <button type="button" class="lr-cat-opt ${c === currentCat ? "active" : ""}" data-pick-cat="${esc(c)}">
        <span style="display:inline-flex;align-items:center;gap:8px;min-width:0;">
          <span class="lr-cat-inline-icon ${getCatToneClass(c, tx.flow)}">${renderCatIconSvg(c, tx.flow)}</span>
          <span>${esc(c)}</span>
        </span>
        ${c === currentCat ? ICONS.check : ""}
      </button>
    `
      )
      .join("");
    catList.querySelectorAll("[data-pick-cat]").forEach((el) => {
      el.onclick = () => applyCategory(el.dataset.pickCat);
    });
  };

  const txTitleEl = document.getElementById("modal-tx-title");
  const txIconEl = document.getElementById("modal-tx-icon");
  const rawLabelEl = document.getElementById("modal-raw-label");
  const aliasInput = document.getElementById("modal-alias-input");
  const aliasSaveBtn = document.getElementById("modal-alias-save");
  const aliasClearBtn = document.getElementById("modal-alias-clear");
  let activeAliasPattern = tx.aliasPattern || "";

  const refreshTxModal = () => {
    const fresh = state.dataset.txs.find((t) => t.id === tx.id);
    if (!fresh) return;
    currentCat = fresh.category;
    activeAliasPattern = fresh.aliasPattern || "";
    if (txTitleEl) txTitleEl.textContent = fresh.label;
    if (txIconEl) {
      txIconEl.className = getTxIconClass(fresh);
      txIconEl.innerHTML = getTxIconSvg(fresh);
    }
    if (rawLabelEl) {
      const showRaw = Boolean(fresh.rawLabel && fresh.rawLabel !== fresh.label);
      rawLabelEl.style.display = showRaw ? "block" : "none";
      rawLabelEl.textContent = showRaw ? `Libellé banque : ${fresh.rawLabel}` : "";
    }
    if (aliasInput) aliasInput.value = fresh.aliasPattern ? fresh.label : "";
    if (aliasClearBtn) aliasClearBtn.style.display = fresh.aliasPattern ? "inline-flex" : "none";
    catLabel.textContent = fresh.category;
    if (catReasonEl) catReasonEl.textContent = fresh.catReason || "Classement automatique";
    if (badgesEl) badgesEl.innerHTML = buildBadgesHtml(fresh);
    renderModalCatList();
  };

  if (aliasSaveBtn && aliasInput) {
    const saveAlias = () => {
      const pat = activeAliasPattern || tx.norm;
      const val = String(aliasInput.value || "").trim().replace(/\s+/g, " ");
      if (!val) {
        if (activeAliasPattern) {
          deleteMerchantAlias(state.prefs, activeAliasPattern);
          savePrefs(state.prefs);
          rebuild();
          refreshTxModal();
          toast("Alias marchand retiré");
        } else {
          toast("Saisissez un nom d'affichage pour ce marchand.");
          aliasInput.focus();
        }
        return;
      }
      const res = setMerchantAlias(state.prefs, pat, val);
      if (!res.ok) {
        toast(res.error);
        aliasInput.focus();
        return;
      }
      savePrefs(state.prefs);
      rebuild();
      refreshTxModal();
      toast(`Alias « ${res.name} » appliqué`);
    };
    aliasSaveBtn.onclick = saveAlias;
    aliasInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        saveAlias();
      }
    };
  }

  if (aliasClearBtn) {
    aliasClearBtn.onclick = () => {
      if (!activeAliasPattern) return;
      deleteMerchantAlias(state.prefs, activeAliasPattern);
      savePrefs(state.prefs);
      rebuild();
      refreshTxModal();
      toast("Alias marchand retiré");
    };
  }

  const applyCategory = (pickedCat) => {
    currentCat = pickedCat;
    catLabel.textContent = pickedCat;
    catPicker.style.display = "none";
    state.prefs.corrections = state.prefs.corrections || {};
    delete state.prefs.corrections[tx.id];
    state.prefs.corrections[tx.norm] = pickedCat;
    savePrefs(state.prefs);
    rebuild();
    refreshTxModal();
    toast(`Catégorie : ${pickedCat}`);
  };

  catBtn.onclick = () => {
    catPicker.style.display = catPicker.style.display === "none" ? "block" : "none";
  };

  renderModalCatList();

  const commitNewCat = () => {
    const res = addCategory(state.prefs, tx.flow, newCatInput.value);
    if (!res.ok) {
      if (res.reason === "name" && res.existing) {
        newCatInput.value = "";
        applyCategory(res.existing);
        toast(`Catégorie existante sélectionnée : ${res.existing}`);
        return;
      }
      toast(res.error);
      newCatInput.focus();
      return;
    }
    const finalCat = res.name;
    newCatInput.value = "";
    applyCategory(finalCat);
  };

  newCatBtn.onclick = commitNewCat;
  newCatInput.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitNewCat();
    }
  };

  tagsInput.onchange = () => {
    const parsedTags = tagsInput.value
      .split(",")
      .map((s) => s.trim().replace(/^#/, ""))
      .filter(Boolean);
    state.prefs.tags = state.prefs.tags || {};
    if (parsedTags.length) state.prefs.tags[tx.norm] = parsedTags;
    else delete state.prefs.tags[tx.norm];
    savePrefs(state.prefs);
    rebuild();
    refreshTxModal();
    toast("Tags enregistrés");
  };

  if (recEl) {
    recEl.onchange = () => {
      state.prefs.recFlags = state.prefs.recFlags || {};
      delete state.prefs.recFlags[tx.id];
      state.prefs.recFlags[tx.norm] = recEl.checked;
      savePrefs(state.prefs);
      rebuild();
      refreshTxModal();
      toast(recEl.checked ? "Marqué récurrent" : "Retiré des abonnements");
    };
  }

  if (refundEl) {
    refundEl.onchange = () => {
      state.prefs.refunds = state.prefs.refunds || {};
      if (refundEl.value) state.prefs.refunds[tx.norm] = refundEl.value;
      else delete state.prefs.refunds[tx.norm];
      savePrefs(state.prefs);
      rebuild();
      refreshTxModal();
      toast(refundEl.value ? `Remboursement → ${refundEl.value}` : "Revenu normal");
    };
  }

  document.getElementById("modal-close").onclick = closeModal;
}

async function deleteManualTx(tx) {
  const manualId = tx.sourceId || getManualSourceId();
  const manualSrc = state.sources.find((s) => s.id === manualId);
  if (!manualSrc) return;
  const prevSrc = JSON.parse(JSON.stringify(manualSrc));
  const prevPrefs = clonePrefs();
  manualSrc.rows = manualSrc.rows.filter((r) => r.ref !== tx.ref);
  if (manualSrc.rows.length === 0) {
    await deleteSource(manualId);
  } else {
    await saveSource(manualSrc);
  }
  if (state.prefs.corrections && tx.id in state.prefs.corrections) {
    delete state.prefs.corrections[tx.id];
    savePrefs(state.prefs);
  }
  state.sources = await getAllSources();
  rebuild();
  toast("Opération manuelle supprimée", async () => {
    await saveSource(prevSrc);
    state.prefs = prevPrefs;
    savePrefs(state.prefs);
    state.sources = await getAllSources();
    rebuild();
  });
}

function openManualTxModal() {
  let flow = "exp";
  const today = new Date().toISOString().slice(0, 10);
  const accounts = getAllKnownAccounts();
  const defaultAcc = state.selectedAccount !== "ALL" ? state.selectedAccount : "Espèces";

  const modal = document.getElementById("modal-content");
  const renderCatOptions = (fl) =>
    getCategories(fl, state.prefs, true)
      .map((c) => `<option value="${esc(c)}">${esc(c)}</option>`)
      .join("");

  modal.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <h2>Nouvelle opération</h2>
        <small>Saisie manuelle (espèces, remboursement, ajustement…)</small>
      </div>
      <button class="btn btn-ghost" id="manual-close" type="button" style="padding:4px 8px;">Fermer</button>
    </div>

    <div class="lr-period-bar">
      <button type="button" class="lr-chip active" data-manual-flow="exp">Dépense</button>
      <button type="button" class="lr-chip" data-manual-flow="inc">Revenu</button>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <div>
        <small>Montant (€)</small>
        <input type="number" id="manual-amount" step="0.01" min="0.01" placeholder="0,00" style="margin-top:4px;" />
      </div>
      <div>
        <small>Date</small>
        <input type="date" id="manual-date" value="${today}" style="margin-top:4px;" />
      </div>
    </div>

    <div>
      <small>Libellé</small>
      <input type="text" id="manual-label" placeholder="ex. Boulangerie, Marché, Vente…" style="margin-top:4px;" />
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
      <div>
        <small>Catégorie</small>
        <select id="manual-cat" style="margin-top:4px;">
          ${renderCatOptions(flow)}
        </select>
      </div>
      <div>
        <small>Compte</small>
        <select id="manual-account" style="margin-top:4px;">
          ${accounts.map((a) => `<option value="${esc(a)}" ${a === defaultAcc ? "selected" : ""}>${esc(a)}</option>`).join("")}
        </select>
      </div>
    </div>

    <div>
      <small>Tags (optionnel)</small>
      <input type="text" id="manual-tags" placeholder="ex. espèces, vacances" style="margin-top:4px;" />
    </div>

    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="manual-cancel" type="button">Annuler</button>
      <button class="btn btn-primary" id="manual-save" type="button">Enregistrer</button>
    </div>
  `;

  openModal();

  const amountEl = document.getElementById("manual-amount");
  const dateEl = document.getElementById("manual-date");
  const labelEl = document.getElementById("manual-label");
  const catEl = document.getElementById("manual-cat");
  const accEl = document.getElementById("manual-account");
  const tagsEl = document.getElementById("manual-tags");
  amountEl.focus();

  modal.querySelectorAll("[data-manual-flow]").forEach((btn) => {
    btn.onclick = () => {
      flow = btn.dataset.manualFlow;
      modal.querySelectorAll("[data-manual-flow]").forEach((b) => b.classList.toggle("active", b === btn));
      catEl.innerHTML = renderCatOptions(flow);
    };
  });

  const submit = async () => {
    const rawAmt = Number(String(amountEl.value).replace(",", "."));
    const label = labelEl.value.trim();
    const date = dateEl.value || today;
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) {
      toast("Saisissez un montant valide");
      amountEl.focus();
      return;
    }
    if (!label) {
      toast("Saisissez un libellé");
      labelEl.focus();
      return;
    }
    const signedAmount = flow === "exp" ? -Math.abs(rawAmt) : Math.abs(rawAmt);
    const ref = `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const row = {
      date,
      label,
      amount: signedAmount,
      bankCat: "",
      ref,
      account: accEl.value || "Espèces",
    };

    const manualId = getManualSourceId();
    const manualKind = getDataMode() === "api" ? "api" : "csv";
    const existing = state.sources.find((s) => s.id === manualId) || {
      id: manualId,
      kind: manualKind,
      name: "Saisie manuelle",
      account: "Espèces",
      isManual: true,
      importedAt: new Date().toISOString(),
      rows: [],
    };
    existing.kind = manualKind;
    existing.rows.push(row);
    await saveSource(existing);

    const tid = `ref:${ref}|${date}|${signedAmount.toFixed(2)}`;
    if (catEl.value) {
      state.prefs.corrections = state.prefs.corrections || {};
      state.prefs.corrections[tid] = catEl.value;
    }
    const parsedTags = tagsEl.value
      .split(",")
      .map((s) => s.trim().replace(/^#/, ""))
      .filter(Boolean);
    if (parsedTags.length) {
      state.prefs.tags = state.prefs.tags || {};
      state.prefs.tags[tid] = parsedTags;
    }
    savePrefs(state.prefs);

    state.sources = await getAllSources();
    closeModal();
    rebuild();
    toast(flow === "exp" ? "Dépense ajoutée" : "Revenu ajouté");
  };

  document.getElementById("manual-close").onclick = closeModal;
  document.getElementById("manual-cancel").onclick = closeModal;
  document.getElementById("manual-save").onclick = submit;
  labelEl.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };
}

function openBatchCatModal() {
  const selectedTxs = state.dataset.txs.filter((t) => state.batchSelected.has(t.id));
  if (!selectedTxs.length) return;
  const allInc = selectedTxs.every((t) => t.flow === "inc");
  const flow = allInc ? "inc" : "exp";
  const cats = getCategories(flow, state.prefs, true);

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <h2>Catégorie par lot</h2>
        <small class="tnum">${selectedTxs.length} opération${selectedTxs.length > 1 ? "s" : ""} sélectionnée${selectedTxs.length > 1 ? "s" : ""}</small>
      </div>
      <button class="btn btn-ghost" id="batch-cat-close" type="button" style="padding:4px 8px;">Fermer</button>
    </div>
    <div class="opt" style="padding:10px 12px;">
      <span style="font-size:0.86rem;">Appliquer aussi aux autres opérations des mêmes marchands</span>
      <input type="checkbox" id="batch-cat-apply-norm" style="width:18px;height:18px;flex-shrink:0;" />
    </div>
    <div class="lr-cat-list" style="max-height:50vh;">
      ${cats
        .map(
          (c) => `
        <button type="button" class="lr-cat-opt" data-batch-pick-cat="${esc(c)}">
          <span>${esc(c)}</span>
        </button>
      `
        )
        .join("")}
    </div>
  `;
  openModal();

  document.getElementById("batch-cat-close").onclick = closeModal;
  modal.querySelectorAll("[data-batch-pick-cat]").forEach((el) => {
    el.onclick = () => {
      const prevPrefs = clonePrefs();
      const picked = el.dataset.batchPickCat;
      const applyNorm = !!document.getElementById("batch-cat-apply-norm")?.checked;
      state.prefs.corrections = state.prefs.corrections || {};
      for (const t of selectedTxs) {
        if (applyNorm) {
          delete state.prefs.corrections[t.id];
          state.prefs.corrections[t.norm] = picked;
        } else {
          state.prefs.corrections[t.id] = picked;
        }
      }
      savePrefs(state.prefs);
      state.batchMode = false;
      state.batchSelected.clear();
      closeModal();
      rebuild();
      toast(`${selectedTxs.length} opération${selectedTxs.length > 1 ? "s" : ""} → ${picked}`, () => {
        state.prefs = prevPrefs;
        savePrefs(state.prefs);
        rebuild();
      });
    };
  });
}

function openBatchTagModal() {
  const selectedTxs = state.dataset.txs.filter((t) => state.batchSelected.has(t.id));
  if (!selectedTxs.length) return;

  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div>
      <h2>Ajouter un tag par lot</h2>
      <small class="tnum">${selectedTxs.length} opération${selectedTxs.length > 1 ? "s" : ""} sélectionnée${selectedTxs.length > 1 ? "s" : ""}</small>
    </div>
    <div>
      <small>Tag(s) à ajouter (séparés par virgule)</small>
      <input type="text" id="batch-tag-input" placeholder="ex. vacances, pro" style="margin-top:4px;" />
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="batch-tag-cancel" type="button">Annuler</button>
      <button class="btn btn-primary" id="batch-tag-save" type="button">Appliquer</button>
    </div>
  `;
  openModal();

  const input = document.getElementById("batch-tag-input");
  input.focus();

  const submit = () => {
    const newTags = input.value
      .split(",")
      .map((s) => s.trim().replace(/^#/, ""))
      .filter(Boolean);
    if (!newTags.length) {
      toast("Saisissez au moins un tag");
      input.focus();
      return;
    }
    const prevPrefs = clonePrefs();
    state.prefs.tags = state.prefs.tags || {};
    for (const t of selectedTxs) {
      const existing = state.prefs.tags[t.id] || t.tags || [];
      state.prefs.tags[t.id] = Array.from(new Set([...existing, ...newTags]));
    }
    savePrefs(state.prefs);
    state.batchMode = false;
    state.batchSelected.clear();
    closeModal();
    rebuild();
    toast(`Tag ajouté à ${selectedTxs.length} opération${selectedTxs.length > 1 ? "s" : ""}`, () => {
      state.prefs = prevPrefs;
      savePrefs(state.prefs);
      rebuild();
    });
  };

  document.getElementById("batch-tag-cancel").onclick = closeModal;
  document.getElementById("batch-tag-save").onclick = submit;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };
}

function openNewAccountModal(sourceId) {
  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div>
      <h2>Nouveau compte</h2>
      <small>Nommez le compte à associer à ce relevé bancaire.</small>
    </div>
    <div>
      <input type="text" id="new-account-input" placeholder="ex. Compte joint, Boursorama, Revolut…" />
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="new-account-cancel" type="button">Annuler</button>
      <button class="btn btn-primary" id="new-account-save" type="button">Enregistrer</button>
    </div>
  `;
  openModal();

  const input = document.getElementById("new-account-input");
  input.focus();

  const submit = async () => {
    const res = addManagedAccount(input.value);
    if (!res.ok) {
      toast(res.error);
      input.focus();
      return;
    }
    const src = state.sources.find((s) => s.id === sourceId);
    if (src) {
      src.account = res.name;
      if (src.kind === "api" && src.stableId) {
        state.prefs.apiConfig = state.prefs.apiConfig || {};
        state.prefs.apiConfig.accountNames = state.prefs.apiConfig.accountNames || {};
        state.prefs.apiConfig.accountNames[src.stableId] = res.name;
        savePrefs(state.prefs);
      }
      await saveSource(src);
      state.sources = await getAllSources();
    }
    closeModal();
    rebuild();
    toast(`Compte « ${res.name} » associé`);
  };

  document.getElementById("new-account-cancel").onclick = () => {
    closeModal();
    render();
  };
  document.getElementById("new-account-save").onclick = submit;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };
}

function openRenameApiAccountModal({
  stableId,
  currentName = "",
  ibanMasked = "",
  bankName = "",
  balanceText = "",
}) {
  if (!stableId) return;
  const metaParts = [bankName, ibanMasked, balanceText].filter(Boolean);
  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div>
      <h2>Renommer le compte</h2>
      ${metaParts.length ? `<small class="tnum">${esc(metaParts.join(" · "))}</small>` : ""}
    </div>
    <div>
      <small>Nom personnalisé dans Mbongo</small>
      <input type="text" id="rename-api-acc-input" value="${esc(
        currentName
      )}" placeholder="ex. N26 Principal, N26 Espaces…" style="margin-top:4px;" />
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="rename-api-acc-cancel" type="button">Annuler</button>
      <button class="btn btn-primary" id="rename-api-acc-save" type="button">Enregistrer</button>
    </div>
  `;
  openModal();

  const input = document.getElementById("rename-api-acc-input");
  input.focus();
  input.select();

  const submit = async () => {
    const newName = String(input.value || "").trim().replace(/\s+/g, " ");
    if (!newName) {
      toast("Saisissez un nom de compte.");
      input.focus();
      return;
    }

    const cfg = getApiConfig();
    state.prefs.apiConfig = {
      ...cfg,
      accountNames: {
        ...(cfg.accountNames || {}),
        [stableId]: newName,
      },
    };

    const src = state.sources.find(
      (s) => s.kind === "api" && (s.stableId === stableId || s.id === `api:${stableId}`)
    );
    const prevName = src?.account || currentName;

    if (src) {
      src.account = newName;
      if (Array.isArray(src.rows)) {
        for (const r of src.rows) {
          if (r.account) r.account = newName;
        }
      }
      await saveSource(src);
      state.sources = await getAllSources();
    }

    const otherUsesPrev = prevName
      ? state.sources.some((s) => s.kind === "api" && (s.account || "") === prevName)
      : false;

    const nextAccounts = new Set(state.prefs.accounts || []);
    if (prevName && prevName !== newName && !otherUsesPrev) {
      nextAccounts.delete(prevName);
    }
    nextAccounts.add(newName);
    state.prefs.accounts = Array.from(nextAccounts);

    if (prevName && prevName !== newName && !otherUsesPrev) {
      remapSubAccounts(prevName, newName);
    }

    if (prevName && state.selectedAccount === prevName && !otherUsesPrev) {
      state.selectedAccount = newName;
    }

    savePrefs(state.prefs);
    closeModal();
    rebuild();
    toast(`Compte renommé en « ${newName} »`);
  };

  document.getElementById("rename-api-acc-cancel").onclick = closeModal;
  document.getElementById("rename-api-acc-save").onclick = submit;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };
}

function openRenameAccountModal(accName) {
  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div>
      <h2>Renommer le compte</h2>
      <div style="font-weight:700;margin-top:4px;">${esc(accName)}</div>
      <small>Tous les relevés et opérations manuelles associés suivront automatiquement.</small>
    </div>
    <div>
      <small>Nouveau nom</small>
      <input type="text" id="rename-acc-input" value="${esc(accName)}" style="margin-top:4px;" />
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="rename-acc-cancel" type="button">Annuler</button>
      <button class="btn btn-primary" id="rename-acc-save" type="button">Enregistrer</button>
    </div>
  `;
  openModal();

  const input = document.getElementById("rename-acc-input");
  input.focus();
  input.select();

  const submit = async () => {
    const res = await renameManagedAccount(accName, input.value);
    if (!res.ok) {
      toast(res.error);
      input.focus();
      return;
    }
    closeModal();
    if (!res.unchanged) {
      state._accountsOpen = true;
      rebuild();
      toast(`Compte renommé en « ${res.name} »`);
    }
  };

  document.getElementById("rename-acc-cancel").onclick = closeModal;
  document.getElementById("rename-acc-save").onclick = submit;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };
}

function openDeleteAccountModal(accName) {
  const others = getManagedAccounts().filter((a) => a !== accName);
  if (!others.length) {
    toast("Impossible de supprimer le seul compte");
    return;
  }
  const affectedCount = state.dataset.txs.filter((t) => t.account === accName).length;
  const modal = document.getElementById("modal-content");
  modal.innerHTML = `
    <div>
      <h2>Supprimer le compte</h2>
      <div style="font-weight:700;margin-top:4px;">${esc(accName)}</div>
      <small>
        ${
          affectedCount
            ? `${affectedCount} opération${affectedCount > 1 ? "s" : ""} associée${affectedCount > 1 ? "s" : ""} sera${affectedCount > 1 ? "ont" : ""} déplacée${affectedCount > 1 ? "s" : ""} vers le compte choisi ci-dessous.`
            : "Aucune opération n'est actuellement associée à ce compte."
        }
      </small>
    </div>
    ${
      affectedCount
        ? `<div>
            <small>Réaffecter les opérations vers</small>
            <select id="del-acc-target" style="margin-top:4px;">
              ${others.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join("")}
            </select>
          </div>`
        : ""
    }
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-secondary" id="del-acc-cancel" type="button">Annuler</button>
      <button class="btn btn-danger" id="del-acc-confirm" type="button">Supprimer</button>
    </div>
  `;
  openModal();

  document.getElementById("del-acc-cancel").onclick = closeModal;
  document.getElementById("del-acc-confirm").onclick = async () => {
    const target = document.getElementById("del-acc-target")?.value || others[0];
    const { prevPrefs, prevSources } = await deleteManagedAccount(accName, target);
    closeModal();
    state._accountsOpen = true;
    rebuild();
    toast(`Compte « ${accName} » supprimé`, async () => {
      state.prefs = prevPrefs;
      savePrefs(state.prefs);
      for (const s of prevSources) {
        await saveSource(s);
      }
      state.sources = await getAllSources();
      state._accountsOpen = true;
      rebuild();
    });
  };
}

function bindViewEvents() {
  document.querySelectorAll("[data-month]").forEach((el) => {
    el.onclick = () => {
      state.selectedMonth = el.dataset.month;
      state._userPickedAll = state.selectedMonth === "ALL";
      render();
    };
  });

  document.querySelectorAll("[data-account]").forEach((el) => {
    el.onclick = () => {
      state.selectedAccount = el.dataset.account;
      render();
    };
  });

  document.querySelectorAll("[data-goto]").forEach((el) => {
    el.onclick = () => {
      state.tab = el.dataset.goto;
      render();
    };
  });

  document.querySelectorAll("[data-cat-filter]").forEach((el) => {
    el.onclick = () => {
      state.categoryFilter = el.dataset.catFilter;
      state.searchQuery = "";
      state.flowFilter = "ALL";
      state.tab = "txs";
      render();
    };
  });

  const catBtn = document.getElementById("tx-cat-btn");
  if (catBtn) {
    catBtn.onclick = openCatFilterModal;
  }

  const txSortSel = document.getElementById("tx-sort");
  if (txSortSel) {
    txSortSel.onchange = (e) => {
      state.txSort = e.target.value;
      render();
    };
  }

  document.querySelectorAll("[data-flow]").forEach((el) => {
    el.onclick = () => {
      state.flowFilter = el.dataset.flow;
      render();
    };
  });

  const bindTxResultsEvents = (root = document) => {
    const btnSearchAllMonths = root.querySelector("#btn-search-all-months");
    if (btnSearchAllMonths) {
      btnSearchAllMonths.onclick = () => {
        state.selectedMonth = "ALL";
        state._userPickedAll = true;
        render();
      };
    }
    const btnSearchReset = root.querySelector("#btn-search-reset-filters");
    if (btnSearchReset) {
      btnSearchReset.onclick = () => {
        state.selectedMonth = "ALL";
        state._userPickedAll = true;
        state.selectedAccount = "ALL";
        state.flowFilter = "ALL";
        state.categoryFilter = "ALL";
        render();
      };
    }
    const btnSearchOpenPending = root.querySelector("#btn-search-open-pending");
    if (btnSearchOpenPending) {
      btnSearchOpenPending.onclick = () => openPendingModal();
    }

    const batchSelectAllBtn = root.querySelector("#batch-select-all");
    if (batchSelectAllBtn) {
      batchSelectAllBtn.onclick = () => {
        const visible = getTransactionSearchResult().displayPool.slice(0, 200);
        const allSel = visible.length > 0 && visible.every((t) => state.batchSelected.has(t.id));
        if (allSel) state.batchSelected.clear();
        else visible.forEach((t) => state.batchSelected.add(t.id));
        render();
      };
    }
    const batchCatBtn = root.querySelector("#batch-cat-btn");
    if (batchCatBtn) {
      batchCatBtn.onclick = () => {
        if (!state.batchSelected.size) {
          toast("Sélectionnez au moins une opération");
          return;
        }
        openBatchCatModal();
      };
    }
    const batchTagBtn = root.querySelector("#batch-tag-btn");
    if (batchTagBtn) {
      batchTagBtn.onclick = () => {
        if (!state.batchSelected.size) {
          toast("Sélectionnez au moins une opération");
          return;
        }
        openBatchTagModal();
      };
    }
    const batchCancelBtn = root.querySelector("#batch-cancel-btn");
    if (batchCancelBtn) {
      batchCancelBtn.onclick = () => {
        state.batchMode = false;
        state.batchSelected.clear();
        render();
      };
    }

    const btnExportCsv = root.querySelector("#btn-export-tx-csv");
    if (btnExportCsv) {
      btnExportCsv.onclick = () => exportTransactionsCSV(getTransactionSearchResult().displayPool);
    }

    root.querySelectorAll("[data-tx-id]").forEach((el) => {
      const id = el.dataset.txId;
      const isListItem = el.dataset.txListItem === "1";

      if (isListItem) {
        let pressTimer = null;
        let startX = 0;
        let startY = 0;
        let longPressed = false;

        const cancelPress = () => {
          if (pressTimer) {
            clearTimeout(pressTimer);
            pressTimer = null;
          }
        };

        el.onpointerdown = (e) => {
          if (e.button && e.button !== 0) return;
          longPressed = false;
          startX = e.clientX;
          startY = e.clientY;
          cancelPress();
          pressTimer = setTimeout(() => {
            pressTimer = null;
            longPressed = true;
            state.batchMode = true;
            state.batchSelected.add(id);
            if (navigator.vibrate) navigator.vibrate(25);
            render();
          }, 450);
        };

        el.onpointermove = (e) => {
          if (pressTimer && (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10)) {
            cancelPress();
          }
        };
        el.onpointerup = cancelPress;
        el.onpointercancel = cancelPress;
        el.oncontextmenu = (e) => {
          e.preventDefault();
          cancelPress();
          state.batchMode = true;
          state.batchSelected.add(id);
          render();
        };

        el.onclick = () => {
          if (longPressed) {
            longPressed = false;
            return;
          }
          if (state.batchMode) {
            if (state.batchSelected.has(id)) state.batchSelected.delete(id);
            else state.batchSelected.add(id);
            if (!state.batchSelected.size) state.batchMode = false;
            render();
            return;
          }
          const tx = state.dataset.txs.find((t) => t.id === id);
          if (tx) openTxModal(tx);
        };
      } else {
        el.onclick = () => {
          const tx = state.dataset.txs.find((t) => t.id === id);
          if (tx) openTxModal(tx);
        };
      }
    });
  };

  bindTxResultsEvents(document);

  const searchInput = document.getElementById("tx-search");
  if (searchInput) {
    const updateSearchResults = (val) => {
      state.searchQuery = val;
      const wrap = document.getElementById("tx-results-wrap");
      if (wrap) {
        wrap.innerHTML = renderTransactionsResultsHtml(!!state.prefs.private);
        bindTxResultsEvents(wrap);
      } else {
        render();
      }
    };
    searchInput.oninput = (e) => updateSearchResults(e.target.value);
    searchInput.onsearch = (e) => updateSearchResults(e.target.value);
  }

  document.querySelectorAll("[data-monthly-chart-month]").forEach((el) => {
    el.onclick = () => {
      state.monthlyChartMonth = el.dataset.monthlyChartMonth;
      render();
    };
  });

  document.querySelectorAll("[data-cat-chart-month]").forEach((el) => {
    el.onclick = () => {
      state.catChartMonth = el.dataset.catChartMonth;
      render();
    };
  });

  document.querySelectorAll("[data-subs-tab]").forEach((el) => {
    el.onclick = () => {
      state.subsSubTab = el.dataset.subsTab;
      render();
    };
  });

  document.querySelectorAll("[data-cal-nav]").forEach((el) => {
    el.onclick = () => {
      const delta = Number(el.dataset.calNav);
      const [y, m] = el.dataset.calCur.split("-").map(Number);
      const dt = new Date(y, m - 1 + delta, 1);
      state.calMonth = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
      state.calSelectedDate = null;
      render();
    };
  });

  document.querySelectorAll("[data-cal-day]").forEach((el) => {
    el.onclick = () => {
      const d = el.dataset.calDay;
      state.calSelectedDate = state.calSelectedDate === d ? null : d;
      render();
    };
  });

  const calClearBtn = document.getElementById("cal-clear-day");
  if (calClearBtn) {
    calClearBtn.onclick = () => {
      state.calSelectedDate = null;
      render();
    };
  }

  const simHousing = document.getElementById("sim-incl-housing");
  if (simHousing) {
    simHousing.onchange = (e) => {
      state.simInclHousing = e.target.checked;
      render();
    };
  }

  document.querySelectorAll("[data-sim-toggle]").forEach((el) => {
    el.onclick = () => {
      const k = el.dataset.simToggle;
      if (state.simChecked.has(k)) state.simChecked.delete(k);
      else state.simChecked.add(k);
      render();
    };
  });

  document.querySelectorAll("[data-sub-norm]").forEach((el) => {
    el.onclick = () => {
      const norm = el.dataset.subNorm;
      const tx =
        state.dataset.txs.find((t) => t.norm === norm && t.flow === "exp" && t.recurring) ||
        state.dataset.txs.find((t) => t.norm === norm && t.flow === "exp");
      if (tx) openTxModal(tx);
    };
  });

  document.querySelectorAll("[data-sub-account]").forEach((el) => {
    const stopOnly = (e) => e.stopPropagation();
    el.onclick = stopOnly;
    el.onmousedown = stopOnly;
    el.onpointerdown = stopOnly;
    el.onchange = (e) => {
      e.stopPropagation();
      const norm = el.dataset.subAccount;
      const nextAcc = String(e.target.value || "").trim();
      if (!norm || !nextAcc) return;
      const sub = state.dataset.subscriptions.find((s) => s.norm === norm);
      state.prefs.subAccounts =
        state.prefs.subAccounts && typeof state.prefs.subAccounts === "object"
          ? state.prefs.subAccounts
          : {};
      if (sub && sub.detectedAccount === nextAcc) {
        delete state.prefs.subAccounts[norm];
      } else {
        state.prefs.subAccounts[norm] = nextAcc;
      }
      savePrefs(state.prefs);
      rebuild();
      toast(`Prélèvement affecté à « ${nextAcc} »`);
    };
  });

  document.querySelectorAll("[data-exclude-sub]").forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      const prevPrefs = clonePrefs();
      const norm = el.dataset.excludeSub;
      state.prefs.recFlags = state.prefs.recFlags || {};
      for (const t of state.dataset.txs) {
        if (t.norm === norm && t.id in state.prefs.recFlags) {
          delete state.prefs.recFlags[t.id];
        }
      }
      state.prefs.recFlags[norm] = false;
      for (const k of Array.from(state.simChecked)) {
        if (k.startsWith(`${norm}|`)) state.simChecked.delete(k);
      }
      savePrefs(state.prefs);
      rebuild();
      toast("Retiré des abonnements", () => {
        state.prefs = prevPrefs;
        savePrefs(state.prefs);
        rebuild();
      });
    };
  });

  document.querySelectorAll("[data-restore-sub]").forEach((el) => {
    el.onclick = () => {
      const norm = el.dataset.restoreSub;
      if (state.prefs.recFlags) {
        delete state.prefs.recFlags[norm];
        for (const t of state.dataset.txs) {
          if (t.norm === norm && t.id in state.prefs.recFlags) {
            delete state.prefs.recFlags[t.id];
          }
        }
      }
      savePrefs(state.prefs);
      rebuild();
      toast("Rétabli dans la détection d'abonnements");
    };
  });

  const excludedSubsDetails = document.getElementById("excluded-subs-details");
  if (excludedSubsDetails) {
    excludedSubsDetails.ontoggle = () => {
      state._excludedSubsOpen = excludedSubsDetails.open;
    };
  }

  const setupDrop = (zoneId, inputId) => {
    const zone = document.getElementById(zoneId);
    const input = document.getElementById(inputId);
    if (!zone || !input) return;
    zone.onclick = () => input.click();
    zone.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        input.click();
      }
    };
    input.onchange = (e) => {
      if (e.target.files?.length) {
        handleFiles(e.target.files);
        input.value = "";
      }
    };
    zone.ondragover = (e) => {
      e.preventDefault();
      zone.classList.add("dragover");
    };
    zone.ondragleave = () => zone.classList.remove("dragover");
    zone.ondrop = (e) => {
      e.preventDefault();
      zone.classList.remove("dragover");
      if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
    };
  };
  setupDrop("empty-dropzone", "empty-file-input");
  setupDrop("settings-dropzone", "settings-file-input");

  const btnOpenPending = document.getElementById("btn-open-pending");
  if (btnOpenPending) {
    btnOpenPending.onclick = openPendingModal;
  }

  const btnEmptyApiCfg = document.getElementById("btn-empty-api-cfg");
  if (btnEmptyApiCfg) {
    btnEmptyApiCfg.onclick = () => {
      state.tab = "settings";
      state._apiConfigOpen = true;
      render();
    };
  }
  const btnEmptyApiConnect = document.getElementById("btn-empty-api-connect");
  if (btnEmptyApiConnect) {
    btnEmptyApiConnect.onclick = () => openConnectBankModal();
  }
  const btnEmptyApiSync = document.getElementById("btn-empty-api-sync");
  if (btnEmptyApiSync) {
    btnEmptyApiSync.onclick = () => runApiSync();
  }
  const btnEmptySwitchCsv = document.getElementById("btn-empty-switch-csv");
  if (btnEmptySwitchCsv) {
    btnEmptySwitchCsv.onclick = () => setDataMode("csv");
  }

  document.querySelectorAll("[data-set-mode]").forEach((btn) => {
    btn.onclick = () => setDataMode(btn.dataset.setMode);
  });

  const apiConfigDetails = document.getElementById("api-config-details");
  if (apiConfigDetails) {
    apiConfigDetails.ontoggle = () => {
      state._apiConfigOpen = apiConfigDetails.open;
    };
  }
  const apiSectionDetails = document.getElementById("api-section-details");
  if (apiSectionDetails) {
    apiSectionDetails.ontoggle = () => {
      state._apiSectionOpen = apiSectionDetails.open;
    };
  }
  const csvSettingsDetails = document.getElementById("csv-settings-details");
  if (csvSettingsDetails) {
    csvSettingsDetails.ontoggle = () => {
      state._csvSettingsOpen = csvSettingsDetails.open;
    };
  }

  const saveApiCfgFromInputs = () => {
    const urlInput = document.getElementById("api-worker-url");
    const tokenInput = document.getElementById("api-worker-token");
    const workerUrl = normalizeWorkerUrl(urlInput?.value || "");
    const token = String(tokenInput?.value || "").trim();
    if (!token) throw new Error("Saisissez votre jeton secret (API_TOKEN).");
    state.prefs.apiConfig = {
      ...getApiConfig(),
      workerUrl,
      token,
    };
    savePrefs(state.prefs);
    updateHeader();
    return state.prefs.apiConfig;
  };

  const btnApiSaveCfg = document.getElementById("btn-api-save-cfg");
  if (btnApiSaveCfg) {
    btnApiSaveCfg.onclick = () => {
      try {
        saveApiCfgFromInputs();
        state._apiConfigOpen = false;
        render();
        refreshApiConnections(true);
        toast("Configuration API enregistrée");
      } catch (err) {
        toast(err.message || "Configuration invalide");
      }
    };
  }

  const btnApiTestCfg = document.getElementById("btn-api-test-cfg");
  if (btnApiTestCfg) {
    btnApiTestCfg.onclick = async () => {
      try {
        const cfg = saveApiCfgFromInputs();
        btnApiTestCfg.disabled = true;
        btnApiTestCfg.textContent = "Test…";
        const res = await testWorkerHealth(cfg);
        if (res.ok) {
          state._apiConfigOpen = false;
          toast(`Relais OK (${res.connectionsCount || 0} connexion${(res.connectionsCount || 0) > 1 ? "s" : ""})`);
          await refreshApiConnections(true);
        } else {
          toast(res.privateKeyError || "Relais incomplet (vérifiez les secrets Cloudflare)");
        }
      } catch (err) {
        toast(err.message || "Échec du test de connexion");
      } finally {
        btnApiTestCfg.disabled = false;
        btnApiTestCfg.textContent = "Tester la connexion";
      }
    };
  }

  const btnApiSyncAll = document.getElementById("btn-api-sync-all");
  if (btnApiSyncAll) {
    btnApiSyncAll.onclick = () => runApiSync();
  }

  const toggleAutoSync = document.getElementById("toggle-api-autosync");
  if (toggleAutoSync) {
    toggleAutoSync.onclick = () => {
      const cfg = getApiConfig();
      const nextVal = !cfg.autoSyncOnOpen;
      state.prefs.apiConfig = {
        ...cfg,
        autoSyncOnOpen: nextVal,
      };
      savePrefs(state.prefs);
      render();
      toast(
        nextVal
          ? "Synchro automatique activée (> 6 h)"
          : "Synchro automatique à l'ouverture désactivée"
      );
    };
  }

  const btnPrefsPush = document.getElementById("btn-prefs-push");
  if (btnPrefsPush) {
    btnPrefsPush.onclick = async () => {
      if (state.prefsSyncBusy) return;
      state.prefsSyncBusy = true;
      render();
      try {
        const res = await pushEncryptedPrefs(getApiConfig(), state.prefs);
        state.prefs.apiConfig = {
          ...getApiConfig(),
          lastPrefsSyncAt: res.updatedAt || new Date().toISOString(),
        };
        savePrefs(state.prefs);
        toast("Réglages chiffrés et envoyés sur Cloudflare");
      } catch (err) {
        toast(err.message || "Échec de l'envoi chiffré");
      } finally {
        state.prefsSyncBusy = false;
        render();
      }
    };
  }

  const btnPrefsPull = document.getElementById("btn-prefs-pull");
  if (btnPrefsPull) {
    btnPrefsPull.onclick = async () => {
      if (state.prefsSyncBusy) return;
      state.prefsSyncBusy = true;
      render();
      try {
        const res = await pullEncryptedPrefs(getApiConfig());
        if (!res.exists) {
          toast("Aucune sauvegarde chiffrée trouvée sur Cloudflare");
          return;
        }
        state.prefs = mergeSyncedPrefs(state.prefs, res.prefs);
        state.prefs.apiConfig = {
          ...getApiConfig(),
          lastPrefsSyncAt: res.updatedAt || new Date().toISOString(),
        };
        savePrefs(state.prefs);

        const syncedAccNames = getApiConfig().accountNames || {};
        let sourcesUpdated = false;
        for (const src of state.sources) {
          if (src.kind === "api" && !src.isManual && src.stableId) {
            const nextAccName = syncedAccNames[src.stableId];
            if (nextAccName && src.account !== nextAccName) {
              src.account = nextAccName;
              if (Array.isArray(src.rows)) {
                for (const r of src.rows) {
                  if (r.account) r.account = nextAccName;
                }
              }
              await saveSource(src);
              sourcesUpdated = true;
            }
          }
        }
        if (sourcesUpdated) {
          state.sources = await getAllSources();
        }
        applyThemeAttr();
        rebuild();
        toast("Réglages récupérés et appliqués");
      } catch (err) {
        toast(err.message || "Échec de récupération des réglages");
      } finally {
        state.prefsSyncBusy = false;
        render();
      }
    };
  }

  const btnApiConnectBank = document.getElementById("btn-api-connect-bank");
  if (btnApiConnectBank) {
    btnApiConnectBank.onclick = () => openConnectBankModal();
  }

  const btnApiRefreshConns = document.getElementById("btn-api-refresh-conns");
  if (btnApiRefreshConns) {
    btnApiRefreshConns.onclick = () => refreshApiConnections(false);
  }

  document.querySelectorAll("[data-api-sync-conn]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.apiSyncConn;
      if (id) runApiSync(id);
    };
  });

  document.querySelectorAll("[data-api-renew]").forEach((btn) => {
    btn.onclick = () => {
      openConnectBankModal(btn.dataset.apiRenew, btn.dataset.apiCountry || "FR");
    };
  });

  document.querySelectorAll("[data-api-disconnect]").forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.apiDisconnect;
      const bank = btn.dataset.apiBank || "cette banque";
      if (!window.confirm(`Déconnecter ${bank} du relais Cloudflare ? (L'historique local déjà synchronisé sera conservé sauf suppression manuelle.)`)) {
        return;
      }
      try {
        await disconnectBank(getApiConfig(), id);
        toast(`${bank} déconnectée`);
        await refreshApiConnections(true);
      } catch (err) {
        toast(err.message || "Erreur lors de la déconnexion");
      }
    };
  });

  document.querySelectorAll("[data-api-rename-acc]").forEach((btn) => {
    btn.onclick = () => {
      openRenameApiAccountModal({
        stableId: btn.dataset.apiRenameAcc,
        currentName: btn.dataset.apiAccLabel || "",
        ibanMasked: btn.dataset.apiAccIban || "",
        bankName: btn.dataset.apiAccBank || "",
        balanceText: btn.dataset.apiAccBal || "",
      });
    };
  });

  document.querySelectorAll("[data-api-toggle-acc]").forEach((btn) => {
    btn.onclick = () => {
      toggleApiAccountIgnored(
        btn.dataset.apiToggleAcc,
        btn.dataset.apiAccLabel || "",
        btn.dataset.apiHasLocal === "1"
      );
    };
  });

  document.querySelectorAll("[data-source-account]").forEach((el) => {
    el.onchange = async () => {
      const srcId = el.dataset.sourceAccount;
      if (el.value === "__NEW__") {
        openNewAccountModal(srcId);
        return;
      }
      const src = state.sources.find((s) => s.id === srcId);
      if (src) {
        src.account = el.value;
        if (src.kind === "api" && src.stableId) {
          state.prefs.apiConfig = state.prefs.apiConfig || {};
          state.prefs.apiConfig.accountNames = state.prefs.apiConfig.accountNames || {};
          state.prefs.apiConfig.accountNames[src.stableId] = el.value;
          savePrefs(state.prefs);
        }
        await saveSource(src);
        state.sources = await getAllSources();
        rebuild();
        toast(`Compte : ${el.value}`);
      }
    };
  });

  document.querySelectorAll("[data-csv-toggle-src]").forEach((btn) => {
    btn.onclick = () => {
      toggleCsvSourceIgnored(btn.dataset.csvToggleSrc, btn.dataset.csvLabel || "");
    };
  });

  document.querySelectorAll("[data-del-source]").forEach((el) => {
    el.onclick = async () => {
      const delId = el.dataset.delSource;
      const src = state.sources.find((s) => s.id === delId);
      await deleteSource(delId);
      if (isCsvSourceIgnored(delId)) {
        state.prefs.ignoredCsvSources = getIgnoredCsvSources().filter((id) => id !== delId);
        savePrefs(state.prefs);
      }
      state.sources = await getAllSources();
      rebuild();
      toast(src?.kind === "api" ? "Compte local supprimé" : "Fichier supprimé");
    };
  });

  const selTheme = document.getElementById("select-theme");
  if (selTheme) {
    selTheme.onchange = (e) => {
      state.prefs.theme = e.target.value;
      savePrefs(state.prefs);
      applyThemeAttr();
    };
  }

  const btnPinEnable = document.getElementById("btn-pin-enable");
  if (btnPinEnable) {
    btnPinEnable.onclick = () => {
      openPinScreen({
        mode: "setup",
        onSuccess: () => {
          render();
          toast("Code PIN activé");
        },
      });
    };
  }
  const btnPinLock = document.getElementById("btn-pin-lock");
  if (btnPinLock) {
    btnPinLock.onclick = () => openPinScreen({ mode: "unlock" });
  }
  const btnPinChange = document.getElementById("btn-pin-change");
  if (btnPinChange) {
    btnPinChange.onclick = () => {
      openPinScreen({
        mode: "verify",
        title: "Code PIN actuel",
        subtitle: "Saisissez votre code actuel pour le modifier",
        onSuccess: () => {
          openPinScreen({
            mode: "setup",
            title: "Nouveau code PIN",
            onSuccess: () => {
              render();
              toast("Code PIN modifié");
            },
          });
        },
      });
    };
  }
  const btnPinDisable = document.getElementById("btn-pin-disable");
  if (btnPinDisable) {
    btnPinDisable.onclick = () => {
      openPinScreen({
        mode: "verify",
        title: "Désactiver le code PIN",
        subtitle: "Confirmez votre code PIN actuel",
        onSuccess: () => {
          delete state.prefs.pinHash;
          delete state.prefs.pinSalt;
          savePrefs(state.prefs);
          render();
          toast("Code PIN désactivé");
        },
      });
    };
  }

  document.querySelectorAll("[data-budget-cat]").forEach((el) => {
    el.onchange = () => {
      state.prefs.budgets = state.prefs.budgets || {};
      const val = Number(el.value);
      if (val > 0) state.prefs.budgets[el.dataset.budgetCat] = val;
      else delete state.prefs.budgets[el.dataset.budgetCat];
      savePrefs(state.prefs);
    };
  });

  const importAccSel = document.getElementById("import-account-select");
  if (importAccSel) {
    importAccSel.onchange = (e) => {
      state.prefs.defaultImportAccount = e.target.value;
      savePrefs(state.prefs);
      toast(`Compte d'import : ${e.target.value}`);
    };
  }

  const accountsDetails = document.getElementById("accounts-details");
  if (accountsDetails) {
    accountsDetails.ontoggle = () => {
      state._accountsOpen = accountsDetails.open;
    };
  }
  const accMgrInput = document.getElementById("accmgr-new-input");
  const accMgrAdd = document.getElementById("accmgr-add-btn");
  if (accMgrAdd && accMgrInput) {
    const addNewAcc = () => {
      const res = addManagedAccount(accMgrInput.value);
      if (!res.ok) {
        toast(res.error);
        accMgrInput.focus();
        return;
      }
      state._accountsOpen = true;
      rebuild();
      toast(`Compte « ${res.name} » ajouté`);
    };
    accMgrAdd.onclick = addNewAcc;
    accMgrInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addNewAcc();
      }
    };
  }
  document.querySelectorAll("[data-acc-rename]").forEach((el) => {
    el.onclick = () => openRenameAccountModal(el.dataset.accRename);
  });
  document.querySelectorAll("[data-acc-delete]").forEach((el) => {
    el.onclick = () => openDeleteAccountModal(el.dataset.accDelete);
  });

  const catsDetails = document.getElementById("cats-details");
  if (catsDetails) {
    catsDetails.ontoggle = () => {
      state._catsOpen = catsDetails.open;
    };
  }
  document.querySelectorAll("[data-catmgr-flow]").forEach((el) => {
    el.onclick = () => {
      state.catMgrFlow = el.dataset.catmgrFlow;
      state.catMgrNewIcon = "";
      state._catMgrIconPickerOpen = false;
      state._catsOpen = true;
      render();
    };
  });
  const catMgrIconBtn = document.getElementById("catmgr-icon-btn");
  if (catMgrIconBtn) {
    catMgrIconBtn.onclick = () => {
      state._catMgrIconPickerOpen = !state._catMgrIconPickerOpen;
      state._catsOpen = true;
      render();
    };
  }
  document.querySelectorAll("[data-catmgr-pick-icon]").forEach((el) => {
    el.onclick = () => {
      state.catMgrNewIcon = el.dataset.catmgrPickIcon;
      state._catMgrIconPickerOpen = false;
      state._catsOpen = true;
      render();
    };
  });
  const catMgrInput = document.getElementById("catmgr-new-input");
  const catMgrAdd = document.getElementById("catmgr-add-btn");
  if (catMgrAdd && catMgrInput) {
    const flow = state.catMgrFlow === "inc" ? "inc" : "exp";
    catMgrInput.oninput = () => {
      if (!state.catMgrNewIcon && catMgrIconBtn) {
        const inferredId = inferCategoryIconId(catMgrInput.value);
        catMgrIconBtn.className = [
          "item-icon",
          "clickable",
          flow === "inc" ? "in" : "",
          getIconToneClass(inferredId),
        ]
          .filter(Boolean)
          .join(" ");
        catMgrIconBtn.innerHTML = getCategoryIconSvg(inferredId, flow);
      }
    };
    const addNewCat = () => {
      const res = addCategory(state.prefs, flow, catMgrInput.value, state.catMgrNewIcon);
      if (!res.ok) {
        toast(res.error);
        catMgrInput.focus();
        return;
      }
      state.catMgrNewIcon = "";
      state._catMgrIconPickerOpen = false;
      savePrefs(state.prefs);
      state._catsOpen = true;
      rebuild();
      toast(`Catégorie « ${res.name} » ajoutée`);
    };
    catMgrAdd.onclick = addNewCat;
    catMgrInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addNewCat();
      }
    };
  }
  document.querySelectorAll("[data-cat-rename], [data-cat-edit]").forEach((el) => {
    el.onclick = () => {
      const flow = state.catMgrFlow === "inc" ? "inc" : "exp";
      const targetCat = el.dataset.catRename || el.dataset.catEdit;
      if (targetCat) openRenameCatModal(flow, targetCat);
    };
  });
  document.querySelectorAll("[data-cat-delete]").forEach((el) => {
    el.onclick = () => {
      const flow = state.catMgrFlow === "inc" ? "inc" : "exp";
      openDeleteCatModal(flow, el.dataset.catDelete);
    };
  });
  const catMgrRestore = document.getElementById("catmgr-restore-btn");
  if (catMgrRestore) {
    catMgrRestore.onclick = () => {
      const flow = state.catMgrFlow === "inc" ? "inc" : "exp";
      restoreDefaultCategories(state.prefs, flow);
      savePrefs(state.prefs);
      state._catsOpen = true;
      rebuild();
      toast("Catégories par défaut rétablies");
    };
  }

  const rulesDetails = document.getElementById("rules-details");
  if (rulesDetails) {
    rulesDetails.ontoggle = () => {
      state._rulesOpen = rulesDetails.open;
    };
  }
  const ruleCatSel = document.getElementById("rule-cat-select");
  if (ruleCatSel) {
    ruleCatSel.onchange = (e) => {
      state.ruleEditCat = e.target.value;
      state._rulesOpen = true;
      render();
    };
  }
  const ruleKwInput = document.getElementById("rule-kw-input");
  const ruleKwAdd = document.getElementById("rule-kw-add");
  if (ruleKwAdd && ruleKwInput) {
    const addKw = () => {
      const expCats = getCategories("exp", state.prefs, false);
      const cat = expCats.includes(state.ruleEditCat) ? state.ruleEditCat : expCats[0];
      if (!cat) return;
      const res = addKeywordRule(state.prefs, cat, ruleKwInput.value);
      if (!res.ok) {
        toast(res.error);
        ruleKwInput.focus();
        return;
      }
      savePrefs(state.prefs);
      state._rulesOpen = true;
      rebuild();
      toast(`Mot-clé « ${res.kw} » ajouté`);
    };
    ruleKwAdd.onclick = addKw;
    ruleKwInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addKw();
      }
    };
  }
  document.querySelectorAll("[data-del-kw]").forEach((el) => {
    el.onclick = () => {
      const expCats = getCategories("exp", state.prefs, false);
      const cat = expCats.includes(state.ruleEditCat) ? state.ruleEditCat : expCats[0];
      if (!cat) return;
      const list = (state.prefs.rules && state.prefs.rules[cat]) || [];
      state.prefs.rules[cat] = list.filter((k) => k !== el.dataset.delKw);
      savePrefs(state.prefs);
      state._rulesOpen = true;
      rebuild();
      toast("Mot-clé supprimé");
    };
  });

  const aliasesDetails = document.getElementById("aliases-details");
  if (aliasesDetails) {
    aliasesDetails.ontoggle = () => {
      state._aliasesOpen = aliasesDetails.open;
    };
  }
  const aliasPatInput = document.getElementById("alias-pat-input");
  const aliasNameInput = document.getElementById("alias-name-input");
  const aliasAddBtn = document.getElementById("alias-add-btn");
  if (aliasAddBtn && aliasPatInput && aliasNameInput) {
    const addAlias = () => {
      const res = setMerchantAlias(state.prefs, aliasPatInput.value, aliasNameInput.value);
      if (!res.ok) {
        toast(res.error);
        if (!aliasPatInput.value.trim()) aliasPatInput.focus();
        else aliasNameInput.focus();
        return;
      }
      savePrefs(state.prefs);
      state._aliasesOpen = true;
      rebuild();
      toast(`Alias « ${res.name} » enregistré`);
    };
    aliasAddBtn.onclick = addAlias;
    aliasNameInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addAlias();
      }
    };
  }
  document.querySelectorAll("[data-del-alias]").forEach((el) => {
    el.onclick = () => {
      deleteMerchantAlias(state.prefs, el.dataset.delAlias);
      savePrefs(state.prefs);
      state._aliasesOpen = true;
      rebuild();
      toast("Alias supprimé");
    };
  });

  const btnExport = document.getElementById("btn-export-json");
  if (btnExport) {
    btnExport.onclick = exportCurrentConfig;
  }

  const impJson = document.getElementById("input-import-json");
  if (impJson) {
    impJson.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const count = await importBackupJSON(await file.text());
        state.prefs = loadPrefs();
        state.sources = await getAllSources();
        applyThemeAttr();
        rebuild();
        toast(`Sauvegarde restaurée (${count} fichier${count > 1 ? "s" : ""})`);
      } catch (err) {
        toast(err.message || "Sauvegarde invalide");
      }
    };
  }

  const btnInstallApp = document.getElementById("btn-install-app");
  if (btnInstallApp) {
    btnInstallApp.onclick = () => triggerPWAInstall();
  }

  const btnUpdateSw = document.getElementById("btn-update-sw");
  if (btnUpdateSw) {
    btnUpdateSw.onclick = async () => {
      toast("Mise à jour du cache…");
      try {
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
        await Promise.all([
          fetch("./index.html", { cache: "reload" }).catch(() => {}),
          fetch("./manifest.json?v=44", { cache: "reload" }).catch(() => {}),
          fetch("./sw.js", { cache: "reload" }).catch(() => {}),
          fetch("./css/laruche.css", { cache: "reload" }).catch(() => {}),
          fetch("./js/app.js", { cache: "reload" }).catch(() => {}),
          fetch("./js/api.js", { cache: "reload" }).catch(() => {}),
          fetch("./js/engine.js", { cache: "reload" }).catch(() => {}),
          fetch("./js/store.js", { cache: "reload" }).catch(() => {}),
          fetch("./js/csv.js", { cache: "reload" }).catch(() => {}),
        ]);
      } catch {
        // ignore and force reload
      }
      window.location.replace(`${window.location.pathname}?updated=${Date.now()}`);
    };
  }

  const btnClear = document.getElementById("btn-clear-all");
  if (btnClear) {
    btnClear.onclick = async () => {
      await clearAllSources();
      state.sources = [];
      state.pendingTxs = [];
      rebuild();
      toast("Toutes les données ont été effacées");
    };
  }
}

function render() {
  const main = document.getElementById("main-content");
  if (state.tab === "overview") main.innerHTML = renderOverview();
  else if (state.tab === "txs") main.innerHTML = renderTransactions();
  else if (state.tab === "subs") main.innerHTML = renderSubscriptions();
  else main.innerHTML = renderSettings();

  document.querySelectorAll(".lr-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === state.tab);
  });

  bindViewEvents();
  ensureBackTrap();
}

function handleBackNavigation() {
  if (isPinScreenOpen()) {
    if (_pinMode !== "unlock") {
      closePinScreen();
      ensureBackTrap();
    }
    return;
  }
  if (isModalOpen()) {
    closeModal();
    ensureBackTrap();
    return;
  }
  if (state.batchMode) {
    state.batchMode = false;
    state.batchSelected.clear();
    render();
    return;
  }
  if (state.tab === "txs" && (state.categoryFilter !== "ALL" || state.searchQuery || state.flowFilter !== "ALL")) {
    state.categoryFilter = "ALL";
    state.searchQuery = "";
    state.flowFilter = "ALL";
    render();
    return;
  }
  if (state.tab === "subs" && state.calSelectedDate) {
    state.calSelectedDate = null;
    render();
    return;
  }
  if (state.tab === "subs" && state.subsSubTab !== "list") {
    state.subsSubTab = "list";
    render();
    return;
  }
  if (state.tab !== "overview") {
    state.tab = "overview";
    render();
  }
}

async function init() {
  if (window.location.search.includes("updated=")) {
    window.history.replaceState(null, "", window.location.pathname);
  }
  applyThemeAttr();

  if (isPinEnabled()) {
    openPinScreen({
      mode: "unlock",
      onSuccess: () => {
        if (getDataMode() !== "csv" && isApiConfigured()) {
          maybeRunAutoSync();
        }
      },
    });
  }

  let hiddenAt = 0;
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      return;
    }
    let relocked = false;
    if (isPinEnabled() && !isPinScreenOpen() && hiddenAt && Date.now() - hiddenAt > 60000) {
      relocked = true;
      openPinScreen({
        mode: "unlock",
        onSuccess: () => {
          if (getDataMode() !== "csv" && isApiConfigured()) {
            maybeRunAutoSync();
          }
        },
      });
    }
    if (state._apiAwaitReturn && isApiConfigured()) {
      state._apiAwaitReturn = false;
      const conns = await refreshApiConnections(true);
      if (Array.isArray(conns) && conns.length) {
        toast("Connexions bancaires actualisées");
      }
    } else if (!relocked && !isPinScreenOpen() && getDataMode() !== "csv" && isApiConfigured()) {
      maybeRunAutoSync();
    }
  });

  const btnSyncApi = document.getElementById("btn-sync-api");
  if (btnSyncApi) {
    btnSyncApi.innerHTML = ICONS.refresh;
    btnSyncApi.onclick = () => runApiSync();
  }

  const btnAddManual = document.getElementById("btn-add-manual");
  if (btnAddManual) {
    btnAddManual.innerHTML = ICONS.plus;
    btnAddManual.onclick = openManualTxModal;
  }

  const btnExportHeader = document.getElementById("btn-export-header");
  if (btnExportHeader) {
    btnExportHeader.innerHTML = ICONS.download;
    btnExportHeader.onclick = openExportModal;
  }
  window.addEventListener("mbongo-install-ready", updateInstallUI);
  window.addEventListener("mbongo-install-done", () => {
    toast("Mbongo installée");
    updateInstallUI();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === "mbongo_prefs_v1") {
      state.prefs = loadPrefs();
      applyThemeAttr();
      rebuild();
    }
  });
  window.addEventListener("popstate", () => {
    if (hasActiveMode()) {
      handleBackNavigation();
    }
  });

  document.getElementById("btn-private").onclick = () => {
    state.prefs.private = !state.prefs.private;
    savePrefs(state.prefs);
    updateHeader();
    render();
  };

  document.querySelectorAll(".lr-nav-btn").forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab;
      render();
    };
  });

  document.getElementById("modal-backdrop").onclick = (e) => {
    if (e.target.id === "modal-backdrop") closeModal();
  };

  document.getElementById("nav-icon-home").innerHTML = ICONS.home;
  document.getElementById("nav-icon-txs").innerHTML = ICONS.list;
  document.getElementById("nav-icon-subs").innerHTML = ICONS.repeat;
  document.getElementById("nav-icon-settings").innerHTML = ICONS.settings;

  state.sources = await getAllSources();
  const disambiguated = disambiguateApiSources(state.sources, getApiConfig().accountNames);
  if (disambiguated.length) {
    for (const updated of disambiguated) {
      await saveSource(updated);
    }
    state.sources = await getAllSources();
  }
  rebuild();
  updateInstallUI();

  if (getDataMode() !== "csv" && isApiConfigured()) {
    refreshApiConnections(true).then((conns) => {
      if (conns && !isPinScreenOpen()) {
        maybeRunAutoSync(conns);
      }
    });
  }
}

init();
