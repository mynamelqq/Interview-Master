import test from "node:test";
import assert from "node:assert/strict";
import { hasEffectiveReading, EFFECTIVE_READING_SECONDS } from "../lib/reading-engagement.ts";

test("effective reading requires finite cumulative visible reading time", () => {
  for (const activity of [undefined, {}, { reading_seconds: 8 }, { reading_seconds: -1 }, { reading_seconds: NaN }, { reading_seconds: Infinity }]) {
    assert.equal(hasEffectiveReading(activity), false);
  }
  assert.equal(hasEffectiveReading({ reading_seconds: EFFECTIVE_READING_SECONDS - 1 }), false);
  assert.equal(hasEffectiveReading({ reading_seconds: EFFECTIVE_READING_SECONDS }), true);
  assert.equal(hasEffectiveReading({ reading_seconds: 120 }), true);
});
