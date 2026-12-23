import Link from "next/link";
import { redirect } from "next/navigation";
import { JavaTest } from "@/components/java-test";
import { PublicFrame } from "@/components/public-frame";
import { topics } from "@/lib/java-topics";
import { publicQuestions } from "@/lib/public-questions";

export const metadata = {
  title: "Java 后端面试自测与 AI 作答训练 | Interview Master",
  description: "免费练习 Java 核心专题，读懂代码场景，发现回答中的遗漏，定时重练薄弱题。",
  robots: { index: true, follow: true },
};

export default async function Home({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  if (mode === "cards" || mode === "continue") redirect("/workspace?mode=" + mode);
  const questions = await publicQuestions();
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
          <p>先用 {topics.length} 道自测题找出薄弱点，再用开发场景练习表达。AI 会指出你遗漏的要点，安排下次复习。</p>
          <div className="im-actions">
            <Link className="im-btn" href="/questions">浏览题库{questions?.length ? " · " + questions.length + " 题" : ""}</Link>
            <Link className="im-outline" href="/quiz">免费自测</Link>
          </div>
          <small>浏览和自测免登录，提交点评需登录。<a href="#feedback"><u>看 AI 点评示例</u></a></small>
        </div>
        <div className="im-notebook">
          <JavaTest preview />
        </div>
      </section>
      {!!questions?.length && <section className="im-article im-bank">
        <div className="im-bank-meta"><h2>精选场景题</h2><Link href="/questions">全部 {questions.length} 题 →</Link></div>
        {topics.flatMap(t => {
          const q = questions.find(item => item.topic === t.slug);
          return q ? [<Link key={q.id} className="im-question" href={"/questions/" + q.id}>
            <span>{t.title}</span><strong>{q.question}</strong><b aria-hidden="true">›</b>
          </Link>] : [];
        }).slice(0, 3)}
      </section>}
      <section id="library" className="im-library">
        <h2>Java 后端核心专题</h2>
        <p>点开任一题，免费查看场景示例、面试追问、参考回答和原始资料。</p>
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
      <section className="im-method" id="feedback">
        <div>
          <h2>AI 点评示例</h2>
          <p>用 volatile 修饰 count，为什么两个线程执行 count++ 仍可能丢失更新？你会怎么改？</p>
          <Link href="/practice?tab=train&topic=threads">练习并发专题 · 需登录 →</Link>
        </div>
        <div>
          <strong>示例回答</strong>
          <p>“两个线程可能同时读到 41，最后都写回 42。”</p>
          <strong>说清了原因，还缺一个解决方案</strong>
          <p>你用 41 变成 42 解释了两次递增为什么只生效一次。再补一句，单个计数器可以用 AtomicInteger 的 incrementAndGet() 完成原子递增。</p>
          <small>示例仅作演示。AI 判断可能有误，点评结果不能预测面试表现。</small>
        </div>
      </section>
      <aside className="im-entry">
        <Link href="/practice?tab=due">
          <strong>薄弱题复习</strong>
          <small>回看点评，重练到期的题目</small>
        </Link>
        <Link href="/practice?tab=pass">
          <strong>会员权益与兑换</strong>
          <small>查看免费额度和 30 天体验权益</small>
        </Link>
        <Link href="/practice?tab=pilot">
          <strong>参加内测</strong>
          <small>提交建议，随时退出</small>
        </Link>
      </aside>
      <section className="im-article">
        <h2>开始前常见问题</h2>
        <details>
          <summary>哪些内容免费？</summary>
          <p>
            题库、自测和 {topics.length} 个专题可直接浏览。文字训练开放后，免费账号每天有 3 次点评。冲刺卡计划价 39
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
