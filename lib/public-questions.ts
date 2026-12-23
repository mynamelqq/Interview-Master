import "server-only";
import { cache } from "react";
import { bank } from "./training-bank";
import { publishableKey } from "./supabase-publishable.mjs";

export const publicQuestions = cache(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const apikey = publishableKey();
  if (!url || !apikey) return null;
  try {
    const response = await fetch(url + "/rest/v1/rpc/published_question_versions", {
      headers: { apikey },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const rows: { question_id: string; version: string }[] = await response.json();
    const approved = new Map(rows.map(row => [row.question_id, row.version]));
    return bank.filter(q => approved.get(q.id) === q.version)
      .map(({ id, topic, question }) => ({ id, topic, question }));
  } catch {
    return null;
  }
});
