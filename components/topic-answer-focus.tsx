import { InlineText } from "@/components/markdown-content";

export function TopicAnswerFocus({ answer, summary }: { answer: string | null; summary: string | null }) {
  if (!answer) return summary ? <p><InlineText text={summary} /></p> : null;
  return <section className="topic-answer-focus" aria-label="专题回答重点">
    <strong>回答重点</strong>
    <p><InlineText text={answer} /></p>
    {summary && summary.trim() !== answer.trim() && <details className="topic-abstract">
      <summary>专题简介</summary>
      <p><InlineText text={summary} /></p>
    </details>}
  </section>;
}
