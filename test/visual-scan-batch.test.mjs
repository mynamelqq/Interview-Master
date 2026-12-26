import test from "node:test";
import assert from "node:assert/strict";
import { batchKey, savedBatches, advanceBatch, completedCount, readBatch, retryFailures, scanHistoryMode } from "../lib/visual-scan-batch.ts";

const batch = {
  jobId: "job", mode: "library", phase: "scan", total: 3, failures: [],
  queue: ["a", "b", "c"].map(id => ({ id, previousScan: id === "a" ? "old" : null })),
};

test("all topics run before failures are retried, including the last topic", () => {
  const paused = advanceBatch(batch, "timeout");
  const restored = readBatch(JSON.stringify(paused), "library");
  assert.equal(retryFailures(restored).queue[0].id, "b");
  const retry = advanceBatch(advanceBatch(restored), "fetch failed");
  assert.equal(retry.phase, "retry");
  assert.deepEqual(retry.queue, [batch.queue[0], batch.queue[2]]);
  assert.equal(completedCount(retry), 1);
  const midRetry = readBatch(JSON.stringify(advanceBatch(retry, "failed again")), "library");
  const end = advanceBatch(retryFailures(midRetry));
  assert.equal(end.queue.length, 0);
  assert.equal(end.failures[0].reason, "failed again");
  assert.equal(completedCount(end), 2);
  const manual = retryFailures(end);
  assert.deepEqual(manual.queue, [batch.queue[0]]);
  assert.equal(completedCount(advanceBatch(manual)), 3);
});

test("clean completion needs no second pass and unrelated or malformed checkpoints are ignored", () => {
  const done = advanceBatch(advanceBatch(advanceBatch(batch)));
  assert.equal(done.queue.length, 0);
  assert.equal(completedCount(done), 3);
  assert.equal(readBatch(JSON.stringify(batch), "mermaid"), null);
  assert.equal(readBatch("{", "library"), null);
});

test("structure scans resume independently from general and Mermaid scans", () => {
  const raw = JSON.stringify({ ...batch, mode: "structure" });
  assert.equal(readBatch(raw, "structure").queue.length, 3);
  assert.equal(readBatch(raw, "library"), null);
  assert.equal(readBatch(raw, "mermaid"), null);
  assert.deepEqual(["topic", "library", "mermaid", "structure"].map(scanHistoryMode),
    ["general", "general", "mermaid", "structure"]);
});

test("concurrent scans of the same mode keep separate checkpoints and read old progress", () => {
  const entries = new Map([
    [batchKey("u", "library"), JSON.stringify(batch)],
    [batchKey("u", "library", "second"), JSON.stringify({ ...batch, jobId: "second" })],
    [batchKey("other", "library", "third"), JSON.stringify({ ...batch, jobId: "third" })],
  ]);
  const storage = {
    get length() { return entries.size; },
    key: i => [...entries.keys()][i],
    getItem: key => entries.get(key),
  };
  const read = () => savedBatches(storage, "u", ["library"]);
  assert.deepEqual(read().map(job => job.jobId), ["job", "second"]);
  entries.set(batchKey("u", "library", "job"), JSON.stringify(advanceBatch(batch)));
  assert.equal(read().length, 2);
  assert.equal(read()[0].queue.length, 2);
  entries.delete(batchKey("u", "library", "second"));
  assert.deepEqual(read().map(job => job.jobId), ["job"]);
});
