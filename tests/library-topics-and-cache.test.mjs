import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearLibraryCache,
  isLibraryCacheFresh,
  LIBRARY_CACHE_FRESH_MS,
  LIBRARY_CACHE_MAX_AGE_MS,
  readLibraryCacheSync,
  readLibraryScope,
  saveLibraryScope,
  writeLibraryCache,
} from "../lib/library-cache.ts";
import {
  canRenderLibraryWithoutInsights,
  DEFAULT_LIBRARY_SORT,
  LIBRARY_SORT_OPTIONS,
  sortLibraryTopics,
} from "../lib/library-topics.ts";

class MemoryStorage {
  map = new Map();
  get length() { return this.map.size; }
  key(index) { return [...this.map.keys()][index] ?? null; }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
  clear() { this.map.clear(); }
}

const sampleTopics = [
  { id: "t1", user_id: "u1", category_id: null, title: "ZooKeeper 一致性", summary: null, difficulty: 2, importance: 3, status: "published", generation_status: "completed", created_at: "2026-11-01T10:00:00Z" },
  { id: "t2", user_id: "u1", category_id: null, title: "AST 编译原理", summary: null, difficulty: 2, importance: 3, status: "published", generation_status: "completed", created_at: "2026-11-20T10:00:00Z" },
  { id: "t3", user_id: "u1", category_id: null, title: "MySQL 索引优化", summary: null, difficulty: 2, importance: 3, status: "published", generation_status: "completed", created_at: "2026-11-10T10:00:00Z" },
];

test("library sort defaults to newest created first with simplified options", () => {
  assert.equal(DEFAULT_LIBRARY_SORT, "created");
  assert.deepEqual(LIBRARY_SORT_OPTIONS.map(item => item.value), ["created", "recent", "title"]);
  const sorted = sortLibraryTopics(sampleTopics, DEFAULT_LIBRARY_SORT, {});
  assert.deepEqual(sorted.map(topic => topic.id), ["t2", "t3", "t1"]);
});

test("recent sort prioritizes viewed topics by lastViewedAt and falls back to created_at for unread topics", () => {
  const insights = {
    t1: { lastViewedAt: "2026-11-29T08:00:00Z" },
    t2: { lastViewedAt: null },
    t3: { lastViewedAt: "2026-11-28T08:00:00Z" },
  };
  const sorted = sortLibraryTopics(sampleTopics, "recent", insights);
  assert.deepEqual(sorted.map(topic => topic.id), ["t1", "t3", "t2"]);
});

test("title sort orders topics alphabetically and progressive render only waits when needed", () => {
  const sorted = sortLibraryTopics(sampleTopics, "title", {});
  assert.deepEqual(sorted.map(topic => topic.id), ["t2", "t3", "t1"]);
  assert.equal(canRenderLibraryWithoutInsights("all", "created"), true);
  assert.equal(canRenderLibraryWithoutInsights("all", "title"), true);
  assert.equal(canRenderLibraryWithoutInsights("all", "recent"), false);
  assert.equal(canRenderLibraryWithoutInsights("unread", "created"), false);
});

test("library cache supports stale-while-revalidate within max age and freshness window", () => {
  const storage = new MemoryStorage();
  const baseTime = 1_700_000_000_000;
  clearLibraryCache("u1", storage);

  writeLibraryCache({
    userId: "u1",
    savedAt: baseTime,
    topics: sampleTopics,
    categories: [],
    insights: { t1: { pointCount: 5, verifiedCount: 5, viewedCount: 2, lastViewedAt: "2026-11-29T08:00:00Z" } },
    searchPoints: [{ id: "p1", topic_id: "t1", title: "ZAB 协议" }],
    activity: {},
    insightsReady: true,
  }, storage);

  const freshHit = readLibraryCacheSync("u1", storage, baseTime + 60_000);
  assert.ok(freshHit);
  assert.equal(isLibraryCacheFresh(freshHit, baseTime + 60_000), true);

  // Simulate cold reload for another user where only localStorage is populated
  storage.setItem("im:library-cache:v1:u3", storage.getItem("im:library-cache:v1:u1").replace('"userId":"u1"', '"userId":"u3"'));
  const staleTime = baseTime + LIBRARY_CACHE_FRESH_MS + 10_000;
  const staleHit = readLibraryCacheSync("u3", storage, staleTime);
  assert.ok(staleHit);
  assert.equal(staleHit.topics.length, 3);
  assert.equal(isLibraryCacheFresh(staleHit, staleTime), false);

  const expiredHit = readLibraryCacheSync("u3", storage, baseTime + LIBRARY_CACHE_MAX_AGE_MS + 1);
  assert.equal(expiredHit, null);
  assert.equal(storage.getItem("im:library-cache:v1:u3"), null);
});

test("saveLibraryScope prunes older scope entries so localStorage stays bounded", () => {
  const storage = new MemoryStorage();
  let latestKey = "";
  for (let i = 0; i < 20; i += 1) {
    latestKey = saveLibraryScope("u1", [`t-${i}`], storage);
  }
  const scopeKeys = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key?.startsWith("im:library-scope:u1:")) scopeKeys.push(key);
  }
  assert.ok(scopeKeys.length <= 12);
  assert.deepEqual(readLibraryScope("u1", `?scope=${latestKey}`, storage), ["t-19"]);
});
