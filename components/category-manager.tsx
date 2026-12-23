"use client";

import { useState } from "react";
import { categoryPaths } from "@/lib/category-match";
import { getBrowserClient } from "@/lib/supabase";
import type { Category } from "@/lib/types";

export function CategoryManager({ categories, userId, onSaved, onClose }: {
  categories: Category[];
  userId: string;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const busy = saving || deletingId !== null;
  const [message, setMessage] = useState("");
  const paths = categoryPaths(categories);
  const byId = new Map(categories.map(category => [category.id, category]));

  function isDescendantOf(category: Category, ancestorId: string): boolean {
    let current = category.parent_id;
    const seen = new Set<string>();
    while (current && !seen.has(current)) {
      if (current === ancestorId) return true;
      seen.add(current);
      current = byId.get(current)?.parent_id || null;
    }
    return false;
  }

  function resetForm() {
    setEditingId(null);
    setName("");
    setParentId("");
  }

  async function deleteCategory(category: Category, path: string) {
    if (busy || category.user_id !== userId) return;
    const db = getBrowserClient();
    if (!db) { setMessage("数据库尚未配置。"); return; }
    if (!window.confirm(`确定删除分类「${path}」吗？直属专题将移至“未分类”，直属子分类将变为一级分类。此操作无法撤销。`)) return;

    setDeletingId(category.id);
    setMessage("");
    try {
      const { data, error } = await db.from("categories").delete()
        .eq("id", category.id).eq("user_id", userId).select("id").maybeSingle();
      if (error || !data) {
        setMessage(error?.message || "分类未能删除，请刷新后重试。");
        return;
      }
      if (editingId === category.id) resetForm();
      else if (parentId === category.id) setParentId("");
      await onSaved();
      setMessage(`已删除分类「${category.name}」。`);
    } catch {
      setMessage("无法确认删除结果，请刷新知识库查看。");
    } finally {
      setDeletingId(null);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 80) { setMessage("分类名称应为 1 至 80 个字符。"); return; }
    if (categories.some(category => category.id !== editingId && category.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
      setMessage("已有同名分类。"); return;
    }
    const selectedParent = parentId ? byId.get(parentId) : null;
    if (parentId && (!selectedParent || parentId === editingId || (editingId && isDescendantOf(selectedParent, editingId)))) {
      setMessage("上级分类不能选自己或自己的下级。"); return;
    }
    const db = getBrowserClient();
    if (!db) { setMessage("数据库尚未配置。"); return; }
    setSaving(true);
    setMessage("");
    const parent_id = parentId || null;
    const { data, error } = editingId
      ? await db.from("categories").update({ name: trimmed, parent_id }).eq("id", editingId).eq("user_id", userId).select("id").maybeSingle()
      : await db.from("categories").insert({
          user_id: userId, name: trimmed, parent_id,
          sort_order: Math.max(0, ...categories.filter(category => category.parent_id === parent_id).map(category => category.sort_order)) + 10,
        }).select("id").single();
    if (error) setMessage(error.message);
    else if (!data) setMessage("分类未能保存，请刷新后重试。");
    else {
      await onSaved();
      resetForm();
      setMessage("分类已保存。");
    }
    setSaving(false);
  }

  return <section className="category-manager" aria-label="管理专题分类">
    <div className="category-manager-head"><strong>管理分类</strong><button type="button" onClick={onClose}>收起</button></div>
    <form onSubmit={event => void save(event)}>
      <label>分类名称<input value={name} maxLength={80} onChange={event => setName(event.target.value)} placeholder="例如：Go" required /></label>
      <label>上级分类<select value={parentId} onChange={event => setParentId(event.target.value)}><option value="">无（一级分类）</option>{paths.filter(path => {
        const category = byId.get(path.id)!;
        return category.id !== editingId && (!editingId || !isDescendantOf(category, editingId));
      }).map(path => <option key={path.id} value={path.id}>{path.path}</option>)}</select></label>
      <button type="submit" disabled={busy}>{saving ? "保存中…" : editingId ? "保存修改" : "新增分类"}</button>
      {editingId && <button type="button" disabled={busy} onClick={resetForm}>取消编辑</button>}
    </form>
    {message && <p role="status">{message}</p>}
    <div className="category-manager-list">{paths.map(({ id, path }) => {
      const category = byId.get(id)!;
      if (category.user_id !== userId) return null;
      return <div key={id}>
        <span title={path}>{path}</span>
        <button type="button" disabled={busy} onClick={() => {
          setEditingId(id);
          setName(category.name);
          setParentId(category.parent_id || "");
          setMessage("");
        }}>编辑</button>
        <button type="button" className="category-delete" disabled={busy} aria-label={`删除分类${path}`} onClick={() => void deleteCategory(category, path)}>
          {deletingId === id ? "删除中…" : "删除"}
        </button>
      </div>;
    })}</div>
  </section>;
}
