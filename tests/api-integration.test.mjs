import test from "node:test";
import assert from "node:assert/strict";

import {
  applyMixedCsvApiCutoff,
  buildApiSourceRecord,
  buildDefaultApiAccountName,
  computeSyncDateFrom,
  decryptPrefsEnvelope,
  disambiguateApiSources,
  encryptPrefsEnvelope,
  extractAccountSuffix,
  extractSyncablePrefs,
  mergeBookedRows,
  mergeSyncedPrefs,
  normalizeWorkerUrl,
  pullEncryptedPrefs,
  pushEncryptedPrefs,
  reconcilePendingRows,
  shouldAutoSync,
  syncAccountAllPages,
} from "../js/api.js";
import {
  addCategory,
  buildDataset,
  computeSummary,
  computeUpcomingCalendar,
  deleteCategory,
  deleteMerchantAlias,
  matchesTransactionSearch,
  renameCategory,
  resolveCategoryIconId,
  resolveMerchantAlias,
  searchTransactionsWithFallback,
  setCategoryIcon,
  setMerchantAlias,
} from "../js/engine.js";
import {
  ARROW_IN_SVG,
  ARROW_OUT_SVG,
  CATEGORY_ICON_BANK,
  getCategoryIconSvg,
  getCategoryIconTone,
  inferCategoryIconId,
} from "../js/icons.js";

test("normalizeWorkerUrl enforces HTTPS (except localhost)", () => {
  assert.equal(
    normalizeWorkerUrl("https://my-proxy.workers.dev/"),
    "https://my-proxy.workers.dev"
  );
  assert.equal(normalizeWorkerUrl("http://localhost:8787/"), "http://localhost:8787");
  assert.throws(() => normalizeWorkerUrl("http://example.com"), /HTTPS/);
  assert.throws(() => normalizeWorkerUrl(""), /manquante/);
});

test("mergeBookedRows is idempotent and preserves historical transactions", () => {
  const oldRows = [
    { date: "2026-06-01", label: "Ancien loyer", amount: -850, ref: "old-1" },
    { date: "2026-12-01", label: "Café", amount: -2.5, ref: "" },
    { date: "2026-12-01", label: "Café", amount: -2.5, ref: "" },
    { date: "2026-12-02", label: "Carrefour", amount: -45.2, ref: "ref-carrefour" },
  ];

  // Re-sync returns overlapping window including both coffees, Carrefour, plus a new item
  const incoming = [
    { date: "2026-12-01", label: "Café", amount: -2.5, ref: "" },
    { date: "2026-12-01", label: "Café", amount: -2.5, ref: "" },
    { date: "2026-12-02", label: "Carrefour Market", amount: -45.2, ref: "ref-carrefour" },
    { date: "2026-12-08", label: "SNCF", amount: -34.0, ref: "ref-sncf" },
  ];

  const merged = mergeBookedRows(oldRows, incoming);
  assert.equal(merged.length, 5);
  assert.ok(merged.some((r) => r.ref === "old-1"), "Old transaction outside window kept");
  assert.equal(
    merged.find((r) => r.ref === "ref-carrefour").label,
    "Carrefour Market"
  );
  assert.equal(
    merged.filter((r) => r.date === "2026-12-01" && r.label === "Café").length,
    2,
    "Two identical coffees on same day preserved without duplicating to 4"
  );
});

test("reconcilePendingRows excludes pending entries that settled into booked", () => {
  const booked = [
    { date: "2026-12-08", label: "Uber", amount: -18.5, ref: "tx-100" },
  ];
  const incomingPending = [
    { date: "2026-12-08", label: "Uber", amount: -18.5, ref: "tx-100" },
    { date: "2026-12-09", label: "Boulangerie", amount: -4.2, ref: "tx-101" },
  ];
  const pending = reconcilePendingRows(booked, incomingPending);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].ref, "tx-101");
});

test("computeSyncDateFrom uses full sync initially then 7-day lookback", () => {
  assert.deepEqual(computeSyncDateFrom(null), { full: true, dateFrom: null });
  assert.deepEqual(computeSyncDateFrom({ rows: [] }), { full: true, dateFrom: null });
  assert.deepEqual(
    computeSyncDateFrom({ rows: [{ date: "2026-12-10" }, { date: "2026-11-01" }] }),
    { full: false, dateFrom: "2026-12-03" }
  );
});

test("syncAccountAllPages loops continuation_key and builds cumulative API source", async () => {
  let callCount = 0;
  const mockFetch = async (_url, opts) => {
    callCount++;
    const body = JSON.parse(opts.body);
    if (callCount === 1) {
      assert.equal(body.includeBalance, true);
      return new Response(
        JSON.stringify({
          ok: true,
          connectionId: "conn-1",
          bankName: "N26",
          account: { uid: "u1", stableId: "st-n26", name: "N26 Standard", ibanMasked: "DE89 •••• 1234", currency: "EUR" },
          booked: [{ date: "2026-12-07", label: "Netflix", amount: -13.49, ref: "n26-1" }],
          pending: [],
          balance: { amount: 520.1, currency: "EUR" },
          continuationKey: "next-batch",
          syncedAt: "2026-12-09T12:00:00Z",
        }),
        { status: 200 }
      );
    }
    assert.equal(body.continuationKey, "next-batch");
    assert.equal(body.includeBalance, false);
    return new Response(
      JSON.stringify({
        ok: true,
        connectionId: "conn-1",
        bankName: "N26",
        account: { uid: "u1", stableId: "st-n26", name: "N26 Standard", ibanMasked: "DE89 •••• 1234", currency: "EUR" },
        booked: [{ date: "2026-12-06", label: "Spotify", amount: -10.99, ref: "n26-2" }],
        pending: [{ date: "2026-12-09", label: "Station Service", amount: -95.0, ref: "n26-p1" }],
        continuationKey: null,
        syncedAt: "2026-12-09T12:00:01Z",
      }),
      { status: 200 }
    );
  };

  const syncRes = await syncAccountAllPages(
    { workerUrl: "https://proxy.workers.dev", token: "tok" },
    { connectionId: "conn-1", accountUid: "u1", full: true },
    mockFetch
  );

  const src = buildApiSourceRecord(null, syncRes, "N26 Perso");
  assert.equal(src.id, "api:st-n26");
  assert.equal(src.kind, "api");
  assert.equal(src.account, "N26 Perso");
  assert.equal(src.rows.length, 2);
  assert.equal(src.pendingRows.length, 1);
  assert.equal(src.balance.amount, 520.1);

  // Verify CSV / API isolation & total exclusion of pendingRows from engine calculations
  const csvSource = {
    id: "csv-1",
    kind: "csv",
    name: "releve.csv",
    account: "Caisse d'Epargne CSV",
    rows: [{ date: "2026-12-05", label: "Salaire", amount: 3000, ref: "" }],
  };

  const allSources = [csvSource, src];
  const apiSources = allSources.filter((s) => s.kind === "api");
  const csvSources = allSources.filter((s) => s.kind !== "api");

  const apiDataset = buildDataset(apiSources, {});
  assert.equal(apiDataset.txs.length, 2, "Pending row must NEVER enter dataset.txs");
  assert.ok(!apiDataset.txs.some((t) => t.label === "Station Service"));

  const apiSummary = computeSummary(apiDataset.txs, "2026-12", {});
  assert.equal(Math.round(apiSummary.totalExp * 100) / 100, 24.48);

  const csvDataset = buildDataset(csvSources, {});
  assert.equal(csvDataset.txs.length, 1);
  assert.equal(csvDataset.txs[0].label, "Salaire");
});

test("extractAccountSuffix and buildDefaultApiAccountName format bank/account labels", () => {
  assert.equal(extractAccountSuffix("FR76 •••• 98a1", "stable-xyz"), "98A1");
  assert.equal(extractAccountSuffix("", "hash-ab12"), "AB12");
  assert.equal(extractAccountSuffix("FR", "x"), "");

  assert.equal(
    buildDefaultApiAccountName({ bankName: "N26", accountName: "N26 Standard" }),
    "N26 Standard"
  );
  assert.equal(
    buildDefaultApiAccountName({ bankName: "Caisse d'Epargne", accountName: "Compte de dépôt" }),
    "Caisse d'Epargne · Compte de dépôt"
  );
  assert.equal(
    buildDefaultApiAccountName(
      { bankName: "N26", accountName: "N26 Standard", ibanMasked: "DE89 •••• 1234", stableId: "s1" },
      { disambiguate: true }
    ),
    "N26 Standard · •••• 1234"
  );
});

test("disambiguateApiSources splits colliding N26 accounts, falls back with #2, and preserves custom names", () => {
  const sources = [
    { id: "api:s1", kind: "api", stableId: "s1", bankName: "N26", name: "N26 Standard", account: "N26 Standard", ibanMasked: "DE89 •••• 1111" },
    { id: "api:s2", kind: "api", stableId: "s2", bankName: "N26", name: "N26 Standard", account: "N26 Standard", ibanMasked: "DE89 •••• 2222" },
    { id: "api:s3", kind: "api", stableId: "s3", bankName: "N26", name: "N26 Standard", account: "N26 Standard", ibanMasked: "DE89 •••• 2222" },
    { id: "api:s4", kind: "api", stableId: "s4", bankName: "N26", name: "N26 Standard", account: "N26 Standard", ibanMasked: "DE89 •••• 4444" },
    { id: "manual-entries-api", kind: "api", isManual: true, name: "Saisie manuelle", account: "Espèces" },
  ];

  // Explicit custom name on s4 stays untouched even if it matches raw name
  const customNames = { s4: "N26 Standard" };
  const changed = disambiguateApiSources(sources, customNames);
  assert.equal(changed.length, 3);
  assert.deepEqual(
    changed.map((c) => [c.stableId, c.account]),
    [
      ["s1", "N26 Standard · •••• 1111"],
      ["s2", "N26 Standard · •••• 2222"],
      ["s3", "N26 Standard · •••• 2222 #2"],
    ]
  );

  // Idempotent on second pass
  const byId = new Map(changed.map((c) => [c.id, c]));
  const afterSources = sources.map((s) => byId.get(s.id) || s);
  assert.equal(disambiguateApiSources(afterSources, customNames).length, 0);
});

test("buildApiSourceRecord respects disambiguate option vs explicit customAccountName", () => {
  const syncRes = {
    connectionId: "c1",
    bankName: "N26",
    account: { uid: "u2", stableId: "st-2", name: "N26 Standard", ibanMasked: "DE89 •••• 5678", currency: "EUR" },
    booked: [],
    pending: [],
    syncedAt: "2026-12-09T14:00:00Z",
  };
  const existing = { id: "api:st-2", kind: "api", stableId: "st-2", account: "N26 Standard", rows: [], pendingRows: [] };

  const disambiguated = buildApiSourceRecord(existing, syncRes, "", { disambiguate: true });
  assert.equal(disambiguated.account, "N26 Standard · •••• 5678");
  assert.equal(disambiguated.name, "N26 Standard");

  const custom = buildApiSourceRecord(existing, syncRes, "N26 Épargne", { disambiguate: true });
  assert.equal(custom.account, "N26 Épargne");
});

test("applyMixedCsvApiCutoff keeps distinct accounts intact and detects internal transfer across CSV and API", () => {
  const ceCsv = {
    id: "csv-ce",
    kind: "csv",
    name: "caisse_epargne.csv",
    account: "Caisse d'Epargne",
    rows: [
      { date: "2026-12-01", label: "Virement vers N26", amount: -250, ref: "" },
      { date: "2026-12-03", label: "Courses Intermarche", amount: -62.4, ref: "" },
    ],
  };
  const n26Api = {
    id: "api:n26-1",
    kind: "api",
    stableId: "n26-1",
    name: "N26 Standard",
    account: "N26 Principal",
    rows: [
      { date: "2026-12-02", label: "Virement recu", amount: 250, ref: "api-1" },
      { date: "2026-12-04", label: "Amazon", amount: -19.99, ref: "api-2" },
    ],
    pendingRows: [],
  };

  const res = applyMixedCsvApiCutoff([ceCsv, n26Api]);
  assert.equal(res.accountsWithRelay.length, 0);
  assert.equal(res.reportBySourceId.size, 0);
  assert.equal(res.sources[0].rows.length, 2);

  const ds = buildDataset(res.sources, {});
  assert.equal(ds.txs.length, 4);
  const transfers = ds.txs.filter((t) => t.internalTransfer);
  assert.equal(transfers.length, 2, "Should detect internal transfer between CSV and API accounts");
});

test("applyMixedCsvApiCutoff relays CSV->API on folded matching account with ±2d boundary and without mutation", () => {
  const originalCsvRows = [
    { date: "2026-08-15", label: "Ancien achat", amount: -40, ref: "" },
    // Boundary window [2026-09-08, 2026-09-10): two identical -5.50 expenses, only one settles on 2026-09-10 in API
    { date: "2026-09-09", label: "CB BOULANGERIE", amount: -5.5, ref: "" },
    { date: "2026-09-09", label: "CB CAFE", amount: -5.5, ref: "" },
    // Non-matching amount in boundary window stays kept
    { date: "2026-09-08", label: "PHARMACIE", amount: -14.2, ref: "" },
    // >= cutoffDate (2026-09-10): dropped even with totally different label/ref
    { date: "2026-09-10", label: "CARTE 09/09 UBER", amount: -22.0, ref: "" },
    { date: "2026-09-12", label: "PRLV FREE", amount: -19.99, ref: "" },
  ];
  const csvN26 = {
    id: "csv-n26",
    kind: "csv",
    name: "n26_epargne.csv",
    account: "N26 Epargne", // no accent
    rows: originalCsvRows,
  };
  const manualN26 = {
    id: "manual-entries",
    kind: "csv",
    isManual: true,
    name: "Saisie manuelle",
    account: "N26 Épargne",
    rows: [{ date: "2026-09-15", label: "Cash remis", amount: 50, ref: "man-1" }],
  };
  const apiN26 = {
    id: "api:n26-ep",
    kind: "api",
    stableId: "n26-ep",
    name: "N26 Spaces",
    account: "  n26   Épargne ", // different case, accent & whitespace
    rows: [
      { date: "2026-09-10", label: "Boulangerie Du Coin", amount: -5.5, ref: "eb-1" },
      { date: "2026-09-10", label: "Uber Trip", amount: -22.0, ref: "eb-2" },
      { date: "2026-09-12", label: "Free Mobile", amount: -19.99, ref: "eb-3" },
    ],
    pendingRows: [],
  };
  const emptyApiSameAcc = {
    id: "api:n26-empty",
    kind: "api",
    stableId: "n26-empty",
    name: "N26 Empty",
    account: "Compte Autre",
    rows: [],
    pendingRows: [],
  };
  const csvOtherAcc = {
    id: "csv-autre",
    kind: "csv",
    name: "autre.csv",
    account: "Compte Autre",
    rows: [{ date: "2026-10-01", label: "Loyer", amount: -700, ref: "" }],
  };

  const res = applyMixedCsvApiCutoff([csvN26, manualN26, apiN26, emptyApiSameAcc, csvOtherAcc]);

  // Original CSV rows array must remain unmutated
  assert.equal(csvN26.rows.length, 6);

  const filteredCsvN26 = res.sources.find((s) => s.id === "csv-n26");
  assert.deepEqual(
    filteredCsvN26.rows.map((r) => [r.date, r.label]),
    [
      ["2026-08-15", "Ancien achat"],
      ["2026-09-09", "CB CAFE"],
      ["2026-09-08", "PHARMACIE"],
    ]
  );

  // Manual source untouched even on same account and after cutoff
  const keptManual = res.sources.find((s) => s.id === "manual-entries");
  assert.equal(keptManual.rows.length, 1);

  // Empty API source (0 rows) must NOT drop CSV rows for Compte Autre
  const keptOther = res.sources.find((s) => s.id === "csv-autre");
  assert.equal(keptOther.rows.length, 1);

  const report = res.reportBySourceId.get("csv-n26");
  assert.deepEqual(report, {
    account: "  n26   Épargne ",
    cutoffDate: "2026-09-10",
    droppedAfterCutoff: 2,
    droppedBoundary: 1,
    totalDropped: 3,
    remainingRows: 3,
  });
  assert.equal(res.accountsWithRelay.length, 1);
  assert.equal(res.accountsWithRelay[0].totalDropped, 3);
});

test("merchant aliases rename bank labels, match longest/exact pattern, preserve tx.id & rawLabel, and feed rules", () => {
  const prefs = {};
  const bad = setMerchantAlias(prefs, "", "Amazon");
  assert.equal(bad.ok, false);

  assert.equal(setMerchantAlias(prefs, "amzn", "Amz").ok, true);
  assert.equal(setMerchantAlias(prefs, "amzn mktp", "Amazon Prime").ok, true);
  assert.equal(setMerchantAlias(prefs, "carrefour city", "Carrefour").ok, true);

  const exactRes = resolveMerchantAlias("CARREFOUR CITY", "carrefour city", prefs);
  assert.deepEqual(exactRes, { pattern: "carrefour city", name: "Carrefour" });

  const longestSub = resolveMerchantAlias("CB*AMZN MKTP FR*7X9K2", "cb amzn mktp fr", prefs);
  assert.deepEqual(longestSub, { pattern: "amzn mktp", name: "Amazon Prime" });

  const baseSources = [
    {
      id: "src-1",
      kind: "api",
      name: "N26",
      account: "N26",
      rows: [
        { date: "2026-12-05", label: "CB*AMZN MKTP FR*7X9K2", amount: -6.99, ref: "" },
      ],
      pendingRows: [],
    },
  ];
  const dsWithoutAlias = buildDataset(baseSources, {});
  const dsWithAlias = buildDataset(baseSources, prefs);

  assert.equal(dsWithAlias.txs[0].id, dsWithoutAlias.txs[0].id, "tx.id must stay identical");
  assert.equal(dsWithAlias.txs[0].label, "Amazon Prime");
  assert.equal(dsWithAlias.txs[0].rawLabel, "CB*AMZN MKTP FR*7X9K2");
  assert.equal(dsWithAlias.txs[0].aliasPattern, "amzn mktp");
  assert.equal(dsWithAlias.txs[0].category, "Abonnements/High-Tech");

  assert.equal(deleteMerchantAlias(prefs, "amzn mktp"), true);
  assert.equal(deleteMerchantAlias(prefs, "amzn"), true);
  const afterDelete = buildDataset(baseSources, prefs);
  assert.equal(afterDelete.txs[0].label, "CB*AMZN MKTP FR*7X9K2");
  assert.equal(afterDelete.txs[0].aliasPattern, "");
});

test("shouldAutoSync enforces 6h default threshold safely", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  assert.equal(shouldAutoSync(null, now, 6), true);
  assert.equal(shouldAutoSync("not-a-date", now, 6), true);
  assert.equal(shouldAutoSync("2026-12-09T10:00:00Z", now, 6), false); // 2h ago
  assert.equal(shouldAutoSync("2026-12-09T06:00:00Z", now, 6), true); // exactly 6h ago
  assert.equal(shouldAutoSync("2026-12-08T18:00:00Z", now, 6), true); // 18h ago
});

test("E2EE prefs sync encrypts/decrypts via AES-GCM, protects local secrets, and handles 404", async () => {
  const sourcePrefs = {
    pinHash: "secret-pin-hash-pc",
    pinSalt: "secret-pin-salt-pc",
    private: true,
    dataMode: "mixed",
    ignoredCsvSources: ["csv-pc-only"],
    aliases: { "amzn mktp": "Amazon" },
    rules: { Alimentation: ["picard"] },
    budgets: { Alimentation: 450 },
    categoryIcons: { Sport: "dumbbell" },
    subAccounts: { netflix: "N26 Espaces" },
    apiConfig: {
      workerUrl: "https://pc-worker.workers.dev",
      token: "shared-api-token-123",
      lastSyncAt: "2026-12-09T11:00:00Z",
      accountNames: { "st-n26-1": "N26 Espaces Vacances" },
      ignoredAccounts: ["st-n26-3"],
      autoSyncOnOpen: false,
    },
  };

  const syncable = extractSyncablePrefs(sourcePrefs);
  assert.equal("pinHash" in syncable, false);
  assert.equal("pinSalt" in syncable, false);
  assert.equal("private" in syncable, false);
  assert.equal("dataMode" in syncable, false);
  assert.equal("ignoredCsvSources" in syncable, false);
  assert.equal("workerUrl" in (syncable.apiSettings || {}), false);
  assert.equal("token" in (syncable.apiSettings || {}), false);

  const envelope = await encryptPrefsEnvelope(syncable, "shared-api-token-123", 5000);
  assert.equal(envelope.v, 1);
  assert.ok(!envelope.ciphertext.includes("Amazon"));
  assert.ok(!envelope.ciphertext.includes("picard"));

  await assert.rejects(
    () => decryptPrefsEnvelope(envelope, "wrong-token"),
    (err) => err.code === "DECRYPT_FAILED"
  );

  const decrypted = await decryptPrefsEnvelope(envelope, "shared-api-token-123");
  assert.deepEqual(decrypted, syncable);

  const phoneLocalPrefs = {
    pinHash: "mobile-pin-hash",
    pinSalt: "mobile-pin-salt",
    private: false,
    dataMode: "api",
    ignoredCsvSources: ["csv-mobile-only"],
    apiConfig: {
      workerUrl: "https://mobile-worker.workers.dev",
      token: "shared-api-token-123",
      lastSyncAt: "2026-12-09T09:00:00Z",
      accountNames: {},
      ignoredAccounts: [],
      autoSyncOnOpen: true,
    },
  };

  const merged = mergeSyncedPrefs(phoneLocalPrefs, decrypted);
  assert.equal(merged.pinHash, "mobile-pin-hash");
  assert.equal(merged.pinSalt, "mobile-pin-salt");
  assert.equal(merged.private, false);
  assert.equal(merged.dataMode, "api");
  assert.deepEqual(merged.ignoredCsvSources, ["csv-mobile-only"]);
  assert.equal(merged.apiConfig.workerUrl, "https://mobile-worker.workers.dev");
  assert.equal(merged.apiConfig.lastSyncAt, "2026-12-09T09:00:00Z");

  assert.deepEqual(merged.aliases, { "amzn mktp": "Amazon" });
  assert.deepEqual(merged.budgets, { Alimentation: 450 });
  assert.deepEqual(merged.categoryIcons, { Sport: "dumbbell" });
  assert.deepEqual(merged.subAccounts, { netflix: "N26 Espaces" });
  assert.deepEqual(merged.apiConfig.accountNames, { "st-n26-1": "N26 Espaces Vacances" });
  assert.deepEqual(merged.apiConfig.ignoredAccounts, ["st-n26-3"]);
  assert.equal(merged.apiConfig.autoSyncOnOpen, false);

  const mock404 = async () =>
    new Response(JSON.stringify({ ok: false, errorCode: "NOT_FOUND" }), { status: 404 });
  await assert.rejects(
    () =>
      pullEncryptedPrefs(
        { workerUrl: "https://proxy.workers.dev", token: "shared-api-token-123" },
        mock404
      ),
    (err) => err.code === "WORKER_UPDATE_REQUIRED"
  );
  await assert.rejects(
    () =>
      pushEncryptedPrefs(
        { workerUrl: "https://proxy.workers.dev", token: "shared-api-token-123" },
        sourcePrefs,
        mock404
      ),
    (err) => err.code === "WORKER_UPDATE_REQUIRED"
  );
});

test("computeUpcomingCalendar tracks source accounts and prefs.subAccounts overrides", () => {
  const sources = [
    {
      id: "src-n26",
      kind: "api",
      account: "N26 Principal",
      rows: [
        { date: "2026-10-15", label: "Netflix", amount: -13.49 },
        { date: "2026-11-15", label: "Netflix", amount: -13.49 },
      ],
    },
    {
      id: "src-ce",
      kind: "api",
      account: "Caisse d'Épargne",
      rows: [
        { date: "2026-10-05", label: "PRLV FREE MOBILE", amount: -19.99 },
        { date: "2026-11-05", label: "PRLV FREE MOBILE", amount: -19.99 },
        { date: "2026-12-05", label: "PRLV FREE MOBILE", amount: -19.99 },
      ],
    },
  ];

  // Without override: Netflix belongs to N26 Principal, Free Mobile (paid) belongs to Caisse d'Épargne
  const baseDs = buildDataset(sources, {});
  const calBase = computeUpcomingCalendar(baseDs.txs, baseDs.subscriptions, "2026-12-09", "2026-12");
  const paidFree = calBase.paidItems.find((i) => i.norm.includes("free"));
  const upcomingNetflix = calBase.upcomingItems.find((i) => i.norm === "netflix");
  assert.equal(paidFree.account, "Caisse d'Épargne");
  assert.equal(upcomingNetflix.account, "N26 Principal");

  // With user override: move Netflix to Caisse d'Épargne
  const customDs = buildDataset(sources, { subAccounts: { [upcomingNetflix.norm]: "Caisse d'Épargne" } });
  const netflixSub = customDs.subscriptions.find((s) => s.norm === upcomingNetflix.norm);
  assert.equal(netflixSub.account, "Caisse d'Épargne");
  assert.equal(netflixSub.detectedAccount, "N26 Principal");
  assert.equal(netflixSub.accountOverridden, true);

  const calOverridden = computeUpcomingCalendar(
    customDs.txs,
    customDs.subscriptions,
    "2026-12-09",
    "2026-12"
  );
  const movedNetflix = calOverridden.upcomingItems.find((i) => i.norm === upcomingNetflix.norm);
  assert.equal(movedNetflix.account, "Caisse d'Épargne");
  assert.equal(movedNetflix.detectedAccount, "N26 Principal");
});

test("category icon bank and resolution rules keep arrows for uncategorized/transfers and symbols for categories", () => {
  // 1. Bank validity: >= 30 unique icons, all valid SVG except "arrow"
  assert.ok(CATEGORY_ICON_BANK.length >= 30);
  const ids = new Set(CATEGORY_ICON_BANK.map((i) => i.id));
  assert.equal(ids.size, CATEGORY_ICON_BANK.length, "Icon IDs must be unique");
  assert.equal(CATEGORY_ICON_BANK[0].id, "arrow");
  for (const item of CATEGORY_ICON_BANK) {
    assert.ok(item.label);
    if (item.id === "arrow") {
      assert.equal(getCategoryIconTone(item.id), "");
    } else {
      assert.ok(item.svg && item.svg.startsWith("<svg"), `Icon ${item.id} must have valid SVG`);
      assert.ok(getCategoryIconTone(item.id).length > 0, `Icon ${item.id} must have a soft color tone`);
    }
  }
  assert.equal(getCategoryIconTone("unknown-id"), "");
  assert.equal(getCategoryIconSvg("arrow", "exp"), ARROW_OUT_SVG);
  assert.equal(getCategoryIconSvg("arrow", "inc"), ARROW_IN_SVG);
  assert.notEqual(getCategoryIconSvg("cart", "exp"), ARROW_OUT_SVG);

  // 2. Arrows preserved for internal transfers, empty, fallback, and savings transfers
  const prefs = {};
  assert.equal(resolveCategoryIconId("Alimentation", "exp", prefs, { isInternalTransfer: true }), "arrow");
  assert.equal(resolveCategoryIconId("", "exp", prefs), "arrow");
  assert.equal(resolveCategoryIconId("Autre", "exp", prefs), "arrow");
  assert.equal(resolveCategoryIconId("Autres revenus", "inc", prefs), "arrow");
  assert.equal(resolveCategoryIconId("Épargne/Virements internes", "exp", prefs), "arrow");
  assert.equal(resolveCategoryIconId("Virements reçus/Épargne", "inc", prefs), "arrow");

  // 3. Coherent symbols for all other default categories
  assert.equal(resolveCategoryIconId("Alimentation", "exp", prefs), "cart");
  assert.equal(resolveCategoryIconId("Logement/Énergie", "exp", prefs), "home");
  assert.equal(resolveCategoryIconId("Restaurants/Sorties", "exp", prefs), "utensils");
  assert.equal(resolveCategoryIconId("Transports", "exp", prefs), "car");
  assert.equal(resolveCategoryIconId("Abonnements/High-Tech", "exp", prefs), "laptop");
  assert.equal(resolveCategoryIconId("Santé", "exp", prefs), "med");
  assert.equal(resolveCategoryIconId("Administratif/Impôts", "exp", prefs), "file-text");
  assert.equal(resolveCategoryIconId("Frais bancaires", "exp", prefs), "bank");
  assert.equal(resolveCategoryIconId("Salaires/Activité", "inc", prefs), "briefcase");
  assert.equal(resolveCategoryIconId("Aides/Allocations", "inc", prefs), "shield");
  assert.equal(resolveCategoryIconId("Remboursements", "inc", prefs), "rotate-ccw");

  // 4. Keyword inference for new categories & arrow fallback for unknown ones
  assert.equal(inferCategoryIconId("Courses"), "cart");
  assert.equal(inferCategoryIconId("Vélo"), "bike");
  assert.equal(inferCategoryIconId("Vacances"), "plane");
  assert.equal(inferCategoryIconId("Sport"), "dumbbell");
  assert.equal(inferCategoryIconId("Animaux"), "paw");
  assert.equal(inferCategoryIconId("TrucXYZ"), "arrow");
  assert.equal(resolveCategoryIconId("Vacances", "exp", prefs), "plane");
  assert.equal(resolveCategoryIconId("TrucXYZ", "exp", prefs), "arrow");

  // 5. Explicit choice on creation, manual override, rename persistence, and delete cleanup
  const added = addCategory(prefs, "exp", "Cadeaux famille", "gift");
  assert.equal(added.ok, true);
  assert.equal(resolveCategoryIconId("Cadeaux famille", "exp", prefs), "gift");

  const renamedCustom = renameCategory(prefs, "exp", "Cadeaux famille", "Présents");
  assert.equal(renamedCustom.ok, true);
  assert.equal(resolveCategoryIconId("Présents", "exp", prefs), "gift");
  assert.equal("Cadeaux famille" in (prefs.categoryIcons || {}), false);

  const renamedDefault = renameCategory(prefs, "exp", "Alimentation", "Supermarchés");
  assert.equal(renamedDefault.ok, true);
  assert.equal(resolveCategoryIconId("Supermarchés", "exp", prefs), "cart");

  assert.equal(setCategoryIcon(prefs, "Présents", "heart"), true);
  assert.equal(resolveCategoryIconId("Présents", "exp", prefs), "heart");

  const deleted = deleteCategory(prefs, "exp", "Présents", "Autre", []);
  assert.equal(deleted.ok, true);
  assert.equal("Présents" in (prefs.categoryIcons || {}), false);
});

test("transaction search matches substrings, multi-word, accents, FR amounts/dates, and broadens across months/filters", () => {
  const txs = [
    {
      id: "t1",
      date: "2026-11-15",
      month: "2026-11",
      label: "PRLV AVANSSUR",
      rawLabel: "PRLV SEPA AVANSSUR 001234",
      norm: "prlv avanssur",
      amount: -45.9,
      flow: "exp",
      category: "Administratif/Impôts",
      account: "Caisse d'Épargne",
      tags: ["Assurance"],
    },
    {
      id: "t2",
      date: "2026-12-03",
      month: "2026-12",
      label: "Carrefour Market",
      rawLabel: "CB CARREFOUR MARKET",
      norm: "carrefour market",
      amount: -62.4,
      flow: "exp",
      category: "Alimentation",
      account: "N26",
      tags: [],
    },
    {
      id: "t3",
      date: "2026-12-05",
      month: "2026-12",
      label: "Pharmacie Centrale",
      rawLabel: "CB PHARMACIE",
      norm: "pharmacie centrale",
      amount: -18,
      flow: "exp",
      category: "Santé",
      account: "N26",
      tags: ["Remboursable"],
    },
  ];

  // Substring, multi-token, accents, FR decimal comma, FR date, account, tags
  assert.equal(matchesTransactionSearch(txs[0], "ava"), true);
  assert.equal(matchesTransactionSearch(txs[0], "AVA"), true);
  assert.equal(matchesTransactionSearch(txs[0], "prlv ava"), true);
  assert.equal(matchesTransactionSearch(txs[0], "45,90"), true);
  assert.equal(matchesTransactionSearch(txs[0], "15/11/2026"), true);
  assert.equal(matchesTransactionSearch(txs[0], "impots"), true);
  assert.equal(matchesTransactionSearch(txs[0], "caisse epargne"), true);
  assert.equal(matchesTransactionSearch(txs[0], "#assur"), true);
  assert.equal(matchesTransactionSearch(txs[2], "sante 18"), true);
  assert.equal(matchesTransactionSearch(txs[1], "ava"), false);

  // Searching "ava" while selectedMonth is 2026-12 (where PRLV AVANSSUR isn't present) broadens to all months
  const broadenedMonth = searchTransactionsWithFallback(txs, {
    selectedAccount: "ALL",
    selectedMonth: "2026-12",
    flowFilter: "ALL",
    categoryFilter: "ALL",
    searchQuery: "ava",
  });
  assert.equal(broadenedMonth.pool.length, 0);
  assert.equal(broadenedMonth.broadenedKind, "all_months");
  assert.deepEqual(
    broadenedMonth.displayPool.map((t) => t.id),
    ["t1"]
  );

  // Searching "ava" while scoped to N26 + 2026-12 broadens to all history
  const broadenedHistory = searchTransactionsWithFallback(txs, {
    selectedAccount: "N26",
    selectedMonth: "2026-12",
    flowFilter: "ALL",
    categoryFilter: "ALL",
    searchQuery: "ava",
  });
  assert.equal(broadenedHistory.pool.length, 0);
  assert.equal(broadenedHistory.broadenedKind, "all_history");
  assert.deepEqual(
    broadenedHistory.displayPool.map((t) => t.id),
    ["t1"]
  );

  // Empty query respects selectedMonth strictly without broadening
  const noQuery = searchTransactionsWithFallback(txs, {
    selectedAccount: "ALL",
    selectedMonth: "2026-12",
    searchQuery: "",
  });
  assert.equal(noQuery.broadenedKind, null);
  assert.deepEqual(
    noQuery.displayPool.map((t) => t.id),
    ["t3", "t2"]
  );
});

