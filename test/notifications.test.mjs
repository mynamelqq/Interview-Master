import assert from "node:assert/strict";
import { test } from "node:test";
import { parseNotificationSnapshot, validNotificationDraft } from "../lib/notifications.ts";

test("notification snapshot preserves read state and total unread count", () => {
  const item = { id: "n1", title: "更新", body: "新内容", created_at: "2026-12-01T00:00:00Z", read_at: null };
  assert.deepEqual(parseNotificationSnapshot({ items: [item], unread_count: 12 }), { items: [item], unreadCount: 12 });
  assert.throws(() => parseNotificationSnapshot({ items: [{ id: "n1" }], unread_count: 1 }));
});

test("notification draft requires a bounded title and body", () => {
  assert.equal(validNotificationDraft(" 标题 ", " 内容 "), true);
  assert.equal(validNotificationDraft("  ", "内容"), false);
  assert.equal(validNotificationDraft("标题", "x".repeat(2001)), false);
});
