import test from "node:test";
import assert from "node:assert/strict";
import { generateOutline } from "../lib/ai.ts";

test("generation propagates the job deadline to the upstream request", async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  controller.abort(new Error("job deadline"));
  globalThis.fetch = async (_url, options) => {
    assert.equal(options.signal.aborted, true);
    options.signal.throwIfAborted();
  };
  try {
    await assert.rejects(generateOutline("test", [], { baseUrl: "https://example.test", model: "test", apiKey: "test", signal: controller.signal }), /job deadline/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
