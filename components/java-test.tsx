"use client";

import { useEffect, useState } from "react";
import { localStorageSafe } from "@/lib/browser-storage";
import Link from "next/link";
import {recordStudy} from "./study-visit";
import { topics } from "@/lib/java-topics";

const sample = {
  ...topics.find(topic => topic.slug === "collections")!,
  question: "用用户对象做 HashMap 的键，改了昵称后为什么可能查不到值？",
  choices: ["修改昵称会删除条目", "昵称参与了哈希计算", "HashMap 会定期清空"],
  correct: 1,
  explanation: "如果昵称参与 hashCode()，改名后查找可能走到另一个桶。用不变的用户 ID 作键更稳妥。",
};

const progressKey = "java-quiz:v1";

export function JavaTest({ preview = false }: { preview?: boolean }) {
  const [round, setRound] = useState(topics);
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<number | null>(null);
  const [misses, setMisses] = useState<typeof topics>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (preview) return;
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(localStorageSafe.getItem(progressKey) || "null");
        if (!saved || !Array.isArray(saved.round) || !Array.isArray(saved.misses)) return;
        const restored = topics.filter(t => saved.round.includes(t.slug));
        if (!restored.length || restored.length !== saved.round.length ||
          !Number.isInteger(saved.index) || saved.index < 0 || saved.index > restored.length) return;
        setRound(restored);
        setIndex(saved.index);
        setMisses(restored.slice(0, saved.index).filter(t => saved.misses.includes(t.slug)));
        if (Number.isInteger(saved.choice) && restored[saved.index]?.choices[saved.choice]) setChoice(saved.choice);
      } catch {
        localStorageSafe.removeItem(progressKey);
      } finally {
        setReady(true);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [preview]);
  useEffect(() => {
    if (ready && !preview) localStorageSafe.setItem(progressKey, JSON.stringify({
      round: round.map(t => t.slug), index, choice, misses: misses.map(t => t.slug),
    }));
  }, [ready, preview, round, index, choice, misses]);
  const current = preview ? sample : round[index];
  function restart(weakOnly: boolean) {
    setRound(weakOnly ? misses : topics);
    setIndex(0);
    setChoice(null);
    setMisses([]);
  }
  if (!preview && !ready) return <p role="status">正在恢复自测进度…</p>;
  return (
    <div className="im-paper" id="test" tabIndex={-1} aria-live="polite">
      {current ? (
        <>
          <div className="im-test-meta">
            <strong>{current.title}</strong>
            <span>
              {preview ? "试答一题 · 不计分" : `第 ${index + 1} / ${round.length} 题`}
            </span>
          </div>
          {!preview && <progress value={index + 1} max={round.length} aria-label="自测进度" />}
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
              {preview ? (
                <>
                  <p>
                    <strong>面试追问　</strong>
                    <Link href={"/java/" + current.slug} target="_blank" rel="noopener" prefetch={false}>
                      <u>{current.followup}</u> ↗
                    </Link>
                  </p>
                  <Link className="im-btn" href="/quiz">开始 {topics.length} 题自测 →</Link>
                </>
              ) : (
                <button
                  className="im-btn"
                  onClick={() => {
                    if (choice !== current.correct) setMisses([...misses, current]);
                    setChoice(null);
                    if (index + 1 === topics.length) void recordStudy(true);
                    setIndex(index + 1);
                  }}
                >
                  {index + 1 === round.length ? "查看结果" : "下一题"}
                </button>
              )}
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
          {misses.map(t => (
            <div className="im-bank-meta" key={t.slug}>
              <Link href={"/java/" + t.slug} target="_blank">{t.title} ↗</Link>
              <Link href={"/questions?topic=" + t.slug}>选题练习</Link>
              <Link href={"/practice?tab=train&topic=" + t.slug}>AI 作答</Link>
            </div>
          ))}
          <div className="im-actions">
            {!!misses.length && (
              <button className="im-btn" onClick={() => restart(true)}>
                重练错题
              </button>
            )}
            <button className="im-outline" onClick={() => restart(false)}>
              重新自测
            </button>
            <Link href={misses.length ? "/practice?tab=train&topic=" + misses[0].slug : "/practice"}>
              {misses.length ? "先练" + misses[0].title : "去练习作答"}
            </Link>
          </div>
          <small>本轮进度保存在当前浏览器，清除站点数据后会丢失。AI 作答中的遗漏会安排到期复习。</small>
          <Link href="/practice?tab=due">查看到期复习</Link>
        </>
      )}
    </div>
  );
}
