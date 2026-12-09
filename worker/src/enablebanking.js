import { signEnableBankingJWT } from "./crypto.js";

export const DEFAULT_EB_BASE_URL = "https://api.enablebanking.com";
const ASPSPS_CACHE_TTL_SECONDS = 86400; // 24h

export class EnableBankingError extends Error {
  constructor(message, { status = 500, code = "EB_ERROR", raw = null } = {}) {
    super(message);
    this.name = "EnableBankingError";
    this.status = status;
    this.code = code;
    this.raw = raw;
  }
}

export function isExpiredSessionError(err) {
  if (!err) return false;
  const code = String(err.code || "").toUpperCase();
  const msg = String(err.message || "").toUpperCase();
  return (
    code === "EXPIRED_SESSION" ||
    code === "SESSION_EXPIRED" ||
    code === "INVALID_SESSION" ||
    msg.includes("EXPIRED_SESSION") ||
    msg.includes("SESSION EXPIRED")
  );
}

export async function ebRequest(
  env,
  path,
  { method = "GET", body = undefined, headers = {}, fetchImpl = fetch } = {}
) {
  const baseUrl = String(env.EB_API_BASE || DEFAULT_EB_BASE_URL).replace(/\/+$/, "");
  const jwt = await signEnableBankingJWT(env.EB_APP_ID, env.EB_PRIVATE_KEY);

  const reqHeaders = {
    Authorization: `Bearer ${jwt}`,
    Accept: "application/json",
    ...headers,
  };
  let payload;
  if (body !== undefined) {
    reqHeaders["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const res = await fetchImpl(`${baseUrl}${path}`, {
    method,
    headers: reqHeaders,
    body: payload,
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!res.ok) {
    const code = data?.error || data?.code || `HTTP_${res.status}`;
    const msg =
      data?.message ||
      data?.detail ||
      (typeof data?.error === "string" ? data.error : null) ||
      `Erreur Enable Banking (${res.status})`;
    throw new EnableBankingError(msg, { status: res.status, code, raw: data });
  }

  return data || {};
}

export async function listAspsps(env, country = "FR", fetchImpl = fetch) {
  const cc = String(country || "FR").toUpperCase().slice(0, 2);
  const cacheKey = `aspsps_cache:${cc}`;

  if (env.MBONGO_KV) {
    const cached = await env.MBONGO_KV.get(cacheKey, "json");
    if (Array.isArray(cached)) {
      return cached;
    }
  }

  const data = await ebRequest(env, `/aspsps?country=${encodeURIComponent(cc)}`, {
    fetchImpl,
  });

  const rawList = Array.isArray(data.aspsps) ? data.aspsps : [];
  const mapped = rawList
    .map((b) => ({
      name: b.name || "",
      country: b.country || cc,
      logo: b.logo || "",
      bic: b.bic || "",
      psuTypes: Array.isArray(b.psu_types) ? b.psu_types : ["personal"],
      maxConsentValidity: Number(b.maximum_consent_validity || 0) || 90 * 86400,
    }))
    .filter((b) => b.name)
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));

  if (env.MBONGO_KV) {
    await env.MBONGO_KV.put(cacheKey, JSON.stringify(mapped), {
      expirationTtl: ASPSPS_CACHE_TTL_SECONDS,
    });
  }

  return mapped;
}

export async function startAuth(
  env,
  { aspspName, country, psuType = "personal", redirectUrl, state, maxConsentValidity },
  fetchImpl = fetch
) {
  const rawMax = Number(maxConsentValidity) || 90 * 86400;
  const cappedSeconds = Math.max(86400, Math.min(rawMax, 180 * 86400) - 3600);
  const validUntil = new Date(Date.now() + cappedSeconds * 1000).toISOString();

  const data = await ebRequest(env, "/auth", {
    method: "POST",
    body: {
      access: {
        balances: true,
        transactions: true,
        valid_until: validUntil,
      },
      aspsp: {
        name: aspspName,
        country: String(country || "FR").toUpperCase(),
      },
      state,
      redirect_url: redirectUrl,
      psu_type: psuType || "personal",
    },
    fetchImpl,
  });

  if (!data.url) {
    throw new EnableBankingError("URL d'autorisation absente dans la réponse Enable Banking.", {
      status: 502,
      code: "MISSING_AUTH_URL",
      raw: data,
    });
  }

  return {
    authUrl: data.url,
    authorizationId: data.authorization_id || null,
    validUntil,
  };
}

export async function createSession(env, code, fetchImpl = fetch) {
  return ebRequest(env, "/sessions", {
    method: "POST",
    body: { code },
    fetchImpl,
  });
}

export async function deleteSession(env, sessionId, fetchImpl = fetch) {
  return ebRequest(env, `/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    fetchImpl,
  });
}

export function computeStableAccountId(acc) {
  return (
    acc?.identification_hash ||
    (Array.isArray(acc?.identification_hashes) && acc.identification_hashes[0]) ||
    acc?.account_id?.iban ||
    acc?.account_id?.other?.identification ||
    acc?.uid ||
    ""
  );
}

export function maskIban(iban) {
  const clean = String(iban || "").replace(/\s+/g, "").toUpperCase();
  if (clean.length < 8) return clean;
  return `${clean.slice(0, 4)} •••• ${clean.slice(-4)}`;
}

export function parseEbAmount(raw) {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : NaN;
  }
  if (raw === null || raw === undefined) return NaN;
  const cleaned = String(raw).trim().replace(/\s+/g, "").replace(",", ".");
  return cleaned ? Number(cleaned) : NaN;
}

export function normalizeTransaction(tx, defaultCurrency = "EUR") {
  if (!tx || typeof tx !== "object") return null;
  const rawStatus = String(tx.status || "BOOK").toUpperCase();
  if (rawStatus === "CANC" || rawStatus === "CNCL") return null;

  const isPending = rawStatus === "PDNG" || rawStatus === "PENDING";
  const rawAmt = parseEbAmount(
    tx.transaction_amount?.amount ??
      tx.instructed_amount?.amount ??
      tx.amount?.amount ??
      tx.amount
  );
  if (!Number.isFinite(rawAmt)) return null;

  const indicator = String(tx.credit_debit_indicator || "").toUpperCase();
  let amount = rawAmt;
  if (indicator === "DBIT" || indicator === "DEBIT") amount = -Math.abs(rawAmt);
  else if (indicator === "CRDT" || indicator === "CREDIT") amount = Math.abs(rawAmt);

  const dateRaw = isPending
    ? tx.transaction_date ||
      tx.value_date ||
      tx.booking_date ||
      tx.expected_booking_date ||
      new Date().toISOString().slice(0, 10)
    : tx.booking_date ||
      tx.transaction_date ||
      tx.value_date ||
      tx.expected_booking_date ||
      "";
  const date = String(dateRaw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const counterparty =
    amount < 0
      ? tx.creditor?.name || tx.debtor?.name || ""
      : tx.debtor?.name || tx.creditor?.name || "";
  const remittance = Array.isArray(tx.remittance_information)
    ? tx.remittance_information.filter(Boolean).join(" ").trim()
    : String(tx.remittance_information || "").trim();
  const note = String(tx.note || "").trim();
  const btcDesc = String(tx.bank_transaction_code?.description || "").trim();

  const cpClean = String(counterparty).trim();
  let label = "";
  if (cpClean && remittance) {
    if (remittance.toLowerCase().includes(cpClean.toLowerCase())) {
      label = remittance;
    } else {
      label = `${cpClean} — ${remittance}`;
    }
  } else {
    label = cpClean || remittance || note || btcDesc || "Opération bancaire";
  }
  label = label.replace(/\s+/g, " ").trim();

  const ref = String(tx.entry_reference || tx.transaction_id || "").trim();
  const bankCat = String(btcDesc || tx.merchant_category_code || "").trim();
  const currency = String(
    tx.transaction_amount?.currency ||
      tx.instructed_amount?.currency ||
      tx.amount?.currency ||
      defaultCurrency ||
      "EUR"
  ).toUpperCase();

  return {
    status: isPending ? "PDNG" : "BOOK",
    date,
    label,
    amount: Math.round(amount * 100) / 100,
    currency,
    ref,
    bankCat,
  };
}

function buildTransactionQuery({ dateFrom, dateTo, strategy, continuationKey }) {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo && strategy !== "longest") params.set("date_to", dateTo);
  if (strategy) params.set("strategy", strategy);
  if (continuationKey) params.set("continuation_key", continuationKey);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

function daysAgoISO(days) {
  const dt = new Date(Date.now() - days * 86400 * 1000);
  return dt.toISOString().slice(0, 10);
}

export async function fetchAccountTransactions(
  env,
  accountUid,
  {
    dateFrom = null,
    dateTo = null,
    full = false,
    strategy = null,
    continuationKey = null,
    psuIp = "",
    psuUserAgent = "",
    maxPages = 15,
    defaultCurrency = "EUR",
  } = {},
  fetchImpl = fetch
) {
  let usePsuHeaders = Boolean(psuIp && psuUserAgent);
  const isFullInitial = Boolean(full && !dateFrom && !strategy && !continuationKey);

  const attempts = [];
  const pushAttempt = (s, df) => {
    const key = `${s ?? ""}|${df ?? ""}`;
    if (!attempts.some((a) => `${a.strategy ?? ""}|${a.dateFrom ?? ""}` === key)) {
      attempts.push({ strategy: s, dateFrom: df });
    }
  };

  if (continuationKey) {
    pushAttempt(strategy ?? null, dateFrom);
  } else if (isFullInitial) {
    pushAttempt("longest", null);
    pushAttempt("default", daysAgoISO(89));
    pushAttempt(null, null);
    pushAttempt("default", daysAgoISO(30));
  } else {
    pushAttempt(strategy || "default", dateFrom);
    pushAttempt("default", daysAgoISO(89));
    pushAttempt(null, null);
  }

  const buildHeaders = () =>
    usePsuHeaders
      ? {
          "Psu-Ip-Address": psuIp,
          "Psu-User-Agent": psuUserAgent,
        }
      : {};

  let lastAttemptError = null;
  let emptySuccessResult = null;

  for (const attempt of attempts) {
    const booked = [];
    const pending = [];
    let nextKey = continuationKey || null;
    let pagesFetched = 0;
    let rawCount = 0;
    let droppedCount = 0;
    let attemptSucceeded = false;

    while (pagesFetched < maxPages) {
      const qs = buildTransactionQuery({
        dateFrom: attempt.dateFrom,
        dateTo,
        strategy: attempt.strategy,
        continuationKey: nextKey,
      });

      let pageData;
      try {
        pageData = await ebRequest(
          env,
          `/accounts/${encodeURIComponent(accountUid)}/transactions${qs}`,
          { headers: buildHeaders(), fetchImpl }
        );
      } catch (err) {
        if (isExpiredSessionError(err) || err.status === 429) {
          throw err;
        }
        // Certaines banques rejettent le combo partiel d'en-têtes PSU -> retry sans en-têtes
        if (
          usePsuHeaders &&
          pagesFetched === 0 &&
          !nextKey &&
          (err.status === 400 || err.status === 403 || err.status === 422)
        ) {
          usePsuHeaders = false;
          continue;
        }
        lastAttemptError = err;
        break;
      }

      attemptSucceeded = true;
      pagesFetched++;
      const rawTxs = Array.isArray(pageData.transactions) ? pageData.transactions : [];
      rawCount += rawTxs.length;
      for (const rawTx of rawTxs) {
        const norm = normalizeTransaction(rawTx, defaultCurrency);
        if (!norm) {
          droppedCount++;
          continue;
        }
        if (norm.status === "PDNG") pending.push(norm);
        else booked.push(norm);
      }

      const cont = pageData.continuation_key;
      if (!cont) {
        nextKey = null;
        break;
      }
      nextKey = cont;
    }

    if (!attemptSucceeded) {
      continue;
    }

    const result = {
      booked,
      pending,
      continuationKey: nextKey,
      pagesFetched,
      rawCount,
      droppedCount,
      effectiveDateFrom: attempt.dateFrom,
      effectiveStrategy: attempt.strategy,
    };

    if (booked.length > 0 || pending.length > 0 || nextKey) {
      return result;
    }

    if (!emptySuccessResult) {
      emptySuccessResult = result;
    }

    if (rawCount > 0 || !isFullInitial) {
      return result;
    }
  }

  if (emptySuccessResult) {
    return emptySuccessResult;
  }
  throw lastAttemptError || new EnableBankingError("Impossible de récupérer les transactions.");
}

export async function fetchAccountBalance(
  env,
  accountUid,
  { psuIp = "", psuUserAgent = "", defaultCurrency = "EUR" } = {},
  fetchImpl = fetch
) {
  let headers =
    psuIp && psuUserAgent
      ? { "Psu-Ip-Address": psuIp, "Psu-User-Agent": psuUserAgent }
      : {};

  let data;
  try {
    data = await ebRequest(
      env,
      `/accounts/${encodeURIComponent(accountUid)}/balances`,
      { headers, fetchImpl }
    );
  } catch (err) {
    if (
      headers["Psu-Ip-Address"] &&
      !isExpiredSessionError(err) &&
      (err.status === 400 || err.status === 403 || err.status === 422)
    ) {
      try {
        data = await ebRequest(
          env,
          `/accounts/${encodeURIComponent(accountUid)}/balances`,
          { headers: {}, fetchImpl }
        );
      } catch {
        return null;
      }
    } else {
      return null;
    }
  }

  const list = Array.isArray(data?.balances) ? data.balances : [];
  if (!list.length) return null;

  const preference = ["CLBD", "ITBD", "XPCD", "ITAV", "CLAV"];
  let chosen = null;
  for (const code of preference) {
    chosen = list.find((b) => String(b.balance_type || "").toUpperCase() === code);
    if (chosen) break;
  }
  if (!chosen) chosen = list[0];

  const amt = parseEbAmount(chosen?.balance_amount?.amount);
  if (!Number.isFinite(amt)) return null;

  return {
    amount: Math.round(amt * 100) / 100,
    currency: String(chosen?.balance_amount?.currency || defaultCurrency || "EUR").toUpperCase(),
    balanceType: String(chosen?.balance_type || ""),
    referenceDate: chosen?.reference_date || null,
  };
}
