// Next.js inlines these public variables at build time. Keep server secrets out of this module.
export function publishableKey() {
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  return key?.startsWith("sb_publishable_") ? key : undefined;
}
