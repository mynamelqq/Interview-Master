import type { Topic } from "./types";

export type LibrarySort = "created" | "recent" | "title";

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
  { value: "created", label: "最近创建" },
  { value: "recent", label: "最近阅读" },
  { value: "title", label: "标题排序" },
];

export function isLibrarySort(value: string): value is LibrarySort {
  return value === "created" || value === "recent" || value === "title";
}

export function canRenderLibraryWithoutInsights(readingFilter: string, sort: LibrarySort): boolean {
  return readingFilter === "all" && sort !== "recent";
}

export function sortLibraryTopics(
  topics: readonly Topic[],
  sort: LibrarySort,
  insights: Record<string, { lastViewedAt: string | null } | undefined>,
): Topic[] {
  return [...topics].sort((a, b) => {
    if (sort === "title") {
      return a.title.localeCompare(b.title, "zh-CN") || b.created_at.localeCompare(a.created_at);
    }
    if (sort === "recent") {
      const aViewed = insights[a.id]?.lastViewedAt || "";
      const bViewed = insights[b.id]?.lastViewedAt || "";
      if (aViewed !== bViewed) return bViewed.localeCompare(aViewed);
    }
    return b.created_at.localeCompare(a.created_at) || a.title.localeCompare(b.title, "zh-CN");
  });
}
