"use client";

import { useEffect } from "react";
import { getBrowserClient } from "@/lib/supabase";
import { recordRecommendationEvent } from "@/lib/recommendation-events";
import type { PointRecommendation } from "@/lib/point-recommendations";

export function RecommendationTracker({ points, onClicked }: {
  points: PointRecommendation[];
  onClicked: (point: PointRecommendation, batchId: string, clicked: boolean) => void;
}) {
  useEffect(() => {
    const db = getBrowserClient();
    if (!db || !points.length) return;
    const batchId = crypto.randomUUID();
    const shown = new Set<string>();
    const visible = new Set<Element>();
    const candidates = new Map(points.map(point => [point.id, point]));
    function impression(id: string) {
      const point = candidates.get(id);
      if (!point || shown.has(id)) return;
      shown.add(id);
      onClicked(point, batchId, false);
      void recordRecommendationEvent(db!, { batch_id: batchId, knowledge_point_id: id, reason: point.reason, event_type: "impression" });
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      if (document.visibilityState === "visible") {
        for (const element of visible) impression((element as HTMLElement).dataset.recommendationId || "");
      }
    }, { threshold: 0.5 });
    for (const element of document.querySelectorAll("[data-recommendation-id]")) observer.observe(element);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        for (const element of visible) impression((element as HTMLElement).dataset.recommendationId || "");
      }
    };
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const element = event.target.closest<HTMLElement>("[data-recommendation-id]");
      const point = candidates.get(element?.dataset.recommendationId || "");
      if (!point) return;
      const action = event.target.closest<HTMLElement>("[data-recommendation-action]")?.dataset.recommendationAction;
      if (action !== "click" && action !== "favorite" && action !== "exclude") return;
      impression(point.id);
      if (action === "click") {
        void recordRecommendationEvent(db, { batch_id: batchId, knowledge_point_id: point.id, reason: point.reason, event_type: "click" });
        onClicked(point, batchId, true);
      }
    };
    // Capture before navigation unmounts the recommendation list.
    document.addEventListener("click", onClick, true);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [points, onClicked]);
  return null;
}
