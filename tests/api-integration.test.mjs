import test from "node:test";
import assert from "node:assert/strict";

import {
  buildApiSourceRecord,
  computeSyncDateFrom,
  mergeBookedRows,
  normalizeWorkerUrl,
  reconcilePendingRows,
  syncAccountAllPages,
} from "../js/api.js";
import { buildDataset, computeSummary } from "../js/engine.js";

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
