import { importPrivateKey, timingSafeEqual } from "./crypto.js";
import {
  computeStableAccountId,
  createSession,
  deleteSession,
  EnableBankingError,
  fetchAccountBalance,
  fetchAccountTransactions,
  isExpiredSessionError,
  listAspsps,
  maskIban,
  startAuth,
} from "./enablebanking.js";

function parseAllowedOrigins(env) {
  return String(env.ALLOWED_ORIGIN || "https://clmtb9.github.io")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function getCorsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = parseAllowedOrigins(env);
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (allowed.includes("*")) {
    headers["Access-Control-Allow-Origin"] = origin || "*";
  } else if (origin && allowed.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  } else if (allowed.length) {
    headers["Access-Control-Allow-Origin"] = allowed[0];
  }
  return headers;
}

function jsonResponse(data, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders,
    },
  });
}

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function htmlPage({ ok = true, title, message, detail = "", appUrl }) {
  const accent = ok ? "#22c55e" : "#ef4444";
  const badge = ok ? "Connexion réussie" : "Connexion interrompue";
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Mbongo · ${escHtml(title)}</title>
  <style>
    :root { color-scheme: dark; }
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      padding: 20px; background: #0e0e10; color: #fafafa;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    }
    .card {
      width: 100%; max-width: 420px; background: #18181b; border: 1px solid #27272a;
      border-radius: 22px; padding: 24px; display: flex; flex-direction: column; gap: 14px;
    }
    .badge {
      display: inline-flex; align-self: flex-start; padding: 4px 10px; border-radius: 999px;
      font-size: 0.78rem; font-weight: 700; color: ${accent};
      border: 1px solid ${accent}55; background: ${accent}18;
    }
    h1 { margin: 0; font-size: 1.25rem; letter-spacing: -0.02em; }
    p { margin: 0; color: #a1a1aa; font-size: 0.94rem; line-height: 1.5; }
    .detail {
      background: #0e0e10; border: 1px solid #27272a; border-radius: 12px;
      padding: 10px 12px; font-size: 0.84rem; color: #d4d4d8;
    }
    .btn {
      display: inline-flex; justify-content: center; align-items: center;
      background: #fafafa; color: #09090b; text-decoration: none; font-weight: 700;
      padding: 12px 16px; border-radius: 12px; margin-top: 4px;
    }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">${escHtml(badge)}</span>
    <h1>${escHtml(title)}</h1>
    <p>${escHtml(message)}</p>
    ${detail ? `<div class="detail">${escHtml(detail)}</div>` : ""}
    <a class="btn" href="${escHtml(appUrl)}">Retourner dans Mbongo</a>
  </div>
</body>
</html>`;
}

function isAuthorized(request, env) {
  const expected = String(env.API_TOKEN || "").trim();
  if (!expected) return false;
  const auth = request.headers.get("Authorization") || "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  return timingSafeEqual(match[1].trim(), expected);
}

async function listAllConnectionsFromKV(kv) {
  if (!kv) return [];
  const listed = await kv.list({ prefix: "conn:" });
  const keys = Array.isArray(listed?.keys) ? listed.keys : [];
  const out = [];
  for (const k of keys) {
    const item = await kv.get(k.name, "json");
    if (item) out.push(item);
  }
  return out.sort((a, b) => String(a.aspspName || "").localeCompare(String(b.aspspName || ""), "fr"));
}

function enrichConnectionStatus(conn) {
  const nowMs = Date.now();
  const validMs = conn.validUntil ? new Date(conn.validUntil).getTime() : 0;
  const daysRemaining = validMs ? Math.ceil((validMs - nowMs) / 86400000) : null;
  const expired = conn.status === "expired" || (validMs > 0 && validMs <= nowMs);
  return {
    id: conn.id,
    aspspName: conn.aspspName,
    country: conn.country,
    psuType: conn.psuType || "personal",
    status: expired ? "expired" : "active",
    expired,
    createdAt: conn.createdAt,
    validUntil: conn.validUntil || null,
    daysRemaining,
    accounts: (conn.accounts || []).map((a) => ({
      uid: a.uid,
      stableId: a.stableId,
      name: a.name,
      ibanMasked: a.ibanMasked || "",
      currency: a.currency || "EUR",
      cashAccountType: a.cashAccountType || "",
      lastSyncedAt: a.lastSyncedAt || null,
    })),
  };
}

export async function handleRequest(request, env, fetchImpl = fetch) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const cors = getCorsHeaders(request, env);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }

  const appUrl = env.MBONGO_APP_URL || "https://clmtb9.github.io/mbongo/";

  // Callback OAuth Enable Banking (appelé par redirection du navigateur de l'utilisateur)
  if (request.method === "GET" && path === "/callback") {
    const oauthErr = url.searchParams.get("error");
    const oauthErrDesc = url.searchParams.get("error_description") || "";
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");

    if (oauthErr) {
      return new Response(
        htmlPage({
          ok: false,
          title: "Autorisation refusée ou annulée",
          message: "La banque n'a pas finalisé l'autorisation d'accès en lecture.",
          detail: oauthErrDesc || oauthErr,
          appUrl,
        }),
        { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }

    if (!code || !state) {
      return new Response(
        htmlPage({
          ok: false,
          title: "Paramètres OAuth manquants",
          message: "Le lien de retour bancaire est incomplet (code ou state absent).",
          appUrl,
        }),
        { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }

    if (!env.MBONGO_KV) {
      return new Response(
        htmlPage({
          ok: false,
          title: "Stockage KV non configuré",
          message: "Le namespace MBONGO_KV est requis pour enregistrer la session bancaire.",
          appUrl,
        }),
        { status: 500, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }

    const stateKey = `auth_state:${state}`;
    const pendingState = await env.MBONGO_KV.get(stateKey, "json");
    if (!pendingState) {
      return new Response(
        htmlPage({
          ok: false,
          title: "Session d'autorisation expirée",
          message: "Ce lien de connexion a déjà été utilisé ou a expiré. Relancez la connexion depuis Mbongo.",
          appUrl,
        }),
        { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }
    await env.MBONGO_KV.delete(stateKey);

    try {
      const session = await createSession(env, code, fetchImpl);
      const existingConnections = await listAllConnectionsFromKV(env.MBONGO_KV);

      let targetConn = null;
      if (pendingState.replaceConnectionId) {
        targetConn = existingConnections.find((c) => c.id === pendingState.replaceConnectionId) || null;
      }
      if (!targetConn) {
        targetConn =
          existingConnections.find(
            (c) =>
              c.aspspName === (session.aspsp?.name || pendingState.aspspName) &&
              c.country === (session.aspsp?.country || pendingState.country)
          ) || null;
      }

      const prevLastSyncedByStable = new Map();
      if (targetConn) {
        for (const a of targetConn.accounts || []) {
          if (a.stableId && a.lastSyncedAt) {
            prevLastSyncedByStable.set(a.stableId, a.lastSyncedAt);
          }
        }
        if (targetConn.sessionId && targetConn.sessionId !== session.session_id) {
          await deleteSession(env, targetConn.sessionId, fetchImpl).catch(() => {});
        }
      }

      const connectionId = targetConn?.id || crypto.randomUUID();
      const rawAccounts = Array.isArray(session.accounts) ? session.accounts : [];
      const accounts = rawAccounts.map((acc, idx) => {
        const stableId = computeStableAccountId(acc);
        const iban = acc.account_id?.iban || "";
        const labelBase =
          acc.name ||
          acc.details ||
          acc.product ||
          `${pendingState.aspspName} ${idx + 1}`;
        return {
          uid: acc.uid,
          stableId,
          name: String(labelBase).trim(),
          ibanMasked: maskIban(iban),
          currency: acc.currency || "EUR",
          cashAccountType: acc.cash_account_type || "",
          lastSyncedAt: prevLastSyncedByStable.get(stableId) || null,
        };
      });

      const connRecord = {
        id: connectionId,
        sessionId: session.session_id,
        aspspName: session.aspsp?.name || pendingState.aspspName,
        country: session.aspsp?.country || pendingState.country,
        psuType: session.psu_type || pendingState.psuType || "personal",
        status: "active",
        createdAt: new Date().toISOString(),
        validUntil: session.access?.valid_until || pendingState.validUntil || null,
        accounts,
      };

      await env.MBONGO_KV.put(`conn:${connectionId}`, JSON.stringify(connRecord));

      if (accounts.length === 0) {
        return new Response(
          htmlPage({
            ok: false,
            title: `${connRecord.aspspName} connecté, mais aucun compte retourné`,
            message:
              "En mode gratuit « Restricted Production », Enable Banking n'expose que les comptes préalablement liés dans votre Control Panel.",
            detail:
              "Allez sur Enable Banking → Applications → votre app → « Activate by linking accounts », liez ce compte puis relancez la connexion dans Mbongo.",
            appUrl,
          }),
          { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }

      const accountSummary = accounts
        .map((a) => (a.ibanMasked ? `${a.name} (${a.ibanMasked})` : a.name))
        .join(" · ");

      return new Response(
        htmlPage({
          ok: true,
          title: `${connRecord.aspspName} connecté`,
          message:
            "Autorisation enregistrée. Vous pouvez revenir dans l'application Mbongo et lancer une synchronisation.",
          detail: `${accounts.length} compte${accounts.length > 1 ? "s" : ""} : ${accountSummary}`,
          appUrl,
        }),
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    } catch (err) {
      return new Response(
        htmlPage({
          ok: false,
          title: "Échec de finalisation bancaire",
          message: "Impossible de créer la session auprès d'Enable Banking.",
          detail: err.message || String(err),
          appUrl,
        }),
        { status: 502, headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }
  }

  // Toutes les autres routes API exigent le Bearer token
  if (!isAuthorized(request, env)) {
    return jsonResponse(
      { ok: false, errorCode: "UNAUTHORIZED", message: "Jeton API invalide ou absent." },
      401,
      cors
    );
  }

  try {
    // GET /health
    if (request.method === "GET" && path === "/health") {
      const hasAppId = Boolean(env.EB_APP_ID);
      const hasKv = Boolean(env.MBONGO_KV);
      let keyValid = false;
      let keyError = null;
      if (env.EB_PRIVATE_KEY) {
        try {
          await importPrivateKey(env.EB_PRIVATE_KEY);
          keyValid = true;
        } catch (err) {
          keyError = err.message;
        }
      } else {
        keyError = "EB_PRIVATE_KEY absente.";
      }

      const conns = hasKv ? await listAllConnectionsFromKV(env.MBONGO_KV) : [];
      const ready = hasAppId && hasKv && keyValid;

      return jsonResponse(
        {
          ok: ready,
          appIdConfigured: hasAppId,
          privateKeyValid: keyValid,
          privateKeyError: keyError,
          kvConfigured: hasKv,
          connectionsCount: conns.length,
        },
        ready ? 200 : 500,
        cors
      );
    }

    // GET /banks?country=FR
    if (request.method === "GET" && path === "/banks") {
      const country = (url.searchParams.get("country") || "FR").toUpperCase().slice(0, 2);
      const banks = await listAspsps(env, country, fetchImpl);
      return jsonResponse({ ok: true, country, banks }, 200, cors);
    }

    // POST /connect
    if (request.method === "POST" && path === "/connect") {
      if (!env.MBONGO_KV) {
        return jsonResponse(
          { ok: false, errorCode: "KV_MISSING", message: "Binding MBONGO_KV manquant." },
          500,
          cors
        );
      }
      const body = await request.json().catch(() => ({}));
      const aspspName = String(body.aspspName || "").trim();
      const country = String(body.country || "FR").toUpperCase().slice(0, 2);
      const psuType = String(body.psuType || "personal").trim();
      const replaceConnectionId = body.replaceConnectionId ? String(body.replaceConnectionId) : null;
      const maxConsentValidity = body.maxConsentValidity ? Number(body.maxConsentValidity) : undefined;

      if (!aspspName) {
        return jsonResponse(
          { ok: false, errorCode: "BAD_REQUEST", message: "Nom de banque (aspspName) requis." },
          400,
          cors
        );
      }

      const state = crypto.randomUUID();
      const redirectUrl = `${url.origin}/callback`;
      const auth = await startAuth(
        env,
        { aspspName, country, psuType, redirectUrl, state, maxConsentValidity },
        fetchImpl
      );

      await env.MBONGO_KV.put(
        `auth_state:${state}`,
        JSON.stringify({
          aspspName,
          country,
          psuType,
          replaceConnectionId,
          validUntil: auth.validUntil,
          createdAt: new Date().toISOString(),
        }),
        { expirationTtl: 1800 }
      );

      return jsonResponse({ ok: true, authUrl: auth.authUrl, state }, 200, cors);
    }

    // GET /connections
    if (request.method === "GET" && path === "/connections") {
      if (!env.MBONGO_KV) {
        return jsonResponse({ ok: true, connections: [] }, 200, cors);
      }
      const conns = await listAllConnectionsFromKV(env.MBONGO_KV);
      return jsonResponse(
        { ok: true, connections: conns.map(enrichConnectionStatus) },
        200,
        cors
      );
    }

    // DELETE /connections/:id
    if (request.method === "DELETE" && path.startsWith("/connections/")) {
      if (!env.MBONGO_KV) {
        return jsonResponse({ ok: false, message: "Binding MBONGO_KV manquant." }, 500, cors);
      }
      const id = decodeURIComponent(path.slice("/connections/".length));
      const key = `conn:${id}`;
      const conn = await env.MBONGO_KV.get(key, "json");
      if (!conn) {
        return jsonResponse({ ok: false, errorCode: "NOT_FOUND", message: "Connexion introuvable." }, 404, cors);
      }
      if (conn.sessionId) {
        await deleteSession(env, conn.sessionId, fetchImpl).catch(() => {});
      }
      await env.MBONGO_KV.delete(key);
      return jsonResponse({ ok: true, deletedId: id }, 200, cors);
    }

    // POST /sync
    if (request.method === "POST" && path === "/sync") {
      if (!env.MBONGO_KV) {
        return jsonResponse({ ok: false, message: "Binding MBONGO_KV manquant." }, 500, cors);
      }
      const body = await request.json().catch(() => ({}));
      const connectionId = String(body.connectionId || "").trim();
      const accountUid = String(body.accountUid || "").trim();
      const dateFrom = body.dateFrom ? String(body.dateFrom).slice(0, 10) : null;
      const full = Boolean(body.full);
      const strategy = body.strategy ? String(body.strategy) : null;
      const continuationKey = body.continuationKey ? String(body.continuationKey) : null;
      const includeBalance = body.includeBalance !== false;

      if (!connectionId || !accountUid) {
        return jsonResponse(
          { ok: false, errorCode: "BAD_REQUEST", message: "connectionId et accountUid requis." },
          400,
          cors
        );
      }

      const key = `conn:${connectionId}`;
      const conn = await env.MBONGO_KV.get(key, "json");
      if (!conn) {
        return jsonResponse(
          { ok: false, errorCode: "NOT_FOUND", message: "Connexion bancaire introuvable." },
          404,
          cors
        );
      }

      const account = (conn.accounts || []).find((a) => a.uid === accountUid);
      if (!account) {
        return jsonResponse(
          { ok: false, errorCode: "ACCOUNT_NOT_FOUND", message: "Compte introuvable dans cette connexion." },
          404,
          cors
        );
      }

      const psuIp = request.headers.get("CF-Connecting-IP") || "";
      const psuUserAgent = request.headers.get("User-Agent") || "";

      try {
        const txResult = await fetchAccountTransactions(
          env,
          accountUid,
          {
            dateFrom,
            full,
            strategy,
            continuationKey,
            psuIp,
            psuUserAgent,
            defaultCurrency: account.currency || "EUR",
          },
          fetchImpl
        );

        const balance =
          includeBalance && !continuationKey
            ? await fetchAccountBalance(
                env,
                accountUid,
                { psuIp, psuUserAgent, defaultCurrency: account.currency || "EUR" },
                fetchImpl
              )
            : null;

        const syncedAt = new Date().toISOString();
        if (!txResult.continuationKey) {
          account.lastSyncedAt = syncedAt;
          conn.status = "active";
          await env.MBONGO_KV.put(key, JSON.stringify(conn));
        }

        return jsonResponse(
          {
            ok: true,
            connectionId,
            bankName: conn.aspspName,
            account: {
              uid: account.uid,
              stableId: account.stableId,
              name: account.name,
              ibanMasked: account.ibanMasked || "",
              currency: account.currency || "EUR",
            },
            booked: txResult.booked,
            pending: txResult.pending,
            balance,
            continuationKey: txResult.continuationKey,
            effectiveDateFrom: txResult.effectiveDateFrom || null,
            effectiveStrategy: txResult.effectiveStrategy || null,
            pagesFetched: txResult.pagesFetched,
            rawCount: txResult.rawCount ?? 0,
            droppedCount: txResult.droppedCount ?? 0,
            syncedAt,
          },
          200,
          cors
        );
      } catch (err) {
        if (isExpiredSessionError(err)) {
          conn.status = "expired";
          await env.MBONGO_KV.put(key, JSON.stringify(conn));
          return jsonResponse(
            {
              ok: false,
              errorCode: "EXPIRED_SESSION",
              connectionId,
              message: "Consentement bancaire expiré. Veuillez renouveler la connexion.",
            },
            410,
            cors
          );
        }
        throw err;
      }
    }

    // GET / POST / DELETE /prefs-sync — sauvegarde chiffrée bout en bout (AES-GCM côté client)
    if (path === "/prefs-sync") {
      if (!env.MBONGO_KV) {
        return jsonResponse(
          { ok: false, errorCode: "KV_MISSING", message: "Binding MBONGO_KV manquant." },
          500,
          cors
        );
      }
      const prefsKey = "prefs_sync:v1";

      if (request.method === "GET") {
        const envelope = await env.MBONGO_KV.get(prefsKey, "json");
        return jsonResponse(
          { ok: true, exists: Boolean(envelope), envelope: envelope || null },
          200,
          cors
        );
      }

      if (request.method === "POST") {
        const body = await request.json().catch(() => null);
        const envObj = body?.envelope;
        const valid =
          envObj &&
          typeof envObj === "object" &&
          envObj.v === 1 &&
          typeof envObj.alg === "string" &&
          Number.isFinite(Number(envObj.iterations)) &&
          typeof envObj.salt === "string" &&
          envObj.salt.length > 0 &&
          typeof envObj.iv === "string" &&
          envObj.iv.length > 0 &&
          typeof envObj.ciphertext === "string" &&
          envObj.ciphertext.length > 0 &&
          envObj.ciphertext.length <= 512000;

        if (!valid) {
          return jsonResponse(
            { ok: false, errorCode: "BAD_REQUEST", message: "Enveloppe chiffrée invalide ou trop volumineuse." },
            400,
            cors
          );
        }

        const record = {
          v: 1,
          alg: String(envObj.alg),
          iterations: Number(envObj.iterations),
          salt: envObj.salt,
          iv: envObj.iv,
          ciphertext: envObj.ciphertext,
          updatedAt: new Date().toISOString(),
        };
        await env.MBONGO_KV.put(prefsKey, JSON.stringify(record));
        return jsonResponse({ ok: true, updatedAt: record.updatedAt }, 200, cors);
      }

      if (request.method === "DELETE") {
        await env.MBONGO_KV.delete(prefsKey);
        return jsonResponse({ ok: true, deleted: true }, 200, cors);
      }
    }

    return jsonResponse(
      { ok: false, errorCode: "NOT_FOUND", message: "Route introuvable." },
      404,
      cors
    );
  } catch (err) {
    let status = err instanceof EnableBankingError && err.status >= 400 ? err.status : 500;
    if (status === 401) status = 502;
    return jsonResponse(
      {
        ok: false,
        errorCode: err.code || "INTERNAL_ERROR",
        message: err.message || "Erreur interne du relais bancaire.",
      },
      status,
      cors
    );
  }
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
