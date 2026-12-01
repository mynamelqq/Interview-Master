import test from "node:test";
import assert from "node:assert/strict";
import { recordRecommendationEvent } from "../lib/recommendation-events.ts";

test("recommendation events retain attribution without sending a client-selected account", async () => {
  const event = { batch_id: "batch", knowledge_point_id: "point", reason: "unread", event_type: "click" };
  const calls = [];
  await recordRecommendationEvent({ rpc: async (...args) => { calls.push(args); return { error: null }; } }, event);
  assert.deepEqual(calls, [["record_recommendation_event", { p_event: event }]]);
  assert.equal("user_id" in calls[0][1].p_event, false);
});

test("analytics failures do not interrupt reading or recommendation controls", async () => {
  await assert.doesNotReject(recordRecommendationEvent({ rpc: async () => { throw new Error("offline"); } }, {}));
  await assert.doesNotReject(recordRecommendationEvent({ rpc: async () => ({ error: { message: "migration missing" } }) }, {}));
});
