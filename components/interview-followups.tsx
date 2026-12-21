"use client";

import { memo, useEffect, useRef, useState } from "react";
import { InlineText } from "@/components/markdown-content";
import type { KnowledgePoint } from "@/lib/types";

export const InterviewFollowups = memo(function InterviewFollowups({ point, canGenerate, onGenerate }: {
  point: KnowledgePoint;
  canGenerate: boolean;
  onGenerate: (point: KnowledgePoint, question: string) => Promise<string | null>;
}) {
  const [openQuestion, setOpenQuestion] = useState<string | null>(null);
  const [generating, setGenerating] = useState<Set<string>>(() => new Set());
  const generatingRef = useRef(new Set<string>());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const root = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!openQuestion) return;
    function close(event: PointerEvent) {
      if (!root.current?.querySelector(".answer-open .interview-answer-wrap")?.contains(event.target as Node)) setOpenQuestion(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenQuestion(null);
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [openQuestion]);

  return <ul ref={root} className="interview-followup-list">{point.interview_questions.map((question, index) => {
    const answer = point.interview_question_answers?.[question];
    const expanded = openQuestion === question;
    return <li key={`${question}-${index}`} className={`interview-followup-item ${expanded ? "answer-open" : ""}`}>
      {answer ? <span className="interview-answer-wrap"><button type="button" className="interview-question-answer" aria-expanded={expanded} aria-label={`${question}，查看简答`} onClick={() => setOpenQuestion(expanded ? null : question)}><InlineText text={question} /><span className="interview-answer-mark" aria-hidden="true"> ⓘ</span></button><span role="tooltip" className="interview-answer-tooltip"><InlineText text={answer} /></span></span> : <span><InlineText text={question} /></span>}
      {canGenerate && !answer && <button type="button" className="interview-generate-answer" disabled={generating.has(question)} onClick={async () => {
        if (generatingRef.current.has(question)) return;
        generatingRef.current.add(question);
        setGenerating(new Set(generatingRef.current));
        setErrors(current => ({ ...current, [question]: "" }));
        try {
          const result = await onGenerate(point, question);
          if (result) setOpenQuestion(question);
          else setErrors(current => ({ ...current, [question]: `「${question}」生成失败，请重试` }));
        } catch {
          setErrors(current => ({ ...current, [question]: `「${question}」生成失败，请重试` }));
        } finally {
          generatingRef.current.delete(question);
          setGenerating(new Set(generatingRef.current));
        }
      }}>{generating.has(question) ? "生成中…" : "生成"}</button>}
      {errors[question] && <span className="interview-answer-error" role="alert">{errors[question]}</span>}
    </li>;
  })}</ul>;
});
