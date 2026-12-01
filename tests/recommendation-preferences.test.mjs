import assert from "node:assert/strict";
import { test } from "node:test";
import { preferredPoints } from "../lib/recommendation-preferences.ts";
import { recommendPoints } from "../lib/point-recommendations.ts";
import { categoryCoverage } from "../lib/category-coverage.ts";

const categories = [
  { id: "frontend", parent_id: null, name: "前端" },
  { id: "react", parent_id: "frontend", name: "React" },
  { id: "backend", parent_id: null, name: "后端" },
];
const topics = [
  { id: "t1", category_id: "react" },
  { id: "t2", category_id: "backend" },
  { id: "t3", category_id: null },
];
const points = topics.map((topic, index) => ({ id: String(index), topic_id: topic.id, title: String(index) }));

test("parent category preference includes descendant topics", () => {
  assert.deepEqual(preferredPoints(points, topics, categories, ["frontend"]).map(point => point.id), ["0"]);
  assert.equal(preferredPoints(points, topics, categories, []).length, 3);
});

test("random ratio controls exploration allocation and exclusions stay excluded", () => {
  const pool = Array.from({ length: 10 }, (_, index) => ({ id: String(index), topic_id: String(index), title: String(index) }));
  const activities = { "0": { excluded_until: new Date(Date.now() + 86400000).toISOString() } };
  const allRandom = recommendPoints(pool, activities, 5, [], Date.now(), () => .5, 100);
  assert.ok(allRandom.every(point => point.reason === "explore" && point.id !== "0"));
  const noRandom = recommendPoints(pool, activities, 5, [], Date.now(), () => .5, 0);
  assert.ok(noRandom.every(point => point.reason === "unread" && point.id !== "0"));
});

test("favorite unread points are selected first", () => {
  const pool = Array.from({ length: 6 }, (_, index) => ({ id: String(index), topic_id: String(index), title: String(index) }));
  const result = recommendPoints(pool, { "5": { is_favorite: true, view_count: 0, excluded_until: null } }, 2, [], Date.now(), () => .5, 0);
  assert.equal(result[0].id, "5");
});

test("category coverage counts distinct read points through ancestor categories", () => {
  const result = categoryCoverage(topics, categories, {
    t1: { total: 4, viewed: 2 }, t2: { total: 3, viewed: 1 }, t3: { total: 2, viewed: 0 },
  });
  assert.deepEqual(result.frontend, { total: 4, viewed: 2 });
  assert.deepEqual(result.react, { total: 4, viewed: 2 });
  assert.deepEqual(result.backend, { total: 3, viewed: 1 });
  assert.deepEqual(result.uncategorized, { total: 2, viewed: 0 });
});
