"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getBrowserClient } from "@/lib/supabase";
import { parseNotificationSnapshot, validNotificationDraft, type NotificationItem, type NotificationSnapshot } from "@/lib/notifications";
import { MarkdownContent } from "@/components/markdown-content";

const db = getBrowserClient();
type NotificationStatus = "loading" | "loaded" | "error";
type Recipient = { user_id: string; display_name: string | null; email: string | null };

export function useNotifications(userId: string | undefined, offline: boolean) {
  const [snapshot, setSnapshot] = useState<(NotificationSnapshot & { userId: string }) | null>(null);
  const [status, setStatus] = useState<NotificationStatus>("loading");
  const [error, setError] = useState("");
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (!db || !userId || offline) return;
    const requestGeneration = generation.current;
    const { data, error: loadError } = await db.rpc("get_my_notifications");
    if (generation.current !== requestGeneration) return;
    if (loadError) { setError(loadError.message); setStatus("error"); return; }
    try {
      setSnapshot({ ...parseNotificationSnapshot(data), userId });
      setError("");
      setStatus("loaded");
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "通知数据格式不正确");
      setStatus("error");
    }
  }, [userId, offline]);

  useEffect(() => {
    if (!db || !userId || offline) return;
    generation.current += 1;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleRefresh = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => void refresh(), 180);
    };
    refreshTimer = setTimeout(() => void refresh(), 0);
    const channel = db.channel(`notifications:${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, scheduleRefresh)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notification_reads", filter: `user_id=eq.${userId}` }, scheduleRefresh)
      .subscribe(state => { if (state === "SUBSCRIBED") void refresh(); });
    window.addEventListener("online", scheduleRefresh);
    return () => {
      generation.current += 1;
      clearTimeout(refreshTimer);
      window.removeEventListener("online", scheduleRefresh);
      void db.removeChannel(channel);
    };
  }, [userId, offline, refresh]);

  async function markRead(notificationId: string) {
    if (!db || !userId || offline) return;
    const { error: saveError } = await db.from("notification_reads").insert({ notification_id: notificationId, user_id: userId });
    if (saveError && saveError.code !== "23505") { setError(saveError.message); return; }
    await refresh();
  }

  async function markAllRead() {
    if (!db || !userId || offline) return;
    const { error: saveError } = await db.rpc("mark_all_notifications_read");
    if (saveError) { setError(saveError.message); return; }
    await refresh();
  }

  const ownSnapshot = snapshot?.userId === userId ? snapshot : null;
  return { items: ownSnapshot?.items || [], unreadCount: ownSnapshot?.unreadCount || 0, status: offline ? "error" as const : (ownSnapshot || status === "error") ? status : "loading" as const, error: offline ? "离线时无法同步通知。" : error, refresh, markRead, markAllRead };
}

export function NotificationBell({ unreadCount, onClick, expanded, mobile = false }: { unreadCount: number; onClick: () => void; expanded: boolean; mobile?: boolean }) {
  return <button type="button" className={`notification-bell ${mobile ? "notification-bell-mobile" : ""}`} aria-label={`通知，${unreadCount} 条未读`} aria-expanded={expanded} aria-haspopup="dialog" onClick={onClick}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="M10 21h4"/></svg>{unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}</button>;
}

export function NotificationDrawer({ items, unreadCount, status, error, onClose, onRefresh, onMarkRead, onMarkAllRead }: { items: NotificationItem[]; unreadCount: number; status: NotificationStatus; error: string; onClose: () => void; onRefresh: () => void; onMarkRead: (id: string) => Promise<void>; onMarkAllRead: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(true);
  const closeButton = useRef<HTMLButtonElement>(null);
  const selected = items.find(item => item.id === selectedId) || items[0] || null;
  useEffect(() => {
    closeButton.current?.focus();
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => { document.body.style.overflow = oldOverflow; window.removeEventListener("keydown", onKeyDown); };
  }, [onClose]);
  async function markAll() { setBusy(true); await onMarkAllRead(); setBusy(false); }
  return <div className="notification-layer">
    <button type="button" className="notification-backdrop" aria-label="关闭通知" onClick={onClose} />
    <aside className="notification-drawer" role="dialog" aria-modal="true" aria-label="通知列表">
      <header><div><span>消息中心</span><h2>通知 {unreadCount > 0 && <small>{unreadCount} 未读</small>}</h2></div><button ref={closeButton} type="button" className="notification-close" aria-label="关闭通知" onClick={onClose}>×</button></header>
      <div className="notification-toolbar"><button type="button" onClick={onRefresh}>刷新</button><button type="button" disabled={!unreadCount || busy || status === "error"} onClick={() => void markAll()}>{busy ? "处理中…" : "全部标记已读"}</button></div>
      {error && <p className="notification-error" role="alert">{error}</p>}
      {status === "loading" && !items.length ? <p className="notification-empty" role="status">正在加载通知…</p> : !items.length ? <p className="notification-empty">暂无通知。发布的新通知会显示在这里。</p> : <div className={`notification-workspace ${mobileDetailOpen ? "show-detail" : ""}`}>
        <nav className="notification-list" aria-label="通知标题列表">{items.map(item => <button type="button" key={item.id} className={`notification-list-item ${item.id === selected?.id ? "selected" : ""} ${item.read_at ? "is-read" : "is-unread"}`} aria-current={item.id === selected?.id ? "true" : undefined} onClick={() => { setSelectedId(item.id); setMobileDetailOpen(true); }}><span className="notification-list-title">{!item.read_at && <i className="notification-unread-dot" aria-label="未读" />}<strong>{item.title}</strong></span><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString("zh-CN")}</time></button>)}</nav>
        {selected && <article className="notification-detail" aria-label="通知内容"><button type="button" className="notification-detail-back" onClick={() => setMobileDetailOpen(false)}>← 返回通知列表</button><div className="notification-detail-heading"><h3>{selected.title}</h3><time dateTime={selected.created_at}>{new Date(selected.created_at).toLocaleString("zh-CN")}</time></div><MarkdownContent content={selected.body} className="notification-markdown" />{!selected.read_at && <button type="button" className="notification-detail-read" onClick={() => void onMarkRead(selected.id)}>标记已读</button>}</article>}
      </div>}
    </aside>
  </div>;
}

export function NotificationPublisher({ userId }: { userId: string }) {
  const [scope, setScope] = useState<"all" | "person">("all");
  const [query, setQuery] = useState("");
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [selected, setSelected] = useState<Recipient | null>(null);
  const [recipientError, setRecipientError] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editorMode, setEditorMode] = useState<"write" | "preview">("write");
  const bodyInput = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function insertMarkdown(before: string, after: string, placeholder: string) {
    const input = bodyInput.current;
    if (!input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const selectedText = body.slice(start, end) || placeholder;
    const next = `${body.slice(0, start)}${before}${selectedText}${after}${body.slice(end)}`;
    if (next.length > 2000) return;
    setBody(next);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + before.length, start + before.length + selectedText.length);
    });
  }

  useEffect(() => {
    if (scope !== "person" || !db) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void db.rpc("search_notification_recipients", { p_search: query.trim() }).then(({ data, error }) => {
        if (cancelled) return;
        if (error) { setRecipientError(error.message); setRecipients([]); }
        else { setRecipientError(""); setRecipients((data || []) as Recipient[]); }
      });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [scope, query]);

  async function publish(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !validNotificationDraft(title, body) || (scope === "person" && !selected)) return;
    setBusy(true); setMessage("");
    const { error } = await db.from("notifications").insert({ title: title.trim(), body: body.trim(), target_user_id: scope === "person" ? selected!.user_id : null, created_by: userId });
    setBusy(false);
    if (error) { setMessage(`发布失败：${error.message}`); return; }
    setTitle(""); setBody(""); setEditorMode("write");
    setMessage(scope === "all" ? "全站通知已发布。" : `通知已发送给 ${selected?.display_name || selected?.email || "所选用户"}。`);
  }

  return <section className="page-wrap management-page notification-publisher">
    <div className="management-heading"><div><span className="eyebrow">消息管理</span><h1 className="page-title">发布通知</h1><p>选择收件范围，填写内容后发布。</p></div></div>
    <form onSubmit={event => void publish(event)}>
      <fieldset><legend>发送范围</legend><label><input type="radio" name="scope" checked={scope === "all"} onChange={() => { setScope("all"); setSelected(null); }} />全站用户</label><label><input type="radio" name="scope" checked={scope === "person"} onChange={() => setScope("person")} />指定用户</label></fieldset>
      {scope === "person" && <div className="notification-recipient-picker"><label htmlFor="notification-recipient-search">查找用户</label><input id="notification-recipient-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="输入显示名称或邮箱" />{selected && <div className="notification-selected"><span>收件人：<strong>{selected.display_name || selected.email}</strong> <small>{selected.email}</small></span><button type="button" onClick={() => setSelected(null)}>更换</button></div>}{recipientError && <p role="alert">{recipientError}</p>}{!selected && <div className="notification-recipient-results">{recipients.map(recipient => <button type="button" key={recipient.user_id} onClick={() => setSelected(recipient)}><strong>{recipient.display_name || recipient.email}</strong><small>{recipient.email}</small></button>)}</div>}</div>}
      <label htmlFor="notification-title">标题</label><input id="notification-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={100} required placeholder="简要说明通知主题" />
      <label htmlFor="notification-body">内容</label>
      <div className="notification-editor-tabs" role="group" aria-label="通知编辑方式"><button type="button" className={editorMode === "write" ? "active" : ""} aria-pressed={editorMode === "write"} onClick={() => setEditorMode("write")}>编辑 Markdown</button><button type="button" className={editorMode === "preview" ? "active" : ""} aria-pressed={editorMode === "preview"} onClick={() => setEditorMode("preview")}>预览</button></div>
      {editorMode === "write" ? <><div className="notification-editor-toolbar" role="toolbar" aria-label="Markdown 格式"><button type="button" onClick={() => insertMarkdown("**", "**", "加粗文字")}>加粗</button><button type="button" onClick={() => insertMarkdown("- ", "", "列表项")}>列表</button><button type="button" onClick={() => insertMarkdown("[", "](https://example.com)", "链接文字")}>链接</button><button type="button" onClick={() => insertMarkdown("`", "`", "代码")}>代码</button></div><textarea ref={bodyInput} id="notification-body" value={body} onChange={event => setBody(event.target.value)} maxLength={2000} rows={9} required placeholder="支持 Markdown：**重点**、- 列表、[链接](https://example.com)" /></> : <div className="notification-editor-preview" aria-label="通知内容预览">{body.trim() ? <MarkdownContent content={body} className="notification-markdown" /> : <p>输入内容后可在这里预览。</p>}</div>}
      <div className="notification-publish-foot"><span>{body.length}/2000</span><button className="primary-btn" disabled={busy || !validNotificationDraft(title, body) || (scope === "person" && !selected)}>{busy ? "发布中…" : scope === "all" ? "发布全站通知" : "发送给所选用户"}</button></div>
      {message && <p className="notification-publish-message" role="status">{message}</p>}
    </form>
  </section>;
}
