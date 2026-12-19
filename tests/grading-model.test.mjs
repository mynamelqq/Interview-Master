import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateAnswer } from "../lib/training-server.ts";
import { bank } from "../lib/training-bank.ts";

test("grading uses the main model, its own base URL and key, independent of followup settings", async (t) => {
  process.env.AI_BASE_URL = "https://example.test/v1/";
  process.env.AI_MODEL = "main-test";
  process.env.AI_API_KEY = "main-key";
  delete process.env.AI_FOLLOWUP_BASE_URL;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://example.test/v1/chat/completions");
    assert.equal(init.headers.Authorization, "Bearer main-key");
    assert.equal(JSON.parse(init.body).model, "main-test");
    const content = JSON.stringify({
      checks: [
        { met: true, quote: "哈希", note: "命中" },
        { met: false, quote: "", note: "补充修复方案" },
      ],
      followup: "怎样修复？",
    });
    return Response.json({ choices: [{ message: { content } }] });
  });
  const result = await evaluateAnswer(bank[0], "哈希改变");
  assert.equal(result.checks[0].met, true);
});
