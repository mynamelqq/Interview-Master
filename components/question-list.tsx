"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { topics } from "@/lib/java-topics";

type Question = { id: string; topic: string; question: string };

export function QuestionList({ questions }: { questions: Question[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const query = params.get("q") ?? "";
  const topic = params.get("topic") ?? "";
  const titles = new Map(topics.map(t => [t.slug, t.title]));
  const results = questions.filter(item => (!topic || item.topic === topic) &&
    (item.question + titles.get(item.topic)).toLowerCase().includes(query.trim().toLowerCase()));
  function change(key: string, value: string) {
    const next = new URLSearchParams(location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    window.history.replaceState(null, "", "/questions" + (next.size ? "?" + next : ""));
  }
  return (
    <>
      <div className="im-filters">
        <input type="search" aria-label="搜索题库" placeholder="搜索题目或知识点，如 HashMap" value={query}
          onChange={e => change("q", e.target.value)} />
        <select aria-label="筛选专题" value={topic} onChange={e => change("topic", e.target.value)}>
          <option value="">全部专题（{questions.length}）</option>
          {topics.map(t => <option key={t.slug} value={t.slug}>
            {t.title}（{questions.filter(q => q.topic === t.slug).length}）
          </option>)}
        </select>
      </div>
      <div className="im-bank-meta">
        <span role="status">共 {results.length} 道题</span>
        {!!results.length && <button onClick={() => router.push("/questions/" + results[Math.floor(Math.random() * results.length)].id)}>随机一题</button>}
        {(topic || query) && <button onClick={() => window.history.replaceState(null, "", "/questions")}>清空筛选</button>}
      </div>
      {!results.length && <p>没有匹配的题目，试试更短的关键词或切换专题。</p>}
      {results.map(q => (
        <Link className="im-question" prefetch={false} key={q.id} href={"/questions/" + q.id}>
          <span>{titles.get(q.topic)}</span><strong>{q.question}</strong><b aria-hidden="true">›</b>
        </Link>
      ))}
    </>
  );
}
