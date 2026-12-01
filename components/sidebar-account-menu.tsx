"use client";

import { useEffect, useRef, useState } from "react";
import { AppearancePicker } from "@/components/appearance-settings";

export function SidebarAccountMenu({ name, isAdmin, offline, onProfile, onSignOut }: { name: string; isAdmin: boolean; offline: boolean; onProfile: () => void; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return <div className="sidebar-bottom" ref={rootRef}>
    <button type="button" className="sidebar-account" aria-label="账户菜单" aria-expanded={open} aria-controls="sidebar-account-menu" onClick={() => setOpen(value => !value)}><span className="profile-dot" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span><span className="profile-text"><strong>{name}</strong>{isAdmin ? <small className={`sidebar-admin-status ${offline ? "is-offline" : "is-online"}`} role="status"><span className="sidebar-status-dot" aria-hidden="true" />管理员 · {offline ? "离线" : "在线"}</small> : <small>个人知识库</small>}</span><span className="sidebar-account-chevron" aria-hidden="true">⌃</span></button>
    {open && <div id="sidebar-account-menu" className="sidebar-account-popover"><div className="sidebar-account-menu-title">账户设置</div><button type="button" onClick={() => { setOpen(false); onProfile(); }}>个人信息与学习数据 <span aria-hidden="true">→</span></button><div className="sidebar-account-theme"><strong>外观主题</strong><AppearancePicker /></div><button type="button" className="sidebar-menu-signout" onClick={() => { setOpen(false); onSignOut(); }}>退出登录</button></div>}
  </div>;
}
