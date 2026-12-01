"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { getBrowserClient } from "@/lib/supabase";
import type { KnowledgePoint } from "@/lib/types";

const db = getBrowserClient();

export function PointFeedbackForm({ point, userId, offline }: { point: KnowledgePoint; userId: string; offline: boolean }) {
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, busy]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !userId || offline || content.trim().length < 5) return;
    setBusy(true);
    setMessage("");
    const { error } = await db.from("point_feedback").insert({ user_id: userId, topic_id: point.topic_id, knowledge_point_id: point.id, point_title: point.title, content: content.trim() });
    setBusy(false);
    if (error) { setMessage(`提交失败：${error.message}`); return; }
    setContent("");
    setSubmitted(true);
    setMessage("反馈已提交，等待管理员审核。");
  }

  return <><div className="point-feedback-entry"><button type="button" onClick={() => { setOpen(true); setSubmitted(false); setMessage(""); }} aria-haspopup="dialog">反馈这个知识点</button></div>{open && createPortal(<div className="feedback-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setOpen(false); }}><section className="feedback-dialog" role="dialog" aria-modal="true" aria-labelledby={`feedback-title-${point.id}`} aria-describedby={`feedback-description-${point.id}`}><div className="feedback-dialog-header"><div><span>知识点反馈</span><h2 id={`feedback-title-${point.id}`}>{point.title}</h2></div><button type="button" aria-label="关闭反馈窗口" disabled={busy} onClick={() => setOpen(false)}>×</button></div>{submitted ? <div className="feedback-success" role="status"><strong>提交成功</strong><p>{message}</p><button className="primary-btn" onClick={() => setOpen(false)}>完成</button></div> : <form onSubmit={event => void submit(event)}><p id={`feedback-description-${point.id}`}>请指出具体问题或提出修改建议，管理员审核后会处理。</p><label htmlFor={`feedback-${point.id}`}>问题或修改建议</label><textarea id={`feedback-${point.id}`} autoFocus value={content} onChange={event => setContent(event.target.value)} minLength={5} maxLength={2000} rows={6} required placeholder="例如：哪一段有误？建议如何修改？" /><div className="feedback-dialog-footer"><span>{content.length}/2000{offline ? " · 联网后可提交" : ""}</span><button type="button" disabled={busy} onClick={() => setOpen(false)}>取消</button><button className="primary-btn" disabled={busy || offline || content.trim().length < 5}>{busy ? "提交中…" : "提交反馈"}</button></div>{message && <p className="feedback-dialog-error" role="alert">{message}</p>}</form>}</section></div>, document.body)}</>;
}

type Feedback = { id: string; topic_id: string; knowledge_point_id: string | null; point_title: string; content: string; status: "pending" | "resolved" | "dismissed"; review_note: string | null; created_at: string; user_id: string };

export function FeedbackCenter({ onOpenPoint, onPointChanged }: { onOpenPoint: (topicId: string, pointId: string) => void; onPointChanged: (pointId: string, content?: string) => void }) {
  const [items, setItems] = useState<Feedback[]>([]);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!db) return;
    db.from("point_feedback").select("id,topic_id,knowledge_point_id,point_title,content,status,review_note,created_at,user_id").order("created_at", { ascending: false }).limit(200).then(({ data, error }) => {
      if (cancelled) return;
      if (error) { setMessage(error.message); setStatus("error"); }
      else { setItems(data as Feedback[]); setStatus("loaded"); }
    });
    return () => { cancelled = true; };
  }, []);

  async function review(item: Feedback, next: "resolved" | "dismissed") {
    if (!db) return;
    setBusyId(item.id); setMessage("");
    const { data: auth } = await db.auth.getUser();
    if (!auth.user) { setMessage("请重新登录后审核"); setBusyId(null); return; }
    const { error } = await db.from("point_feedback").update({ status: next, reviewed_by: auth.user.id, reviewed_at: new Date().toISOString() }).eq("id", item.id);
    setBusyId(null);
    if (error) { setMessage(error.message); return; }
    setItems(current => current.map(entry => entry.id === item.id ? { ...entry, status: next } : entry));
  }

  async function edit(item: Feedback) {
    if (!db || !item.knowledge_point_id) return;
    setBusyId(item.id); setMessage("");
    const { error } = await db.from("knowledge_points").update({ content_md: draft.trim(), verification_status: "checked" }).eq("id", item.knowledge_point_id);
    setBusyId(null);
    if (error) { setMessage(error.message); return; }
    onPointChanged(item.knowledge_point_id, draft.trim());
    setEditingId(null);
    setMessage("知识点已更新，请审核反馈状态。");
  }

  async function remove(item: Feedback) {
    if (!db || !item.knowledge_point_id || !window.confirm(`确定删除知识点「${item.point_title}」？关联的学习记录也会删除，操作无法撤销。`)) return;
    setBusyId(item.id); setMessage("");
    const { error } = await db.from("knowledge_points").delete().eq("id", item.knowledge_point_id);
    setBusyId(null);
    if (error) { setMessage(error.message); return; }
    onPointChanged(item.knowledge_point_id);
    setItems(current => current.map(entry => entry.knowledge_point_id === item.knowledge_point_id ? { ...entry, knowledge_point_id: null } : entry));
    setMessage("知识点已删除，反馈记录仍可审核。");
  }

  const visible = filter === "pending" ? items.filter(item => item.status === "pending") : items;
  return <section className="page-wrap management-page feedback-center"><div className="management-heading"><div><span className="eyebrow">内容质量</span><h1 className="page-title">反馈中心</h1><p>审核读者反馈，直接修正对应知识点。</p></div></div><div className="feedback-tabs"><button className={filter === "pending" ? "active" : ""} onClick={() => setFilter("pending")}>待审核 {items.filter(item => item.status === "pending").length}</button><button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>全部反馈</button></div>{message && <p className="feedback-message" role="status">{message}</p>}{status !== "loaded" ? <div className="management-empty" role="status">{status === "error" ? "反馈加载失败。" : "正在加载反馈…"}</div> : visible.length ? <div className="feedback-list">{visible.map(item => <article className="feedback-card" key={item.id}><div className="feedback-card-head"><strong>{item.point_title}</strong><span>{item.status === "pending" ? "待审核" : item.status === "resolved" ? "已处理" : "已忽略"}</span></div><p>{item.content}</p><small>{new Date(item.created_at).toLocaleString("zh-CN")}</small>{editingId === item.id && <div className="feedback-editor"><label htmlFor={`edit-${item.id}`}>编辑知识点正文</label><textarea id={`edit-${item.id}`} rows={10} value={draft} onChange={event => setDraft(event.target.value)} /><button disabled={busyId === item.id || !draft.trim()} onClick={() => void edit(item)}>保存修改</button><button onClick={() => setEditingId(null)}>取消</button></div>}<div className="feedback-actions">{item.knowledge_point_id && <><button onClick={() => onOpenPoint(item.topic_id, item.knowledge_point_id!)}>查看知识点</button><button disabled={!!busyId} onClick={async () => { if (!db || !item.knowledge_point_id) return; const { data, error } = await db.from("knowledge_points").select("content_md").eq("id", item.knowledge_point_id).single(); if (error) { setMessage(error.message); return; } setDraft(data.content_md || ""); setEditingId(item.id); }}>快速编辑</button><button className="danger" disabled={!!busyId} onClick={() => void remove(item)}>删除知识点</button></>}{item.status === "pending" && <><button disabled={!!busyId} onClick={() => void review(item, "resolved")}>标记已处理</button><button disabled={!!busyId} onClick={() => void review(item, "dismissed")}>忽略</button></>}</div></article>)}</div> : <div className="management-empty">{filter === "pending" ? "暂无待审核反馈。" : "暂无反馈。"}</div>}</section>;
}
