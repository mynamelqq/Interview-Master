import { hasEffectiveReading } from "./reading-engagement.ts";

export type PointCandidate = { id: string; topic_id: string; title: string };
export type PointActivity = {
  knowledge_point_id: string;
  view_count: number;
  reading_seconds: number;
  last_viewed_at: string | null;
  card_seen_count: number;
  last_card_seen_at: string | null;
  is_favorite: boolean;
  excluded_until: string | null;
};
export type PointRecommendation = PointCandidate & { reason: "unread" | "revisit" | "explore" };

export function isRecommendationEligible(point: PointCandidate, activities: Record<string, PointActivity>, now = Date.now()): boolean {
  const until = activities[point.id]?.excluded_until;
  if (!until) return true;
  const timestamp = Date.parse(until);
  return Number.isFinite(timestamp) && timestamp <= now;
}

export function recommendPoints(
  points: PointCandidate[],
  activities: Record<string, PointActivity>,
  count = 3,
  avoidIds: string[] = [],
  now = Date.now(),
  random = Math.random,
  explorePercent = 20,
): PointRecommendation[] {
  if (!Number.isFinite(count) || count <= 0) return [];
  count = Math.floor(count);
  const unique = [...new Map(points.map(point => [point.id, point])).values()];
  const allowed = unique.filter(point => isRecommendationEligible(point, activities, now));
  const avoid = new Set(avoidIds);
  const eligible = allowed.filter(point => !avoid.has(point.id));
  const shuffle = <T,>(items: T[]) => items.map(value => ({ value, order: random() })).sort((a, b) => a.order - b.order).map(item => item.value);
  const unread = shuffle(eligible.filter(point => !hasEffectiveReading(activities[point.id]))).sort((a, b) => Number(!!activities[b.id]?.is_favorite) - Number(!!activities[a.id]?.is_favorite));
  const visited = eligible.filter(point => hasEffectiveReading(activities[point.id]));
  const longUnread = visited.filter(point => {
    const lastViewed = Date.parse(activities[point.id]?.last_viewed_at || "");
    return !Number.isFinite(lastViewed) || now - lastViewed >= 7 * 86400000;
  });
  const revisit = shuffle(longUnread).sort((a, b) => {
    const score = (point: PointCandidate) => {
      const activity = activities[point.id];
      const days = Math.max(0, (now - Date.parse(activity.last_viewed_at || "")) / 86400000);
      const recency = Number.isFinite(days) ? Math.min(days / 30, 1) : 1;
      const frequency = 1 / Math.sqrt(Math.max(1, activity.view_count));
      const cardDays = activity.last_card_seen_at ? Math.max(0, (now - Date.parse(activity.last_card_seen_at)) / 86400000) : 30;
      const novelty = Number.isFinite(cardDays) ? Math.min(cardDays / 14, 1) : 1;
      return .45 * recency + .35 * frequency + .20 * novelty + (activity.is_favorite ? .15 : 0);
    };
    return score(b) - score(a);
  });
  const result: PointRecommendation[] = [];
  const used = new Set<string>();
  const topicCounts = new Map<string, number>();
  const take = (pool: PointCandidate[], reason: PointRecommendation["reason"], amount: number) => {
    while (result.length < count && amount > 0) {
      // Preserve ranking within equally represented topics, but cover other topics first.
      let selected: PointCandidate | undefined;
      let fewest = Infinity;
      for (const point of pool) {
        if (used.has(point.id)) continue;
        const occurrences = topicCounts.get(point.topic_id) || 0;
        if (occurrences < fewest) { selected = point; fewest = occurrences; }
      }
      if (!selected) break;
      result.push({ ...selected, reason });
      used.add(selected.id);
      topicCounts.set(selected.topic_id, fewest + 1);
      amount -= 1;
    }
  };
  const exploreTarget = Math.round(count * (Number.isFinite(explorePercent) ? Math.max(0, Math.min(100, explorePercent)) : 20) / 100);
  const unreadTarget = Math.ceil((count - exploreTarget) / 2);
  const revisitTarget = count - exploreTarget - unreadTarget;
  take(unread, "unread", unreadTarget);
  take(revisit, "revisit", revisitTarget);
  take(shuffle(eligible), "explore", exploreTarget);
  if (result.length < count) take(unread, "unread", count - result.length);
  if (result.length < count) take(revisit, "revisit", count - result.length);
  if (result.length < count) take(shuffle(eligible), "explore", count - result.length);
  if (result.length < count) {
    // avoidIds are ordered oldest to newest by recommendation history.
    const historyOrder = new Map(avoidIds.map((id, index) => [id, index]));
    const fallback = allowed.filter(point => !used.has(point.id)).sort((a, b) =>
      (historyOrder.get(a.id) ?? -1) - (historyOrder.get(b.id) ?? -1));
    take(fallback, "explore", count - result.length);
  }
  return result;
}
