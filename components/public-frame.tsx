import Link from "next/link";
import type { ReactNode } from "react";
import "./public.css";

export function PublicFrame({ children }: { children: ReactNode }) {
  return (
    <div className="im-public">
      <header>
        <nav>
          <Link className="im-logo" href="/">
            <svg width="37" height="37" viewBox="0 0 40 40" aria-hidden="true">
              <rect width="40" height="40" rx="12" fill="#324fde" />
              <path d="M9 12h22v13H20l-6 5v-5H9Z" fill="white" />
              <path fill="none" stroke="#324fde" strokeWidth="2.7" d="m15 17 4 4 7-7" />
            </svg>
            Interview Master
          </Link>
          <div className="im-links">
            <Link href="/questions">面试题库</Link>
            <Link href="/quiz">免费自测</Link>
            <Link href="/practice">AI 训练</Link>
            <Link href="/practice?tab=due">我的复习</Link>
          </div>
          <Link className="im-login" href="/workspace">
            登录 / 工作台
          </Link>
        </nav>
      </header>
      <main>{children}</main>
      <footer>
        <Link href="/#library">免费专题</Link>
        <Link href="/practice?tab=pass">会员中心</Link>
        <Link href="/terms">用户协议</Link><Link href="/privacy">隐私政策</Link>
        <Link href="/practice?tab=pilot">参加 Java 求职内测</Link>
      </footer>
    </div>
  );
}
