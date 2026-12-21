import test from "node:test";
import assert from "node:assert/strict";
import { retryScanStore, saveScanRows, scanStoreError } from "../lib/visual-scan-store.ts";

const noWait = async () => {};

test("a lost Supabase response retries the same suggestion IDs without duplicates", async () => {
  const stored = new Set();
  let calls = 0;
  const result = await saveScanRows([{ title: "A" }, { title: "B" }], async rows => {
    rows.forEach(row => stored.add(row.id));
    if (++calls === 1) return { status: 0, error: { message: "TypeError: fetch failed" } };
    return { status: 201, error: null };
  }, noWait);
  assert.equal(calls, 2);
  assert.equal(stored.size, 2);
  assert.equal(result.error, null);
});

test("retries are bounded and do not retry permission errors", async () => {
  for (const status of [403, 429, 503]) {
    const waits = [];
    const result = await retryScanStore(async () => ({ status, error: { message: "error" } }), async ms => { waits.push(ms); });
    assert.deepEqual(waits, status === 403 ? [] : [600, 1200, 2400]);
    assert.equal(scanStoreError("保存", result).message.includes("已重试"), status !== 403);
  }
});
