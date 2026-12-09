import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";

import { signEnableBankingJWT, timingSafeEqual } from "../src/crypto.js";
import {
  computeStableAccountId,
  fetchAccountBalance,
  fetchAccountTransactions,
  maskIban,
  normalizeTransaction,
} from "../src/enablebanking.js";
import { handleRequest } from "../src/index.js";

function createMockKV() {
  const store = new Map();
  return {
    _map: store,
    async get(key, type) {
      if (!store.has(key)) return null;
      const val = store.get(key);
      if (type === "json") return JSON.parse(val);
      return val;
    },
    async put(key, value) {
      store.set(key, String(value));
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const keys = [];
      for (const name of store.keys()) {
        if (name.startsWith(prefix)) keys.push({ name });
      }
      return { keys };
    },
  };
}

function generateTestKeys() {
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pkcs8Pem = pair.privateKey.export({ type: "pkcs8", format: "pem" });
  const pkcs1Pem = pair.privateKey.export({ type: "pkcs1", format: "pem" });
  const publicPem = pair.publicKey.export({ type: "spki", format: "pem" });
  return { pkcs8Pem, pkcs1Pem, publicPem };
}

function verifyJwtSignature(jwt, publicPem) {
  const parts = jwt.split(".");
  assert.equal(parts.length, 3);
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  const ok = verifier.verify(publicPem, Buffer.from(parts[2], "base64url"));
  assert.equal(ok, true, "RS256 signature must verify against public key");
  return { header, payload };
}

test("crypto: signEnableBankingJWT supports PKCS#8, PKCS#1, and escaped \\n", async () => {
  const { pkcs8Pem, pkcs1Pem, publicPem } = generateTestKeys();
  const appId = "11111111-2222-3333-4444-555555555555";

  for (const pem of [pkcs8Pem, pkcs1Pem, pkcs8Pem.replace(/\n/g, "\\n")]) {
    const jwt = await signEnableBankingJWT(appId, pem, 300);
    const { header, payload } = verifyJwtSignature(jwt, publicPem);
    assert.equal(header.typ, "JWT");
    assert.equal(header.alg, "RS256");
    assert.equal(header.kid, appId);
    assert.equal(payload.iss, "enablebanking.com");
    assert.equal(payload.aud, "api.enablebanking.com");
    assert.ok(payload.exp - payload.iat === 300);
  }

  assert.equal(timingSafeEqual("secret-token", "secret-token"), true);
  assert.equal(timingSafeEqual("secret-token", "secret-tokex"), false);
  assert.equal(timingSafeEqual("short", "longer"), false);
});

test("enablebanking: normalizeTransaction handles BOOK, PDNG, CANC, signs, and labels", () => {
  const debit = normalizeTransaction({
    status: "BOOK",
    booking_date: "2026-12-01",
    credit_debit_indicator: "DBIT",
    transaction_amount: { amount: "42.50", currency: "EUR" },
    creditor: { name: "Carrefour Market" },
    remittance_information: ["PAIEMENT CB 1234", "PARIS"],
    entry_reference: "eb-ref-1",
    bank_transaction_code: { description: "Card payment" },
  });
  assert.deepEqual(debit, {
    status: "BOOK",
    date: "2026-12-01",
    label: "Carrefour Market — PAIEMENT CB 1234 PARIS",
    amount: -42.5,
    currency: "EUR",
    ref: "eb-ref-1",
    bankCat: "Card payment",
  });

  const creditNoDup = normalizeTransaction({
    status: "BOOK",
    booking_date: "2026-12-02",
    credit_debit_indicator: "CRDT",
    transaction_amount: { amount: "2450.00", currency: "EUR" },
    debtor: { name: "ACME SAS" },
    remittance_information: ["Virement salaire ACME SAS décembre"],
    transaction_id: "tx-fallback-2",
  });
  assert.equal(creditNoDup.amount, 2450);
  assert.equal(creditNoDup.label, "Virement salaire ACME SAS décembre");
  assert.equal(creditNoDup.ref, "tx-fallback-2");

  const pending = normalizeTransaction({
    status: "PDNG",
    transaction_date: "2026-12-09",
    credit_debit_indicator: "DBIT",
    transaction_amount: { amount: "15.90", currency: "EUR" },
    creditor: { name: "SNCF Connect" },
    entry_reference: "pdng-99",
  });
  assert.equal(pending.status, "PDNG");
  assert.equal(pending.amount, -15.9);
  assert.equal(pending.date, "2026-12-09");

  const cancelled = normalizeTransaction({
    status: "CANC",
    booking_date: "2026-12-03",
    credit_debit_indicator: "DBIT",
    transaction_amount: { amount: "10.00", currency: "EUR" },
  });
  assert.equal(cancelled, null);

  assert.equal(maskIban("FR7630006000011234567890189"), "FR76 •••• 0189");
  assert.equal(
    computeStableAccountId({ identification_hash: "h-1", uid: "u-1" }),
    "h-1"
  );
  assert.equal(
    computeStableAccountId({ identification_hashes: ["h-arr"], uid: "u-1" }),
    "h-arr"
  );
});

test("worker HTTP flow: auth, CORS, health, connect -> callback, renewal, sync pagination, expired, delete", async () => {
  const { pkcs8Pem } = generateTestKeys();
  const kv = createMockKV();
  const env = {
    EB_APP_ID: "app-uuid-test",
    EB_PRIVATE_KEY: pkcs8Pem,
    API_TOKEN: "my-secret-token",
    ALLOWED_ORIGIN: "https://clmtb9.github.io,http://localhost:8000",
    MBONGO_APP_URL: "https://clmtb9.github.io/mbongo/",
    MBONGO_KV: kv,
  };

  let ebSessionCounter = 0;
  let forceExpiredOnSync = false;
  let requireNoPsuHeadersOnFirstAccount = true;
  const deletedSessions = [];

  const mockFetch = async (urlStr, opts = {}) => {
    const u = new URL(urlStr);
    const headers = opts.headers || {};

    if (u.pathname === "/aspsps") {
      return new Response(
        JSON.stringify({
          aspsps: [
            {
              name: "Caisse d'Epargne Ile-de-France",
              country: "FR",
              maximum_consent_validity: 15552000,
              psu_types: ["personal"],
            },
            {
              name: "N26",
              country: "FR",
              maximum_consent_validity: 15552000,
              psu_types: ["personal"],
            },
          ],
        }),
        { status: 200 }
      );
    }

    if (u.pathname === "/auth" && opts.method === "POST") {
      const body = JSON.parse(opts.body);
      return new Response(
        JSON.stringify({
          url: `https://enablebanking.test/authorize?state=${encodeURIComponent(body.state)}`,
          authorization_id: "auth-1",
        }),
        { status: 200 }
      );
    }

    if (u.pathname === "/sessions" && opts.method === "POST") {
      ebSessionCounter++;
      return new Response(
        JSON.stringify({
          session_id: `sess-${ebSessionCounter}`,
          aspsp: { name: "Caisse d'Epargne Ile-de-France", country: "FR" },
          psu_type: "personal",
          access: { valid_until: "2027-06-01T00:00:00.000Z" },
          accounts: [
            {
              uid: `uid-${ebSessionCounter}-a`,
              identification_hash: "stable-ce-1",
              name: "Compte Chèque",
              account_id: { iban: "FR7617515900000800123456789" },
              currency: "EUR",
              cash_account_type: "CACC",
            },
          ],
        }),
        { status: 200 }
      );
    }

    if (u.pathname.startsWith("/sessions/") && opts.method === "DELETE") {
      deletedSessions.push(u.pathname.split("/").pop());
      return new Response(JSON.stringify({}), { status: 200 });
    }

    if (u.pathname.endsWith("/transactions")) {
      if (forceExpiredOnSync) {
        return new Response(
          JSON.stringify({ error: "EXPIRED_SESSION", message: "Consent expired" }),
          { status: 400 }
        );
      }
      if (requireNoPsuHeadersOnFirstAccount && headers["Psu-Ip-Address"]) {
        requireNoPsuHeadersOnFirstAccount = false;
        return new Response(
          JSON.stringify({ error: "PSU_HEADER_NOT_PROVIDED", message: "Missing PSU headers" }),
          { status: 422 }
        );
      }
      const ck = u.searchParams.get("continuation_key");
      if (!ck) {
        // Page 1: empty transactions + continuation_key (Enable Banking documented edge case)
        return new Response(
          JSON.stringify({
            transactions: [],
            continuation_key: "page-2",
          }),
          { status: 200 }
        );
      }
      if (ck === "page-2") {
        return new Response(
          JSON.stringify({
            transactions: [
              {
                status: "BOOK",
                booking_date: "2026-12-05",
                credit_debit_indicator: "DBIT",
                transaction_amount: { amount: "29.90", currency: "EUR" },
                creditor: { name: "Orange" },
                entry_reference: "ce-ref-1",
              },
              {
                status: "PDNG",
                transaction_date: "2026-12-09",
                credit_debit_indicator: "DBIT",
                transaction_amount: { amount: "12.00", currency: "EUR" },
                creditor: { name: "Boulangerie" },
                entry_reference: "ce-pdng-1",
              },
            ],
            continuation_key: null,
          }),
          { status: 200 }
        );
      }
    }

    if (u.pathname.endsWith("/balances")) {
      return new Response(
        JSON.stringify({
          balances: [
            {
              balance_type: "CLBD",
              balance_amount: { amount: "1840.25", currency: "EUR" },
              reference_date: "2026-12-09",
            },
          ],
        }),
        { status: 200 }
      );
    }

    return new Response("Not Found", { status: 404 });
  };

  // 1. Unauthorized without token
  const unauthRes = await handleRequest(
    new Request("https://proxy.workers.dev/health"),
    env,
    mockFetch
  );
  assert.equal(unauthRes.status, 401);

  // 2. CORS preflight
  const preflightRes = await handleRequest(
    new Request("https://proxy.workers.dev/health", {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:8000" },
    }),
    env,
    mockFetch
  );
  assert.equal(preflightRes.status, 204);
  assert.equal(preflightRes.headers.get("Access-Control-Allow-Origin"), "http://localhost:8000");

  // 3. Health check
  const authHeaders = {
    Authorization: "Bearer my-secret-token",
    Origin: "https://clmtb9.github.io",
  };
  const healthRes = await handleRequest(
    new Request("https://proxy.workers.dev/health", { headers: authHeaders }),
    env,
    mockFetch
  );
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.privateKeyValid, true);

  // 4. List banks
  const banksRes = await handleRequest(
    new Request("https://proxy.workers.dev/banks?country=FR", { headers: authHeaders }),
    env,
    mockFetch
  );
  const banksJson = await banksRes.json();
  assert.equal(banksJson.banks.length, 2);

  // 5. Connect + Callback
  const connectRes = await handleRequest(
    new Request("https://proxy.workers.dev/connect", {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({
        aspspName: "Caisse d'Epargne Ile-de-France",
        country: "FR",
        maxConsentValidity: 15552000,
      }),
    }),
    env,
    mockFetch
  );
  const connectJson = await connectRes.json();
  assert.equal(connectJson.ok, true);
  assert.ok(connectJson.state);

  const cbRes = await handleRequest(
    new Request(`https://proxy.workers.dev/callback?code=eb-code-1&state=${encodeURIComponent(connectJson.state)}`),
    env,
    mockFetch
  );
  assert.equal(cbRes.status, 200);
  const cbHtml = await cbRes.text();
  assert.ok(cbHtml.includes("Caisse d&#39;Epargne Ile-de-France connecté"));

  // Replay same state must fail
  const replayRes = await handleRequest(
    new Request(`https://proxy.workers.dev/callback?code=eb-code-1&state=${encodeURIComponent(connectJson.state)}`),
    env,
    mockFetch
  );
  assert.equal(replayRes.status, 400);

  // 6. Connections list
  const connsRes = await handleRequest(
    new Request("https://proxy.workers.dev/connections", { headers: authHeaders }),
    env,
    mockFetch
  );
  const connsJson = await connsRes.json();
  assert.equal(connsJson.connections.length, 1);
  const connId = connsJson.connections[0].id;
  const uid = connsJson.connections[0].accounts[0].uid;

  // 7. Sync with empty page 1 + continuation_key + PSU header retry + balance
  const syncRes = await handleRequest(
    new Request("https://proxy.workers.dev/sync", {
      method: "POST",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
        "CF-Connecting-IP": "203.0.113.10",
        "User-Agent": "MbongoTest",
      },
      body: JSON.stringify({ connectionId: connId, accountUid: uid, full: true }),
    }),
    env,
    mockFetch
  );
  assert.equal(syncRes.status, 200);
  const syncJson = await syncRes.json();
  assert.equal(syncJson.booked.length, 1);
  assert.equal(syncJson.pending.length, 1);
  assert.equal(syncJson.pagesFetched, 2);
  assert.equal(syncJson.balance.amount, 1840.25);

  // 8. Renewal updates existing connection and closes old session
  const renewRes = await handleRequest(
    new Request("https://proxy.workers.dev/connect", {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({
        aspspName: "Caisse d'Epargne Ile-de-France",
        country: "FR",
        replaceConnectionId: connId,
      }),
    }),
    env,
    mockFetch
  );
  const renewJson = await renewRes.json();
  await handleRequest(
    new Request(`https://proxy.workers.dev/callback?code=eb-code-2&state=${encodeURIComponent(renewJson.state)}`),
    env,
    mockFetch
  );
  assert.deepEqual(deletedSessions, ["sess-1"]);
  const connsAfterRenew = await (
    await handleRequest(
      new Request("https://proxy.workers.dev/connections", { headers: authHeaders }),
      env,
      mockFetch
    )
  ).json();
  assert.equal(connsAfterRenew.connections.length, 1);
  assert.equal(connsAfterRenew.connections[0].id, connId);
  const newUid = connsAfterRenew.connections[0].accounts[0].uid;

  // 9. EXPIRED_SESSION marks connection expired in KV and returns 410
  forceExpiredOnSync = true;
  const expiredRes = await handleRequest(
    new Request("https://proxy.workers.dev/sync", {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ connectionId: connId, accountUid: newUid }),
    }),
    env,
    mockFetch
  );
  assert.equal(expiredRes.status, 410);
  const expiredJson = await expiredRes.json();
  assert.equal(expiredJson.errorCode, "EXPIRED_SESSION");

  const connsExpired = await (
    await handleRequest(
      new Request("https://proxy.workers.dev/connections", { headers: authHeaders }),
      env,
      mockFetch
    )
  ).json();
  assert.equal(connsExpired.connections[0].expired, true);

  // 10. DELETE /connections/:id
  const delRes = await handleRequest(
    new Request(`https://proxy.workers.dev/connections/${connId}`, {
      method: "DELETE",
      headers: authHeaders,
    }),
    env,
    mockFetch
  );
  assert.equal(delRes.status, 200);
  const connsEmpty = await (
    await handleRequest(
      new Request("https://proxy.workers.dev/connections", { headers: authHeaders }),
      env,
      mockFetch
    )
  ).json();
  assert.equal(connsEmpty.connections.length, 0);

  // 11. /prefs-sync E2EE KV endpoints (auth, empty GET, validation, POST/GET/DELETE)
  const prefsUnauth = await handleRequest(
    new Request("https://proxy.workers.dev/prefs-sync"),
    env,
    mockFetch
  );
  assert.equal(prefsUnauth.status, 401);

  const prefsInitRes = await handleRequest(
    new Request("https://proxy.workers.dev/prefs-sync", { headers: authHeaders }),
    env,
    mockFetch
  );
  assert.equal(prefsInitRes.status, 200);
  assert.deepEqual(await prefsInitRes.json(), { ok: true, exists: false, envelope: null });

  const prefsBadRes = await handleRequest(
    new Request("https://proxy.workers.dev/prefs-sync", {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ envelope: { v: 1 } }),
    }),
    env,
    mockFetch
  );
  assert.equal(prefsBadRes.status, 400);

  const sampleEnvelope = {
    v: 1,
    alg: "PBKDF2-SHA256+AES-256-GCM",
    iterations: 120000,
    salt: "c2FsdA==",
    iv: "aXYxMjM0NTY3ODkw",
    ciphertext: "ZW5jcnlwdGVk",
  };
  const prefsSaveRes = await handleRequest(
    new Request("https://proxy.workers.dev/prefs-sync", {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ envelope: sampleEnvelope }),
    }),
    env,
    mockFetch
  );
  assert.equal(prefsSaveRes.status, 200);
  const prefsSaveJson = await prefsSaveRes.json();
  assert.equal(prefsSaveJson.ok, true);
  assert.ok(prefsSaveJson.updatedAt);

  const prefsGetRes = await handleRequest(
    new Request("https://proxy.workers.dev/prefs-sync", { headers: authHeaders }),
    env,
    mockFetch
  );
  const prefsGetJson = await prefsGetRes.json();
  assert.equal(prefsGetJson.exists, true);
  assert.equal(prefsGetJson.envelope.ciphertext, sampleEnvelope.ciphertext);
  assert.ok(prefsGetJson.envelope.updatedAt);

  const prefsDelRes = await handleRequest(
    new Request("https://proxy.workers.dev/prefs-sync", {
      method: "DELETE",
      headers: authHeaders,
    }),
    env,
    mockFetch
  );
  assert.equal(prefsDelRes.status, 200);
  const prefsAfterDel = await (
    await handleRequest(
      new Request("https://proxy.workers.dev/prefs-sync", { headers: authHeaders }),
      env,
      mockFetch
    )
  ).json();
  assert.equal(prefsAfterDel.exists, false);
});

test("enablebanking v45: comma amounts, DEBIT/PENDING variants, 0-tx longest fallbacks, PSU 403 retry, upstream 401->502", async () => {
  const { pkcs8Pem } = generateTestKeys();
  const kv = createMockKV();
  const env = {
    EB_APP_ID: "app-uuid-test",
    EB_PRIVATE_KEY: pkcs8Pem,
    API_TOKEN: "my-secret-token",
    MBONGO_APP_URL: "https://clmtb9.github.io/mbongo/",
    MBONGO_KV: kv,
  };

  // 1. Normalization of French comma decimals & PENDING/DEBIT/expected_booking_date
  const commaPending = normalizeTransaction({
    status: "PENDING",
    expected_booking_date: "2026-12-10",
    credit_debit_indicator: "DEBIT",
    transaction_amount: { amount: "12,50", currency: "EUR" },
    creditor: { name: "SNCF" },
    entry_reference: "pdng-comma-1",
  });
  assert.deepEqual(commaPending, {
    status: "PDNG",
    date: "2026-12-10",
    label: "SNCF",
    amount: -12.5,
    currency: "EUR",
    ref: "pdng-comma-1",
    bankCat: "",
  });

  // 2. strategy=longest returns 200 empty -> auto-fallback to strategy=default + 89d -> finds txs
  const seenUrlsCase1 = [];
  const fetchLongestEmpty = async (urlStr) => {
    const u = new URL(urlStr);
    seenUrlsCase1.push(u.search);
    if (u.searchParams.get("strategy") === "longest") {
      return new Response(JSON.stringify({ transactions: [], continuation_key: null }), { status: 200 });
    }
    if (u.searchParams.get("date_from")) {
      return new Response(
        JSON.stringify({
          transactions: [
            {
              status: "BOOK",
              booking_date: "2026-12-08",
              credit_debit_indicator: "DBIT",
              transaction_amount: { amount: "45.00", currency: "EUR" },
              creditor: { name: "Super U" },
              entry_reference: "ce-89d-1",
            },
          ],
          continuation_key: null,
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ transactions: [] }), { status: 200 });
  };

  const resCase1 = await fetchAccountTransactions(
    env,
    "acc-ce-1",
    { full: true },
    fetchLongestEmpty
  );
  assert.equal(seenUrlsCase1.length, 2);
  assert.ok(seenUrlsCase1[0].includes("strategy=longest"));
  assert.ok(seenUrlsCase1[1].includes("strategy=default") && seenUrlsCase1[1].includes("date_from="));
  assert.equal(resCase1.booked.length, 1);
  assert.equal(resCase1.rawCount, 1);
  assert.equal(resCase1.effectiveStrategy, "default");

  // 3. strategy=longest empty AND 89d rejected -> fallback to bare /transactions
  const seenUrlsCase2 = [];
  const fetchPlainFallback = async (urlStr) => {
    const u = new URL(urlStr);
    seenUrlsCase2.push(u.search);
    if (u.searchParams.get("strategy") === "longest") {
      return new Response(JSON.stringify({ transactions: [] }), { status: 200 });
    }
    if (u.searchParams.get("date_from")) {
      return new Response(JSON.stringify({ error: "WRONG_TRANSACTIONS_PERIOD", message: "Max period exceeded" }), {
        status: 400,
      });
    }
    return new Response(
      JSON.stringify({
        transactions: [
          {
            status: "BOOK",
            booking_date: "2026-12-07",
            credit_debit_indicator: "CRDT",
            transaction_amount: { amount: "1200,00", currency: "EUR" },
            debtor: { name: "Virement" },
            entry_reference: "ce-plain-1",
          },
        ],
      }),
      { status: 200 }
    );
  };

  const resCase2 = await fetchAccountTransactions(
    env,
    "acc-ce-2",
    { full: true },
    fetchPlainFallback
  );
  assert.equal(seenUrlsCase2.length, 3);
  assert.equal(seenUrlsCase2[2], "");
  assert.equal(resCase2.effectiveStrategy, null);
  assert.equal(resCase2.booked[0].amount, 1200);

  // 4. 403 with PSU headers retries without PSU headers on both transactions & balance
  const psuCalls = [];
  const fetchPsu403 = async (urlStr, opts = {}) => {
    const hasPsu = Boolean(opts.headers?.["Psu-Ip-Address"]);
    psuCalls.push({ path: new URL(urlStr).pathname, hasPsu });
    if (hasPsu) {
      return new Response(JSON.stringify({ error: "FORBIDDEN", message: "PSU rejected" }), { status: 403 });
    }
    if (urlStr.includes("/balances")) {
      return new Response(
        JSON.stringify({ balances: [{ balance_type: "CLAV", balance_amount: { amount: "950,40", currency: "EUR" } }] }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({
        transactions: [
          {
            status: "BOOK",
            booking_date: "2026-12-08",
            credit_debit_indicator: "DBIT",
            transaction_amount: { amount: "9.90", currency: "EUR" },
            creditor: { name: "Apple" },
          },
        ],
      }),
      { status: 200 }
    );
  };

  const txPsu = await fetchAccountTransactions(
    env,
    "acc-ce-3",
    { full: true, psuIp: "198.51.100.1", psuUserAgent: "Agent" },
    fetchPsu403
  );
  const balPsu = await fetchAccountBalance(
    env,
    "acc-ce-3",
    { psuIp: "198.51.100.1", psuUserAgent: "Agent" },
    fetchPsu403
  );
  assert.equal(txPsu.booked.length, 1);
  assert.equal(balPsu.amount, 950.4);
  assert.equal(balPsu.balanceType, "CLAV");
  assert.ok(psuCalls.some((c) => c.path.endsWith("/transactions") && c.hasPsu));
  assert.ok(psuCalls.some((c) => c.path.endsWith("/transactions") && !c.hasPsu));
  assert.ok(psuCalls.some((c) => c.path.endsWith("/balances") && !c.hasPsu));

  // 5. Upstream Enable Banking 401 returns 502 from worker (never confused with invalid API_TOKEN 401)
  await kv.put(
    "conn:c-401",
    JSON.stringify({
      id: "c-401",
      aspspName: "Caisse d'Epargne",
      accounts: [{ uid: "u-401", stableId: "s-401", name: "Compte Chèque" }],
    })
  );
  const upstream401Res = await handleRequest(
    new Request("https://proxy.workers.dev/sync", {
      method: "POST",
      headers: { Authorization: "Bearer my-secret-token", "Content-Type": "application/json" },
      body: JSON.stringify({ connectionId: "c-401", accountUid: "u-401" }),
    }),
    env,
    async () =>
      new Response(JSON.stringify({ error: "UNAUTHORIZED", message: "Upstream bank auth failed" }), { status: 401 })
  );
  assert.equal(upstream401Res.status, 502);
  const upstream401Json = await upstream401Res.json();
  assert.equal(upstream401Json.errorCode, "UNAUTHORIZED");
});
