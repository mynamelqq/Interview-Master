import { createClient } from "@supabase/supabase-js";

import { publishableKey } from "../lib/supabase-publishable.mjs";

const key = publishableKey();
const { NEXT_PUBLIC_SUPABASE_URL: url, GENERATION_WORKER_EMAIL: email, GENERATION_WORKER_PASSWORD: password, GENERATION_WORKER_ORIGIN: origin } = process.env;
if (!url || !key || !email || !password || !origin) throw new Error("Missing generation worker configuration");
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
let stopping = false;
process.on("SIGINT", () => { stopping = true; });
process.on("SIGTERM", () => { stopping = true; });
try {
  while (!stopping) {
    try {
      let { data: { session } } = await db.auth.getSession();
      if (!session) {
        const result = await db.auth.signInWithPassword({ email, password });
        if (result.error) throw result.error;
        session = result.data.session;
      } else if ((session.expires_at || 0) * 1000 < Date.now() + 60000) {
        const result = await db.auth.refreshSession();
        if (result.error) throw result.error;
        session = result.data.session;
      }
      if (!session) throw new Error("Worker authentication failed");
      const response = await fetch(new URL("/api/topics/dispatch", origin), {
        method: "POST", headers: { Authorization: `Bearer ${session.access_token}` },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(`Dispatch failed: HTTP ${response.status}`);
    } catch (error) {
      console.error("Generation worker:", error instanceof Error ? error.message : "Dispatch failed");
    }
    if (!stopping) await new Promise(resolve => setTimeout(resolve, 15000));
  }
} finally {
  db.auth.stopAutoRefresh();
}
