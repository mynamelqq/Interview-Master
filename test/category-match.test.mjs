import assert from "node:assert/strict";
import test from "node:test";
import { categoryPaths, matchCategoryId } from "../lib/category-match.ts";

const categories = [
  { id: "backend", name: "后端", parent_id: null },
  { id: "redis", name: "Redis 与缓存", parent_id: "backend" },
  { id: "frontend", name: "前端", parent_id: null },
  { id: "react", name: "React", parent_id: "frontend" },
];

test("matches an AI JSON category to a user's existing category", () => {
  assert.deepEqual(categoryPaths(categories).map(item => item.path), ["后端", "后端 / Redis 与缓存", "前端", "前端 / React"]);
  assert.equal(matchCategoryId("后端／Redis 与缓存", categories), "redis");
  assert.equal(matchCategoryId("React", categories), "react");
  assert.equal(matchCategoryId("不存在的分类", categories), null);
});
