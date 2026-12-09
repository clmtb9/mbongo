/**
 * Client frontend Mbongo pour le relais bancaire Cloudflare (Enable Banking).
 * Gère la communication HTTP sécurisée, la pagination, la fusion cumulative
 * des opérations comptabilisées (BOOK) et l'isolation des opérations en attente (PDNG).
 */
import { foldText } from "./csv.js";

export class ApiClientError extends Error {
  constructor(message, { status = 0, code = "API_ERROR" } = {}) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

export function normalizeWorkerUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new ApiClientError("URL du relais Cloudflare manquante.", { code: "MISSING_URL" });
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ApiClientError("URL du relais invalide.", { code: "INVALID_URL" });
  }
  const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(isLocal && parsed.protocol === "http:")) {
    throw new ApiClientError("L'URL du relais doit utiliser HTTPS.", { code: "INSECURE_URL" });
  }
  return `${parsed.origin}${parsed.pathname === "/" ? "" : parsed.pathname}`.replace(/\/+$/, "");
}

export async function apiRequest(
  apiConfig,
  path,
  { method = "GET", body = undefined, fetchImpl = fetch } = {}
) {
  const baseUrl = normalizeWorkerUrl(apiConfig?.workerUrl);
  const token = String(apiConfig?.token || "").trim();
  if (!token) {
    throw new ApiClientError("Jeton secret (API_TOKEN) manquant.", { code: "MISSING_TOKEN" });
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  let payload;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers,
      body: payload,
    });
  } catch {
    throw new ApiClientError(
      "Impossible de joindre le relais Cloudflare (vérifiez l'URL, le réseau ou CORS).",
      { code: "NETWORK_ERROR" }
    );
  }

  let data = null;
  const text = await res.text().catch(() => "");
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const code = data?.errorCode || data?.code || `HTTP_${res.status}`;
    let msg = data?.message;
    if (res.status === 401) {
      msg = "Jeton secret invalide (401). Vérifiez API_TOKEN.";
    } else if (res.status === 410 || code === "EXPIRED_SESSION") {
      msg = msg || "Consentement bancaire expiré. Veuillez renouveler la connexion.";
    } else if (res.status === 429) {
      msg = "Limite bancaire atteinte (~4 synchronisations par jour et par compte). Réessayez plus tard.";
    } else if (!msg) {
      msg = `Erreur relais API (${res.status})`;
    }
    throw new ApiClientError(msg, { status: res.status, code });
  }

  return data || {};
}

export async function testWorkerHealth(apiConfig, fetchImpl = fetch) {
  return apiRequest(apiConfig, "/health", { fetchImpl });
}

export async function fetchBanks(apiConfig, country = "FR", fetchImpl = fetch) {
  const cc = encodeURIComponent(String(country || "FR").toUpperCase());
  return apiRequest(apiConfig, `/banks?country=${cc}`, { fetchImpl });
}

export async function startBankConnect(apiConfig, payload, fetchImpl = fetch) {
  return apiRequest(apiConfig, "/connect", {
    method: "POST",
    body: payload,
    fetchImpl,
  });
}

export async function fetchConnections(apiConfig, fetchImpl = fetch) {
  return apiRequest(apiConfig, "/connections", { fetchImpl });
}

export async function disconnectBank(apiConfig, connectionId, fetchImpl = fetch) {
  return apiRequest(apiConfig, `/connections/${encodeURIComponent(connectionId)}`, {
    method: "DELETE",
    fetchImpl,
  });
}

export async function syncAccountAllPages(
  apiConfig,
  { connectionId, accountUid, dateFrom = null, full = false, onPage = null },
  fetchImpl = fetch
) {
  const allBooked = [];
  const allPending = [];
  let activeDateFrom = dateFrom;
  let activeStrategy = null;
  let continuationKey = null;
  let balance = null;
  let accountMeta = null;
  let bankName = "";
  let syncedAt = new Date().toISOString();
  let batches = 0;
  let rawCount = 0;
  let droppedCount = 0;
  let pagesFetched = 0;
  const maxClientBatches = 8;

  while (batches < maxClientBatches) {
    batches++;
    const res = await apiRequest(
      apiConfig,
      "/sync",
      {
        method: "POST",
        body: {
          connectionId,
          accountUid,
          dateFrom: activeDateFrom,
          full,
          strategy: activeStrategy,
          continuationKey,
          includeBalance: batches === 1,
        },
        fetchImpl,
      }
    );

    if (Array.isArray(res.booked)) allBooked.push(...res.booked);
    if (Array.isArray(res.pending)) allPending.push(...res.pending);
    rawCount += Number(res.rawCount || 0);
    droppedCount += Number(res.droppedCount || 0);
    pagesFetched += Number(res.pagesFetched || 0);
    if (batches === 1 && res.balance) balance = res.balance;
    if (res.account) accountMeta = res.account;
    if (res.bankName) bankName = res.bankName;
    if (res.syncedAt) syncedAt = res.syncedAt;
    if (res.effectiveDateFrom !== undefined) activeDateFrom = res.effectiveDateFrom;
    activeStrategy = res.effectiveStrategy ?? null;

    if (typeof onPage === "function") {
      onPage({ batches, bookedCount: allBooked.length, pendingCount: allPending.length });
    }

    if (!res.continuationKey) {
      break;
    }
    continuationKey = res.continuationKey;
  }

  return {
    connectionId,
    bankName,
    account: accountMeta,
    booked: allBooked,
    pending: allPending,
    balance,
    syncedAt,
    rawCount,
    droppedCount,
    pagesFetched,
    effectiveDateFrom: activeDateFrom ?? null,
    effectiveStrategy: activeStrategy ?? null,
  };
}

function normalizeRowShape(r) {
  return {
    date: String(r.date || "").slice(0, 10),
    label: String(r.label || "").trim(),
    amount: Math.round(Number(r.amount || 0) * 100) / 100,
    bankCat: String(r.bankCat || ""),
    ref: String(r.ref || "").trim(),
    currency: String(r.currency || "EUR"),
  };
}

export function mergeBookedRows(existingRows = [], incomingRows = []) {
  const byKey = new Map();

  const addBatch = (rows, overwriteExisting) => {
    const fpCounts = new Map();
    for (const raw of rows) {
      if (!raw || !raw.date || !Number.isFinite(Number(raw.amount))) continue;
      const row = normalizeRowShape(raw);
      let key;
      if (row.ref) {
        key = `ref:${row.ref}`;
      } else {
        const fpBase = `${row.date}|${row.amount.toFixed(2)}|${foldText(row.label)}`;
        const occ = fpCounts.get(fpBase) || 0;
        fpCounts.set(fpBase, occ + 1);
        key = `fp:${fpBase}|${occ}`;
      }
      if (!byKey.has(key) || overwriteExisting) {
        byKey.set(key, row);
      }
    }
  };

  addBatch(existingRows, false);
  addBatch(incomingRows, true);

  return Array.from(byKey.values()).sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : 0
  );
}

export function reconcilePendingRows(bookedRows = [], incomingPending = []) {
  const bookedRefs = new Set(
    bookedRows.map((r) => String(r?.ref || "").trim()).filter(Boolean)
  );
  const byKey = new Map();
  const fpCounts = new Map();

  for (const raw of incomingPending) {
    if (!raw || !raw.date || !Number.isFinite(Number(raw.amount))) continue;
    const row = normalizeRowShape(raw);
    if (row.ref && bookedRefs.has(row.ref)) continue;

    let key;
    if (row.ref) {
      key = `ref:${row.ref}`;
    } else {
      const fpBase = `${row.date}|${row.amount.toFixed(2)}|${foldText(row.label)}`;
      const occ = fpCounts.get(fpBase) || 0;
      fpCounts.set(fpBase, occ + 1);
      key = `fp:${fpBase}|${occ}`;
    }
    byKey.set(key, row);
  }

  return Array.from(byKey.values()).sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : 0
  );
}

export function computeSyncDateFrom(existingSource) {
  const rows = existingSource?.rows || [];
  if (!rows.length) {
    return { full: true, dateFrom: null };
  }
  let maxDate = "";
  for (const r of rows) {
    if (r?.date && r.date > maxDate) maxDate = r.date;
  }
  if (!maxDate || !/^\d{4}-\d{2}-\d{2}$/.test(maxDate)) {
    return { full: true, dateFrom: null };
  }
  const dt = new Date(`${maxDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - 7);
  return {
    full: false,
    dateFrom: dt.toISOString().slice(0, 10),
  };
}

export function extractAccountSuffix(ibanMasked = "", stableId = "") {
  const cleanIban = String(ibanMasked || "").replace(/[^a-zA-Z0-9]/g, "");
  if (cleanIban.length >= 4) {
    return cleanIban.slice(-4).toUpperCase();
  }
  const cleanStable = String(stableId || "").replace(/[^a-zA-Z0-9]/g, "");
  if (cleanStable.length >= 4) {
    return cleanStable.slice(-4).toUpperCase();
  }
  return "";
}

export function buildDefaultApiAccountName(
  { bankName = "", accountName = "", ibanMasked = "", stableId = "" } = {},
  { disambiguate = false } = {}
) {
  const cleanBank = String(bankName || "").trim();
  const cleanAcc = String(accountName || "").trim() || "Compte bancaire";
  let base =
    cleanBank && !cleanAcc.toLowerCase().includes(cleanBank.toLowerCase())
      ? `${cleanBank} · ${cleanAcc}`
      : cleanAcc;
  if (disambiguate) {
    const suffix = extractAccountSuffix(ibanMasked, stableId);
    if (suffix && !base.toUpperCase().includes(suffix)) {
      base = `${base} · •••• ${suffix}`;
    }
  }
  return base;
}

export function disambiguateApiSources(sources = [], customAccountNames = {}) {
  const apiNonManual = (Array.isArray(sources) ? sources : []).filter(
    (s) => s && s.kind === "api" && !s.isManual
  );
  if (!apiNonManual.length) return [];

  const counts = new Map();
  for (const s of apiNonManual) {
    const key = String(s.account || "").trim().toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const usedLower = new Set();
  for (const s of apiNonManual) {
    const key = String(s.account || "").trim().toLowerCase();
    const hasCustom = Boolean(s.stableId && customAccountNames?.[s.stableId]);
    if (hasCustom || (counts.get(key) || 0) === 1) {
      if (key) usedLower.add(key);
    }
  }

  const changedSources = [];
  for (const s of apiNonManual) {
    const key = String(s.account || "").trim().toLowerCase();
    const hasCustom = Boolean(s.stableId && customAccountNames?.[s.stableId]);
    if (hasCustom || (counts.get(key) || 0) <= 1) continue;

    let candidate = buildDefaultApiAccountName(
      {
        bankName: s.bankName || "",
        accountName: s.name || s.account || "",
        ibanMasked: s.ibanMasked || "",
        stableId: s.stableId || "",
      },
      { disambiguate: true }
    );
    if (usedLower.has(candidate.toLowerCase())) {
      let idx = 2;
      while (usedLower.has(`${candidate} #${idx}`.toLowerCase())) {
        idx++;
      }
      candidate = `${candidate} #${idx}`;
    }
    usedLower.add(candidate.toLowerCase());
    if (candidate !== s.account) {
      changedSources.push({ ...s, account: candidate });
    }
  }

  return changedSources;
}

export function buildApiSourceRecord(
  existingSource,
  syncResult,
  customAccountName = "",
  { disambiguate = false } = {}
) {
  const stableId =
    syncResult.account?.stableId ||
    existingSource?.stableId ||
    syncResult.account?.uid ||
    "default";
  const bankName = syncResult.bankName || existingSource?.bankName || "";
  const rawAccName = syncResult.account?.name || "Compte bancaire";
  const ibanMasked = syncResult.account?.ibanMasked || existingSource?.ibanMasked || "";
  const customClean = String(customAccountName || "").trim();
  const account =
    customClean ||
    (!disambiguate && existingSource?.account ? existingSource.account : "") ||
    buildDefaultApiAccountName(
      { bankName, accountName: rawAccName, ibanMasked, stableId },
      { disambiguate }
    );

  const mergedBooked = mergeBookedRows(existingSource?.rows || [], syncResult.booked || []);
  const reconciledPending = reconcilePendingRows(mergedBooked, syncResult.pending || []);
  const syncedAt = syncResult.syncedAt || new Date().toISOString();

  return {
    id: `api:${stableId}`,
    kind: "api",
    stableId,
    connectionId: syncResult.connectionId,
    accountUid: syncResult.account?.uid || existingSource?.accountUid || "",
    bankName,
    ibanMasked,
    currency: syncResult.account?.currency || existingSource?.currency || "EUR",
    name: buildDefaultApiAccountName({ bankName, accountName: rawAccName }),
    account,
    importedAt: syncedAt,
    lastSyncedAt: syncedAt,
    balance: syncResult.balance ?? existingSource?.balance ?? null,
    rows: mergedBooked,
    pendingRows: reconciledPending,
  };
}

function foldAccountKey(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function shiftIsoDate(isoDate, deltaDays) {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function isoDateMs(isoDate) {
  return Date.parse(`${isoDate}T00:00:00Z`);
}

export function applyMixedCsvApiCutoff(sources = []) {
  const list = Array.isArray(sources) ? sources : [];
  const reportBySourceId = new Map();
  const apiRelayByAccount = new Map();

  for (const src of list) {
    if (!src || src.kind !== "api" || src.isManual) continue;
    for (const r of src.rows || []) {
      if (!r?.date || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
      if (!Number.isFinite(Number(r.amount))) continue;
      const accName = r.account || src.account || "Compte principal";
      const accKey = foldAccountKey(accName);
      if (!accKey) continue;
      const prev = apiRelayByAccount.get(accKey);
      if (!prev) {
        apiRelayByAccount.set(accKey, {
          accountName: accName,
          cutoffDate: r.date,
          boundaryStartDate: shiftIsoDate(r.date, -2),
          boundaryEndDate: shiftIsoDate(r.date, 2),
          apiBoundaryPool: [],
        });
      } else if (r.date < prev.cutoffDate) {
        prev.cutoffDate = r.date;
        prev.boundaryStartDate = shiftIsoDate(r.date, -2);
        prev.boundaryEndDate = shiftIsoDate(r.date, 2);
      }
    }
  }

  if (apiRelayByAccount.size > 0) {
    for (const src of list) {
      if (!src || src.kind !== "api" || src.isManual) continue;
      for (const r of src.rows || []) {
        if (!r?.date || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
        const amt = Number(r.amount);
        if (!Number.isFinite(amt)) continue;
        const accKey = foldAccountKey(r.account || src.account || "Compte principal");
        const relay = apiRelayByAccount.get(accKey);
        if (!relay) continue;
        if (r.date >= relay.cutoffDate && r.date <= relay.boundaryEndDate) {
          relay.apiBoundaryPool.push({
            date: r.date,
            ms: isoDateMs(r.date),
            amount: amt,
            used: false,
          });
        }
      }
    }
  }

  const accountAgg = new Map();
  const effectiveSources = [];

  for (const src of list) {
    if (!src || src.kind === "api" || src.isManual || apiRelayByAccount.size === 0) {
      effectiveSources.push(src);
      continue;
    }

    let droppedAfterCutoff = 0;
    let droppedBoundary = 0;
    const perAccountCounts = new Map();
    const keptRows = [];

    for (const r of src.rows || []) {
      const rowAcc = r?.account || src.account || "Compte principal";
      const accKey = foldAccountKey(rowAcc);
      const relay = apiRelayByAccount.get(accKey);
      if (!relay || !r?.date || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
        keptRows.push(r);
        continue;
      }

      if (r.date >= relay.cutoffDate) {
        droppedAfterCutoff++;
        const cur = perAccountCounts.get(accKey) || { relay, after: 0, boundary: 0 };
        cur.after++;
        perAccountCounts.set(accKey, cur);
        continue;
      }

      if (r.date >= relay.boundaryStartDate) {
        const csvMs = isoDateMs(r.date);
        const csvAmt = Number(r.amount);
        let bestIdx = -1;
        let bestGap = Infinity;
        for (let i = 0; i < relay.apiBoundaryPool.length; i++) {
          const cand = relay.apiBoundaryPool[i];
          if (cand.used) continue;
          if (!Number.isFinite(csvAmt) || Math.abs(cand.amount - csvAmt) > 0.005) continue;
          const gapDays = Math.round((cand.ms - csvMs) / 86400000);
          if (gapDays > 0 && gapDays <= 2 && gapDays < bestGap) {
            bestGap = gapDays;
            bestIdx = i;
          }
        }
        if (bestIdx !== -1) {
          relay.apiBoundaryPool[bestIdx].used = true;
          droppedBoundary++;
          const cur = perAccountCounts.get(accKey) || { relay, after: 0, boundary: 0 };
          cur.boundary++;
          perAccountCounts.set(accKey, cur);
          continue;
        }
      }

      keptRows.push(r);
    }

    const totalDropped = droppedAfterCutoff + droppedBoundary;
    if (totalDropped > 0) {
      let primary = null;
      for (const [accKey, info] of perAccountCounts.entries()) {
        if (!primary || info.after + info.boundary > primary.after + primary.boundary) {
          primary = info;
        }
        const prevAgg = accountAgg.get(accKey) || {
          account: info.relay.accountName,
          cutoffDate: info.relay.cutoffDate,
          droppedAfterCutoff: 0,
          droppedBoundary: 0,
          totalDropped: 0,
        };
        prevAgg.droppedAfterCutoff += info.after;
        prevAgg.droppedBoundary += info.boundary;
        prevAgg.totalDropped += info.after + info.boundary;
        accountAgg.set(accKey, prevAgg);
      }
      reportBySourceId.set(src.id, {
        account: primary ? primary.relay.accountName : src.account || "Compte principal",
        cutoffDate: primary ? primary.relay.cutoffDate : "",
        droppedAfterCutoff,
        droppedBoundary,
        totalDropped,
        remainingRows: keptRows.length,
      });
      effectiveSources.push({ ...src, rows: keptRows });
    } else {
      effectiveSources.push(src);
    }
  }

  return {
    sources: effectiveSources,
    reportBySourceId,
    accountsWithRelay: Array.from(accountAgg.values()),
  };
}

export function shouldAutoSync(lastSyncAt, nowMs = Date.now(), thresholdHours = 6) {
  if (!lastSyncAt) return true;
  const parsedMs = Date.parse(String(lastSyncAt));
  if (!Number.isFinite(parsedMs)) return true;
  const thresholdMs = Math.max(0, Number(thresholdHours) || 6) * 3600 * 1000;
  return nowMs - parsedMs >= thresholdMs;
}

export const SYNCABLE_PREF_KEYS = [
  "accounts",
  "aliases",
  "budgets",
  "categoryIcons",
  "corrections",
  "deletedExpenseCats",
  "deletedIncomeCats",
  "incomeRules",
  "recFlags",
  "refunds",
  "renamedDefaults",
  "rules",
  "subAccounts",
  "tags",
  "theme",
  "tolPct",
  "defaultImportAccount",
];

function cloneJson(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

export function extractSyncablePrefs(prefs = {}) {
  const payload = { v: 1 };
  for (const key of SYNCABLE_PREF_KEYS) {
    if (prefs && prefs[key] !== undefined) {
      payload[key] = cloneJson(prefs[key]);
    }
  }
  const cfg = prefs?.apiConfig || {};
  payload.apiSettings = {
    accountNames: cloneJson(cfg.accountNames && typeof cfg.accountNames === "object" ? cfg.accountNames : {}),
    ignoredAccounts: Array.isArray(cfg.ignoredAccounts) ? [...cfg.ignoredAccounts] : [],
    autoSyncOnOpen: cfg.autoSyncOnOpen !== false,
  };
  return payload;
}

export function mergeSyncedPrefs(localPrefs = {}, remotePayload = {}) {
  const next = { ...(localPrefs || {}) };
  if (remotePayload && typeof remotePayload === "object") {
    for (const key of SYNCABLE_PREF_KEYS) {
      if (Object.prototype.hasOwnProperty.call(remotePayload, key) && remotePayload[key] !== undefined) {
        next[key] = cloneJson(remotePayload[key]);
      }
    }
    if (remotePayload.apiSettings && typeof remotePayload.apiSettings === "object") {
      const localApi = next.apiConfig && typeof next.apiConfig === "object" ? next.apiConfig : {};
      const rApi = remotePayload.apiSettings;
      next.apiConfig = {
        ...localApi,
        accountNames:
          rApi.accountNames && typeof rApi.accountNames === "object"
            ? cloneJson(rApi.accountNames)
            : cloneJson(localApi.accountNames || {}),
        ignoredAccounts: Array.isArray(rApi.ignoredAccounts)
          ? [...rApi.ignoredAccounts]
          : Array.isArray(localApi.ignoredAccounts)
          ? [...localApi.ignoredAccounts]
          : [],
        autoSyncOnOpen:
          typeof rApi.autoSyncOnOpen === "boolean"
            ? rApi.autoSyncOnOpen
            : localApi.autoSyncOnOpen !== false,
      };
    }
  }
  return next;
}

function bytesToB64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(String(b64 || "").trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function derivePrefsAesKey(secretToken, saltBytes, iterations, usages) {
  const clean = String(secretToken || "").trim();
  if (!clean) {
    throw new ApiClientError("Jeton secret (API_TOKEN) manquant.", { code: "MISSING_TOKEN" });
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new ApiClientError("Web Crypto API indisponible sur cet appareil.", { code: "NO_WEBCRYPTO" });
  }
  const baseKey = await subtle.importKey(
    "raw",
    new TextEncoder().encode(`mbongo-prefs-e2ee-v1:${clean}`),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

export async function encryptPrefsEnvelope(syncablePrefs, secretToken, iterations = 120000) {
  const rand = globalThis.crypto;
  if (!rand?.getRandomValues || !rand?.subtle) {
    throw new ApiClientError("Web Crypto API indisponible.", { code: "NO_WEBCRYPTO" });
  }
  const salt = rand.getRandomValues(new Uint8Array(16));
  const iv = rand.getRandomValues(new Uint8Array(12));
  const key = await derivePrefsAesKey(secretToken, salt, iterations, ["encrypt"]);
  const plainBytes = new TextEncoder().encode(JSON.stringify(syncablePrefs || {}));
  const cipherBuf = await rand.subtle.encrypt({ name: "AES-GCM", iv }, key, plainBytes);
  return {
    v: 1,
    alg: "PBKDF2-SHA256+AES-256-GCM",
    iterations,
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    ciphertext: bytesToB64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptPrefsEnvelope(envelope, secretToken) {
  if (
    !envelope ||
    typeof envelope !== "object" ||
    envelope.v !== 1 ||
    !envelope.salt ||
    !envelope.iv ||
    !envelope.ciphertext
  ) {
    throw new ApiClientError("Format de sauvegarde chiffrée invalide.", { code: "INVALID_ENVELOPE" });
  }
  const salt = b64ToBytes(envelope.salt);
  const iv = b64ToBytes(envelope.iv);
  const cipherBytes = b64ToBytes(envelope.ciphertext);
  const iterations = Math.max(1000, Number(envelope.iterations) || 120000);
  const key = await derivePrefsAesKey(secretToken, salt, iterations, ["decrypt"]);
  try {
    const plainBuf = await globalThis.crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
    const jsonText = new TextDecoder().decode(plainBuf);
    return JSON.parse(jsonText);
  } catch {
    throw new ApiClientError(
      "Impossible de déchiffrer les réglages (vérifiez que API_TOKEN est identique sur vos appareils).",
      { code: "DECRYPT_FAILED" }
    );
  }
}

export async function pushEncryptedPrefs(apiConfig, prefs, fetchImpl = fetch) {
  const payload = extractSyncablePrefs(prefs);
  const envelope = await encryptPrefsEnvelope(payload, apiConfig?.token);
  try {
    return await apiRequest(apiConfig, "/prefs-sync", {
      method: "POST",
      body: { envelope },
      fetchImpl,
    });
  } catch (err) {
    if (err.status === 404 || err.code === "NOT_FOUND") {
      throw new ApiClientError(
        "Route /prefs-sync absente : mettez à jour votre Worker Cloudflare (git pull + npx wrangler deploy).",
        { status: 404, code: "WORKER_UPDATE_REQUIRED" }
      );
    }
    throw err;
  }
}

export async function pullEncryptedPrefs(apiConfig, fetchImpl = fetch) {
  let res;
  try {
    res = await apiRequest(apiConfig, "/prefs-sync", { method: "GET", fetchImpl });
  } catch (err) {
    if (err.status === 404 || err.code === "NOT_FOUND") {
      throw new ApiClientError(
        "Route /prefs-sync absente : mettez à jour votre Worker Cloudflare (git pull + npx wrangler deploy).",
        { status: 404, code: "WORKER_UPDATE_REQUIRED" }
      );
    }
    throw err;
  }
  if (!res.exists || !res.envelope) {
    return { exists: false, prefs: null, updatedAt: null };
  }
  const decrypted = await decryptPrefsEnvelope(res.envelope, apiConfig?.token);
  return {
    exists: true,
    prefs: decrypted,
    updatedAt: res.envelope.updatedAt || null,
  };
}
