import assert from "node:assert/strict";
import { test } from "node:test";
import { recentRecommendationIds, rememberRecommendations } from "../lib/recommendation-history.ts";
import { isRecommendationEligible, recommendPoints } from "../lib/point-recommendations.ts";

test("successive recommendation batches avoid recent items until the pool is exhausted", () => {
  const points = Array.from({ length: 9 }, (_, index) => ({ id: String(index), topic_id: String(index % 3), title: String(index) }));
  let history = [];
  const batches = [];
  for (let batch = 0; batch < 3; batch++) {
    const avoid = recentRecommendationIds(history, points.map(point => point.id), 3, 1000);
    const result = recommendPoints(points, {}, 3, avoid, 1000, () => .5);
    batches.push(result.map(point => point.id));
    history = rememberRecommendations(history, batches.at(-1), 1000);
  }
  assert.equal(new Set(batches.flat()).size, 9);
  assert.equal(recentRecommendationIds(history, points.map(point => point.id), 3, 1000).length, 6);
});

test("cooldown expires and tiny pools still return a recommendation", () => {
  const history = rememberRecommendations([], ["a", "b"], 1000);
  assert.deepEqual(recentRecommendationIds(history, ["a", "b"], 1, 1000), ["b"]);
  assert.deepEqual(recentRecommendationIds(history, ["a", "b"], 1, 1000 + 86400000), []);
  assert.deepEqual(recentRecommendationIds(history, ["a"], 3, 1000), []);
});


test("paused points do not consume cooldown capacity for the active pool", () => {
  const points = Array.from({ length: 9 }, (_, index) => ({ id: String(index), topic_id: String(index), title: String(index) }));
  const activities = Object.fromEntries(points.slice(6).map(point => [point.id, { excluded_until: new Date(1000 + 86400000).toISOString() }]));
  const available = points.filter(point => isRecommendationEligible(point, activities, 1000));
  let history = rememberRecommendations([], ["0", "1", "2", "6", "7", "8"], 1000);
  const avoid = recentRecommendationIds(history, available.map(point => point.id), 3, 1000);
  const next = recommendPoints(available, activities, 3, avoid, 1000, () => .5);
  assert.deepEqual(new Set(next.map(point => point.id)), new Set(["3", "4", "5"]));
});
