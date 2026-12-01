import type { SupabaseClient } from "@supabase/supabase-js";

export type RecommendationEvent = {
  batch_id: string;
  knowledge_point_id: string;
  reason: "unread" | "revisit" | "explore";
  event_type: "impression" | "click" | "engaged" | "favorite" | "exclude";
};

export async function recordRecommendationEvent(db: SupabaseClient, event: RecommendationEvent): Promise<void> {
  // Recommendations remain usable if the migration is not installed or the client is offline.
  try { await db.rpc("record_recommendation_event", { p_event: event }); } catch { /* Best-effort analytics. */ }
}
