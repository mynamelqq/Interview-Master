import Link from "next/link";
import { redirect } from "next/navigation";
import { JavaTest } from "@/components/java-test";
import { PublicFrame } from "@/components/public-frame";
import { topics } from "@/lib/java-topics";

export const metadata = {
  title: "Java 后端面试自测与 AI 作答训练 | Interview Master",
  description: "免费练习 Java 核心专题，读懂代码场景，发现回答中的遗漏，定时重练薄弱题。",
  robots: { index: true, follow: true },
};

export default async function Home({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  if (mode === "cards" || mode === "continue") redirect("/workspace?mode=" + mode);
  return (
    <PublicFrame>
      <section className="im-hero">
        <div className="im-intro">
          <a className="im-beta" href="#library"><strong>{topics.length} 个免费专题 · 从 Java 集合到系统设计 ↓</strong></a>
          <h1>
            Java 后端面试，
            <br />
            这题你怎么答？
          </h1>
          <p>先用 {topics.length} 道题找出薄弱点。每个专题都有场景示例、面试追问和参考回答。</p>
          <div className="im-actions">
            <Link className="im-btn" href="/quiz">
              免费自测 <span>→</span>
            </Link>
            <Link className="im-outline" href="/practice">
              AI 作答训练
            </Link>
          </div>
          <small>自测免登录，结果仅保留在当前页面。</small>
        </div>
        <div className="im-notebook">
          <JavaTest showFollowup />
        </div>
      </section>
      <aside className="im-entry">
        <Link href="/practice?tab=due">
          <strong>薄弱题复习</strong>
          <small>回看点评，重练到期的题目</small>
        </Link>
        <Link href="/practice?tab=pass">
          <strong>兑换会员与开售提醒</strong>
          <small>查看免费额度和 30 天体验权益</small>
        </Link>
        <Link href="/practice?tab=pilot">
          <strong>参加内测</strong>
          <small>提交建议，随时退出</small>
        </Link>
      </aside>
      <section id="library" className="im-library">
        <h2>Java 后端核心专题</h2>
        <p>选一道题，看看实际场景里怎么用，也可以沿着原始资料深入阅读。</p>
        <div>
          {topics.map((t, i) => (
            <Link href={"/java/" + t.slug} key={t.slug}>
              <b aria-hidden="true">{["{ }", "||", "VM", "@", "SQL", "R", "K", "//", "↻", "◇"][i]}</b>
              <div>
                <strong>{t.title}</strong>
                <p>{t.question}</p>
              </div>
              <span>↗</span>
            </Link>
          ))}
        </div>
      </section>
      <section className="im-method">
        <div>
          <h2>点评会看什么？</h2>
          <p>
            以并发计数为例，先解释为什么会丢失更新，再说明怎样修复。每道训练题由管理员核对两项评分依据后发布。
          </p>
          <Link href="/java/threads">阅读并发专题和原始资料 ↗</Link>
        </div>
        <div>
          <strong>示例回答</strong>
          <p>“两个线程可能同时读到 41，最后都写回 42。”</p>
          <strong>已答到 · 更新丢失的原因</strong>
          <p>再补一步：如果只需对单个计数器做原子递增，可以使用 AtomicInteger。</p>
          <small>示例仅作演示。AI 判断可能有误，点评结果不能预测面试表现。</small>
        </div>
      </section>
      <section className="im-article">
        <h2>开始前常见问题</h2>
        <details>
          <summary>哪些内容免费？</summary>
          <p>
            自测和 10 个专题可直接阅读。文字训练开放后，免费账号每天有 3 次点评。冲刺卡计划价 39
            元，内测阶段暂不收款。
          </p>
        </details>
        <details>
          <summary>我的回答会被如何使用？</summary>
          <p>文字回答会发送给 AI 服务，训练记录保存点评和其中的摘录。请不要填写个人隐私、公司代码或密钥。</p>
        </details>
        <details>
          <summary>如何反馈题目错误？</summary>
          <p>
            在<Link href="/practice?tab=pilot">内测报名页</Link>
            加入后，可留下题目和修改建议。退出时会删除报名与反馈记录。
          </p>
        </details>
      </section>
    </PublicFrame>
  );
}
