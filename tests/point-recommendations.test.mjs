import assert from "node:assert/strict";
import { test } from "node:test";
import { isRecommendationEligible, recommendPoints } from "../lib/point-recommendations.ts";

const now = Date.parse("2026-11-25T12:00:00Z");
const points = Array.from({ length: 12 }, (_, index) => ({ id: String(index), topic_id: String(index % 4), title: `Point ${index}` }));
const activity = Object.fromEntries(points.slice(6).map((point, index) => [point.id, {
  knowledge_point_id: point.id, view_count: index + 1, reading_seconds: 60,
  last_viewed_at: new Date(now - (index + 8) * 86400000).toISOString(),
  card_seen_count: 0, last_card_seen_at: null, is_favorite: false, excluded_until: null,
}]));

test("recommendations mix unread, revisit, and exploration without scoring mastery", () => {
  const result = recommendPoints(points, activity, 10, [], now, () => .5);
  assert.equal(result.length, 10);
  assert.equal(result.filter(point => point.reason === "unread").length, 4);
  assert.equal(result.filter(point => point.reason === "revisit").length, 4);
  assert.equal(result.filter(point => point.reason === "explore").length, 2);
  assert.equal(new Set(result.map(point => point.id)).size, 10);
});

test("recently read points are exploration, not long-unread recommendations", () => {
  const recent = { ...activity["6"], last_viewed_at: new Date(now - 86400000).toISOString() };
  const result = recommendPoints([points[6]], { "6": recent }, 1, [], now, () => .5);
  assert.equal(result[0].reason, "explore");
});

test("exclusions and recently shown points are avoided where possible", () => {
  activity["11"].excluded_until = new Date(now + 86400000).toISOString();
  const result = recommendPoints(points, activity, 3, ["0", "1", "2"], now, () => .5);
  assert.equal(result.length, 3);
  assert.ok(result.every(point => !["0", "1", "2", "11"].includes(point.id)));
  const small = recommendPoints(points.slice(0, 2), activity, 3, ["0", "1"], now, () => .5);
  assert.equal(small.length, 2);
});


test("one batch covers distinct topics before repeating an already represented topic", () => {
  const pool = ["a", "a", "a", "b", "c"].map((topic_id, index) => ({ id: String(index), topic_id, title: String(index) }));
  const result = recommendPoints(pool, {}, 3, [], now, () => .5, 0);
  assert.equal(new Set(result.map(point => point.topic_id)).size, 3);
});

test("a single topic still fills the requested batch without duplicate points", () => {
  const pool = Array.from({ length: 5 }, (_, index) => ({ id: String(index), topic_id: "same", title: String(index) }));
  const result = recommendPoints([...pool, pool[0]], {}, 5, [], now, () => .5, 0);
  assert.equal(result.length, 5);
  assert.equal(new Set(result.map(point => point.id)).size, 5);
  assert.ok(result.every(point => point.reason === "unread"));
});

test("cooldown fallback prefers older impressions and never restores excluded points", () => {
  const pool = ["new", "old", "blocked"].map(id => ({ id, topic_id: "same", title: id }));
  const activities = { blocked: { excluded_until: new Date(now + 86400000).toISOString() } };
  const result = recommendPoints(pool, activities, 1, ["old", "new", "blocked"], now, () => .5);
  assert.deepEqual(result.map(point => point.id), ["old"]);
  assert.equal(isRecommendationEligible(pool[2], activities, now), false);
});

test("invalid counts return no recommendations and fractional counts are floored", () => {
  for (const count of [0, -1, NaN, Infinity]) assert.deepEqual(recommendPoints(points, {}, count), []);
  assert.equal(recommendPoints(points, {}, 1.9).length, 1);
});


test("a brief visit remains in the learning pool instead of being considered a completed read", () => {
  const short = { ...activity["6"], reading_seconds: 8, last_viewed_at: new Date(now - 86400000).toISOString() };
  const result = recommendPoints([points[6]], { "6": short }, 1, [], now, () => .5, 0);
  assert.equal(result[0].reason, "unread");
});
