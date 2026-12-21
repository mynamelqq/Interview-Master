import test from "node:test";
import assert from "node:assert/strict";
import { advanceBatch, completedCount, readBatch, retryFailures } from "../lib/visual-scan-batch.ts";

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
