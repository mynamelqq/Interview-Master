import assert from "node:assert/strict";
import test from "node:test";
import { analysisEndpoint, analysisFailure } from "../lib/visual-analysis.ts";

test("visual analysis handles extra slashes without losing the API path", () => {
  assert.equal(analysisEndpoint("https://example.com//v1/"), "https://example.com/v1/chat/completions");
  assert.equal(analysisEndpoint("https://example.com/api/v1"), "https://example.com/api/v1/chat/completions");
});

test("visual analysis displays gateway diagnostics instead of HTML", () => {
  const message = analysisFailure(403, "<!DOCTYPE html><html>blocked</html>", "test-ray");
  assert.match(message, /403.*Cloudflare.*test-ray/);
  assert.doesNotMatch(message, /<!DOCTYPE|<html>/);
  assert.doesNotMatch(analysisFailure(502, "<html>bad gateway</html>", null), /html/i);
  assert.match(analysisFailure(403, '{"error":{"message":"模型无权限"}}', "test-ray"), /模型无权限/);
});
