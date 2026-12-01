export type NotificationItem = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

export type NotificationSnapshot = { items: NotificationItem[]; unreadCount: number };

export function parseNotificationSnapshot(value: unknown): NotificationSnapshot {
  if (!value || typeof value !== "object") throw new Error("通知数据格式不正确");
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.items) || typeof record.unread_count !== "number" || !Number.isFinite(record.unread_count)) throw new Error("通知数据格式不正确");
  const items = record.items.map(item => {
    if (!item || typeof item !== "object") throw new Error("通知数据格式不正确");
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.title !== "string" || typeof row.body !== "string" || typeof row.created_at !== "string" || (row.read_at !== null && typeof row.read_at !== "string")) throw new Error("通知数据格式不正确");
    return row as NotificationItem;
  });
  return { items, unreadCount: Math.max(0, Math.floor(record.unread_count)) };
}

export function validNotificationDraft(title: string, body: string): boolean {
  return title.trim().length >= 1 && title.trim().length <= 100 && body.trim().length >= 1 && body.trim().length <= 2000;
}
