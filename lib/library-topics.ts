import type { Topic } from "./types";

export type LibrarySort = "created" | "recent" | "title";

export const DEFAULT_LIBRARY_SORT: LibrarySort = "created";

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
