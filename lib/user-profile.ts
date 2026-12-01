export function normalizeDisplayName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, " ");
  return name.length >= 2 && name.length <= 40 ? name : null;
}

export function userDisplayName(user: { email?: string | null; user_metadata?: Record<string, unknown> }): string {
  const saved = user.user_metadata?.display_name;
  if (typeof saved === "string" && saved.trim()) return saved.trim();
  return user.email?.split("@")[0] || "用户";
}
