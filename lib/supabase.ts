import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publishableKey } from "./supabase-publishable.mjs";

let browserClient: SupabaseClient | null = null;

export function getBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = publishableKey();
  if (!url || !key) return null;
  browserClient ??= createClient(url, key);
  return browserClient;
}

export function getRequestClient(token: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = publishableKey();
  if (!url || !key) throw new Error("Supabase 尚未配置");
  return createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
