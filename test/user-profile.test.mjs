import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeDisplayName, userDisplayName } from "../lib/user-profile.ts";

test("registration names are trimmed and limited to 2–40 characters", () => {
  assert.equal(normalizeDisplayName("  小 明  "), "小 明");
  assert.equal(normalizeDisplayName("  "), null);
  assert.equal(normalizeDisplayName("A"), null);
  assert.equal(normalizeDisplayName("a".repeat(41)), null);
});

test("existing accounts without a display name still have a readable label", () => {
  assert.equal(userDisplayName({ email: "reader@example.com", user_metadata: { display_name: " 小明 " } }), "小明");
  assert.equal(userDisplayName({ email: "reader@example.com" }), "reader");
});
