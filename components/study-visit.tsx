"use client";
import { useEffect } from "react";
import { getBrowserClient } from "@/lib/supabase";
export async function recordStudy(completed = false) {
  try {
    const db = getBrowserClient();
    if (!db || !(await db.auth.getSession()).data.session) return;
    await db.rpc("study_visit", { completed });
  } catch {
    /* Telemetry must not interrupt study. */
  }
}
export function StudyVisit() {
  useEffect(() => {
    const db = getBrowserClient();
    if (!db) return;
    const visit = () => {
      if (document.visibilityState === "visible") void recordStudy();
    };
    const { data } = db.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "INITIAL_SESSION") setTimeout(visit, 0);
    });
    document.addEventListener("visibilitychange", visit);
    return () => {
      data.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", visit);
    };
  }, []);
  return null;
}
