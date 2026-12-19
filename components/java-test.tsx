"use client";

import { useState } from "react";
import Link from "next/link";
import {recordStudy} from "./study-visit";
import { topics } from "@/lib/java-topics";

export function JavaTest({ showFollowup = false }: { showFollowup?: boolean }) {
  const [round, setRound] = useState(topics);
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [misses, setMisses] = useState<typeof topics>([]);
  const current = round[index];
  function restart(weakOnly: boolean) {
    setRound(weakOnly ? misses : topics);
    setIndex(0);
    setChoice(null);
    setMisses([]);
  }
  return (
    <div className="im-paper" id="test" tabIndex={-1} aria-live="polite">
      {current ? (
        <>
          <div className="im-test-meta">
            <strong>{current.title}</strong>
            <span>
              第 {index + 1} / {round.length} 题
            </span>
          </div>
          <progress value={index + 1} max={round.length} aria-label="自测进度" />
          <h2>{current.question}</h2>
          <div className="im-options">
            {current.choices.map((label, i) => (
              <button
                key={label}
                disabled={choice !== null}
                onClick={() => setChoice(i)}
                className={
                  choice === null ? "" : i === current.correct ? "correct" : i === choice ? "wrong" : ""
                }
              >
                <span>{String.fromCharCode(65 + i)}</span>
                {label}
              </button>
            ))}
          </div>
          {choice === null ? (
            <small>选择一个答案，查看解析</small>
          ) : (
            <>
              <p>
                <strong>
                  {choice === current.correct
                    ? "答对了。"
                    : "正确答案是 " + String.fromCharCode(65 + current.correct) + "。"}
                </strong>
                {current.explanation}
              </p>
              {showFollowup && (
                <p>
                  <strong>面试追问　</strong>
                  <Link href={"/java/" + current.slug} target="_blank" rel="noopener" prefetch={false}>
                    <u>{current.followup}</u> ↗
                  </Link>
                </p>
              )}
              <button
                className="im-btn"
                onClick={() => {
                  if (choice !== current.correct) setMisses([...misses, current]);
                  setChoice(null);
                  if(index+1===topics.length) void recordStudy(true);
                  setIndex(index + 1);
                }}
              >
                {index + 1 === round.length ? "查看结果" : "下一题"}
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <h2>
            本轮答对 {round.length - misses.length} / {round.length} 题
          </h2>
          <p>
            {misses.length
              ? "建议先复习这些专题，点击查看讲解。"
              : "本轮全部答对！试试用自己的话讲解技术细节。"}
          </p>
          <div className="im-actions">
            {misses.map((t) => (
              <Link key={t.slug} href={"/java/" + t.slug} target="_blank">
                {t.title} ↗
              </Link>
            ))}
          </div>
          <div className="im-actions">
            {!!misses.length && (
              <button className="im-btn" onClick={() => restart(true)}>
                重练错题
              </button>
            )}
            <button className="im-outline" onClick={() => restart(false)}>
              重新自测
            </button>
            <Link href="/practice">去练习作答</Link>
          </div>
          <small>结果仅反映本轮选择题表现，刷新页面后清空。</small>
        </>
      )}
    </div>
  );
}
