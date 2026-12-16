import type { Topic } from "./types";

export type LibrarySort =
  | "least_read"
  | "stale"
  | "random"
  | "created"
  | "oldest"
  | "recent"
  | "title";

export type LibraryTopicSortInsight = {
  lastViewedAt: string | null;
  viewedCount?: number;
  pointCount?: number;
};

export const DEFAULT_LIBRARY_SORT: LibrarySort = "created";

export type LibraryPreferences = {
  categoryFilter: string;
  readingFilter: "all" | "unread" | "started" | "less";
  sort: LibrarySort;
  layout: "list" | "grid";
};

export const DEFAULT_LIBRARY_PREFERENCES: LibraryPreferences = {
  categoryFilter: "all",
  readingFilter: "all",
  sort: DEFAULT_LIBRARY_SORT,
  layout: "list",
};

const LIBRARY_PREFERENCES_KEY = "im:library-preferences:v1:";

export function readLibraryPreferences(userId: string, storage: Pick<Storage, "getItem">): LibraryPreferences {
  try {
    const saved: unknown = JSON.parse(storage.getItem(`${LIBRARY_PREFERENCES_KEY}${userId}`) || "null");
    if (!saved || typeof saved !== "object") return { ...DEFAULT_LIBRARY_PREFERENCES };
    const value = saved as Record<string, unknown>;
    return {
      categoryFilter: typeof value.categoryFilter === "string" && value.categoryFilter ? value.categoryFilter : "all",
      readingFilter: value.readingFilter === "unread" || value.readingFilter === "started" || value.readingFilter === "less" ? value.readingFilter : "all",
      sort: typeof value.sort === "string" && isLibrarySort(value.sort) ? value.sort : DEFAULT_LIBRARY_SORT,
      layout: value.layout === "grid" ? "grid" : "list",
    };
  } catch {
    return { ...DEFAULT_LIBRARY_PREFERENCES };
  }
}

export function saveLibraryPreferences(userId: string, preferences: LibraryPreferences, storage: Pick<Storage, "setItem">): void {
  try { storage.setItem(`${LIBRARY_PREFERENCES_KEY}${userId}`, JSON.stringify(preferences)); }
  catch { /* Storage may be unavailable; keep the current selection. */ }
}

export const LIBRARY_SORT_OPTIONS: readonly { value: LibrarySort; label: string }[] = [
  { value: "least_read", label: "未读/少读优先" },
  { value: "stale", label: "久未阅读优先" },
  { value: "random", label: "随机排序" },
  { value: "created", label: "最近创建" },
  { value: "oldest", label: "最早创建" },
  { value: "recent", label: "最近阅读" },
  { value: "title", label: "标题排序" },
];

const LIBRARY_SORT_VALUES = new Set<string>(LIBRARY_SORT_OPTIONS.map(option => option.value));
const INSIGHT_DEPENDENT_SORTS = new Set<LibrarySort>(["least_read", "stale", "recent"]);

export function isLibrarySort(value: string): value is LibrarySort {
  return LIBRARY_SORT_VALUES.has(value);
}

export function canRenderLibraryWithoutInsights(readingFilter: string, sort: LibrarySort): boolean {
  return readingFilter === "all" && !INSIGHT_DEPENDENT_SORTS.has(sort);
}

function parseTimestamp(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function compareTimeAsc(a: string | null | undefined, b: string | null | undefined): number {
  const diff = parseTimestamp(a) - parseTimestamp(b);
  if (diff !== 0) return diff;
  return (a || "").localeCompare(b || "");
}

function compareTimeDesc(a: string | null | undefined, b: string | null | undefined): number {
  return compareTimeAsc(b, a);
}

function hashTopicOrder(seed: number, topicId: string): number {
  let hash = (2166136261 ^ (seed >>> 0)) >>> 0;
  for (let index = 0; index < topicId.length; index += 1) {
    hash ^= topicId.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
  hash ^= hash >>> 16;
  return hash >>> 0;
}

function readingProgress(insight: LibraryTopicSortInsight | undefined): { ratio: number; viewed: number; lastViewedAt: string | null } {
  const viewed = insight?.viewedCount ?? (insight?.lastViewedAt ? 1 : 0);
  const total = insight?.pointCount ?? 0;
  const ratio = total > 0 ? Math.min(viewed / total, 1) : (viewed > 0 ? 1 : 0);
  return { ratio, viewed, lastViewedAt: insight?.lastViewedAt ?? null };
}

export function sortLibraryTopics(
  topics: readonly Topic[],
  sort: LibrarySort,
  insights: Record<string, LibraryTopicSortInsight | undefined>,
  randomSeed = 0,
): Topic[] {
  if (sort === "random") {
    return topics
      .map(topic => ({ topic, rank: hashTopicOrder(randomSeed, topic.id) }))
      .sort((a, b) => a.rank - b.rank || a.topic.id.localeCompare(b.topic.id))
      .map(entry => entry.topic);
  }
  return [...topics].sort((a, b) => {
    if (sort === "title") {
      return a.title.localeCompare(b.title, "zh-CN") || compareTimeDesc(a.created_at, b.created_at);
    }
    if (sort === "oldest") {
      return compareTimeAsc(a.created_at, b.created_at) || a.title.localeCompare(b.title, "zh-CN");
    }
    if (sort === "least_read") {
      const aProgress = readingProgress(insights[a.id]);
      const bProgress = readingProgress(insights[b.id]);
      if (aProgress.ratio !== bProgress.ratio) return aProgress.ratio - bProgress.ratio;
      if (aProgress.viewed !== bProgress.viewed) return aProgress.viewed - bProgress.viewed;
      const viewedDiff = compareTimeAsc(aProgress.lastViewedAt, bProgress.lastViewedAt);
      if (viewedDiff !== 0) return viewedDiff;
      return compareTimeAsc(a.created_at, b.created_at) || a.title.localeCompare(b.title, "zh-CN");
    }
    if (sort === "stale") {
      const aTouch = insights[a.id]?.lastViewedAt || a.created_at;
      const bTouch = insights[b.id]?.lastViewedAt || b.created_at;
      const touchDiff = compareTimeAsc(aTouch, bTouch);
      if (touchDiff !== 0) return touchDiff;
      return compareTimeAsc(a.created_at, b.created_at) || a.title.localeCompare(b.title, "zh-CN");
    }
    if (sort === "recent") {
      const aViewed = insights[a.id]?.lastViewedAt || null;
      const bViewed = insights[b.id]?.lastViewedAt || null;
      if (aViewed !== bViewed) {
        if (!aViewed) return 1;
        if (!bViewed) return -1;
        const viewedDiff = compareTimeDesc(aViewed, bViewed);
        if (viewedDiff !== 0) return viewedDiff;
      }
    }
    return compareTimeDesc(a.created_at, b.created_at) || a.title.localeCompare(b.title, "zh-CN");
  });
}

export function resolveReaderRandomPool(
  publishedTopics: readonly Topic[],
  scopedTopicIds: readonly string[] | null,
  currentTopicId: string | null,
): { pool: Topic[]; usedScope: boolean } {
  if (scopedTopicIds?.length) {
    const byId = new Map(publishedTopics.map(topic => [topic.id, topic]));
    const scoped = scopedTopicIds
      .map(id => byId.get(id))
      .filter((topic): topic is Topic => !!topic);
    if (scoped.some(topic => topic.id !== currentTopicId)) {
      return { pool: scoped, usedScope: true };
    }
  }
  return { pool: [...publishedTopics], usedScope: false };
}

export function pickRandomTopic(
  topics: readonly Topic[],
  recentIds: readonly string[],
  random = Math.random,
  currentId?: string | null,
): { topic: Topic | null; nextRecentIds: string[] } {
  if (!topics.length) return { topic: null, nextRecentIds: [] };
  if (topics.length === 1) {
    if (currentId && topics[0].id === currentId) {
      return { topic: null, nextRecentIds: [topics[0].id] };
    }
    return { topic: topics[0], nextRecentIds: [topics[0].id] };
  }

  const effectiveRecent = currentId && !recentIds.includes(currentId)
    ? [...recentIds, currentId]
    : [...recentIds];
  const recentSet = new Set(effectiveRecent);
  const unseen = topics.filter(topic => !recentSet.has(topic.id) && topic.id !== currentId);
  const pickFrom = (candidates: readonly Topic[]) => {
    const raw = Math.floor(random() * candidates.length);
    const index = Math.max(0, Math.min(candidates.length - 1, raw));
    return candidates[index];
  };

  if (unseen.length > 0) {
    const chosen = pickFrom(unseen);
    return { topic: chosen, nextRecentIds: [...effectiveRecent, chosen.id] };
  }

  const avoidId = currentId || effectiveRecent[effectiveRecent.length - 1] || null;
  const freshPool = topics.filter(topic => topic.id !== avoidId);
  const chosen = pickFrom(freshPool.length ? freshPool : topics);
  return { topic: chosen, nextRecentIds: [chosen.id] };
}
