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
  pickRandomTopic,
  resolveReaderRandomPool,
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

test("library sort defaults to newest created first and exposes discovery-friendly sort options", () => {
  assert.equal(DEFAULT_LIBRARY_SORT, "created");
  assert.deepEqual(
    LIBRARY_SORT_OPTIONS.map(item => item.value),
    ["least_read", "stale", "random", "created", "oldest", "recent", "title"],
  );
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

test("least_read sort surfaces unread and low-progress topics before completed ones", () => {
  const topics = [
    ...sampleTopics,
    { id: "t4", user_id: "u1", category_id: null, title: "Redis 持久化", summary: null, difficulty: 2, importance: 3, status: "published", generation_status: "completed", created_at: "2026-11-05T10:00:00Z" },
  ];
  const insights = {
    t1: { lastViewedAt: "2026-11-29T08:00:00Z", viewedCount: 10, pointCount: 10 },
    t2: { lastViewedAt: null, viewedCount: 0, pointCount: 8 },
    t3: { lastViewedAt: "2026-11-28T08:00:00Z", viewedCount: 2, pointCount: 10 },
    t4: { lastViewedAt: null, viewedCount: 0, pointCount: 5 },
  };
  const sorted = sortLibraryTopics(topics, "least_read", insights);
  assert.deepEqual(sorted.map(topic => topic.id), ["t4", "t2", "t3", "t1"]);
});

test("stale sort puts longest-untouched topics first and pushes recently viewed or created ones down", () => {
  const topics = [
    ...sampleTopics,
    { id: "t4", user_id: "u1", category_id: null, title: "TCP 拥塞控制", summary: null, difficulty: 2, importance: 3, status: "published", generation_status: "completed", created_at: "2026-11-02T10:00:00Z" },
  ];
  const insights = {
    t1: { lastViewedAt: "2026-11-29T08:00:00Z" },
    t2: { lastViewedAt: null },
    t3: { lastViewedAt: "2026-11-12T08:00:00Z" },
    t4: { lastViewedAt: null },
  };
  const sorted = sortLibraryTopics(topics, "stale", insights);
  assert.deepEqual(sorted.map(topic => topic.id), ["t4", "t3", "t2", "t1"]);
});

test("oldest and random sorts cover full topic pool deterministically by seed", () => {
  const oldest = sortLibraryTopics(sampleTopics, "oldest", {});
  assert.deepEqual(oldest.map(topic => topic.id), ["t1", "t3", "t2"]);

  const manyTopics = Array.from({ length: 40 }, (_, index) => ({
    id: `topic-${index + 1}`,
    user_id: "u1",
    category_id: null,
    title: `Topic ${index + 1}`,
    summary: null,
    difficulty: 2,
    importance: 3,
    status: "published",
    generation_status: "completed",
    created_at: `2026-11-${String((index % 28) + 1).padStart(2, "0")}T10:00:00Z`,
  }));
  const firstRun = sortLibraryTopics(manyTopics, "random", {}, 101);
  const repeatRun = sortLibraryTopics(manyTopics, "random", {}, 101);
  const reshuffled = sortLibraryTopics(manyTopics, "random", {}, 202);
  assert.deepEqual(firstRun.map(topic => topic.id), repeatRun.map(topic => topic.id));
  assert.notDeepEqual(firstRun.map(topic => topic.id), reshuffled.map(topic => topic.id));
  assert.equal(new Set(firstRun.map(topic => topic.id)).size, manyTopics.length);
});

test("title sort orders topics alphabetically and progressive render only waits when needed", () => {
  const sorted = sortLibraryTopics(sampleTopics, "title", {});
  assert.deepEqual(sorted.map(topic => topic.id), ["t2", "t3", "t1"]);
  assert.equal(canRenderLibraryWithoutInsights("all", "created"), true);
  assert.equal(canRenderLibraryWithoutInsights("all", "oldest"), true);
  assert.equal(canRenderLibraryWithoutInsights("all", "title"), true);
  assert.equal(canRenderLibraryWithoutInsights("all", "random"), true);
  assert.equal(canRenderLibraryWithoutInsights("all", "recent"), false);
  assert.equal(canRenderLibraryWithoutInsights("all", "stale"), false);
  assert.equal(canRenderLibraryWithoutInsights("all", "least_read"), false);
  assert.equal(canRenderLibraryWithoutInsights("unread", "created"), false);
});

test("pickRandomTopic visits every topic in the full pool before repeating and avoids back-to-back repeats on cycle reset", () => {
  assert.deepEqual(pickRandomTopic([], []), { topic: null, nextRecentIds: [] });
  assert.equal(pickRandomTopic([sampleTopics[0]], []).topic?.id, "t1");

  const pool = Array.from({ length: 40 }, (_, index) => ({
    ...sampleTopics[0],
    id: `t-${index + 1}`,
    title: `Topic ${index + 1}`,
  }));
  let recentIds = [];
  const pickedInFirstRound = [];
  for (let i = 0; i < pool.length; i += 1) {
    const result = pickRandomTopic(pool, recentIds, () => 0.99);
    assert.ok(result.topic);
    pickedInFirstRound.push(result.topic.id);
    recentIds = result.nextRecentIds;
  }
  assert.equal(new Set(pickedInFirstRound).size, pool.length);

  const lastInRound = pickedInFirstRound[pickedInFirstRound.length - 1];
  const nextCycle = pickRandomTopic(pool, recentIds, () => 0);
  assert.ok(nextCycle.topic);
  assert.notEqual(nextCycle.topic.id, lastInRound);
  assert.deepEqual(nextCycle.nextRecentIds, [nextCycle.topic.id]);
});

test("reader random helper excludes current topic and falls back from single-topic scope to full library", () => {
  assert.deepEqual(pickRandomTopic([sampleTopics[0]], [], () => 0, "t1"), { topic: null, nextRecentIds: ["t1"] });

  const twoTopics = sampleTopics.slice(0, 2);
  const first = pickRandomTopic(twoTopics, [], () => 0, "t1");
  assert.equal(first.topic?.id, "t2");
  const second = pickRandomTopic(twoTopics, first.nextRecentIds, () => 0, "t2");
  assert.equal(second.topic?.id, "t1");

  const scopedMulti = resolveReaderRandomPool(sampleTopics, ["t1", "t3"], "t1");
  assert.equal(scopedMulti.usedScope, true);
  assert.deepEqual(scopedMulti.pool.map(topic => topic.id), ["t1", "t3"]);

  const scopedSingle = resolveReaderRandomPool(sampleTopics, ["t1"], "t1");
  assert.equal(scopedSingle.usedScope, false);
  assert.deepEqual(scopedSingle.pool.map(topic => topic.id), ["t1", "t2", "t3"]);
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
