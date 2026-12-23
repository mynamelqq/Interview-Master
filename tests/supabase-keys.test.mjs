import assert from "node:assert/strict";
import test from "node:test";
import { publishableKey } from "../lib/supabase-publishable.mjs";
import { serviceDb } from "../lib/training-server.ts";

test("public clients only accept publishable keys and prefer the new variable", () => {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_publishable_previous";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_current";
  assert.equal(publishableKey(), "sb_publishable_current");
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_secret_wrong";
  assert.equal(publishableKey(), undefined);
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  assert.equal(publishableKey(), "sb_publishable_previous");
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "legacy.jwt.value";
  assert.equal(publishableKey(), undefined);
});

test("training service requires a separate server secret", () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SECRET_KEY = "sb_publishable_wrong";
  assert.equal(serviceDb(), null);
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test_placeholder";
  assert.ok(serviceDb());
});
