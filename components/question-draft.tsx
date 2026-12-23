"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { sessionStorageSafe } from "@/lib/browser-storage";

export function QuestionDraft({ id, topic }: { id: string; topic: string }) {
  const router = useRouter();
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState(false);
  const href = "/practice?tab=train&topic=" + topic + "&question=" + id;
  function start() {
    const key = "training-draft:" + id;
    if (answer.trim()) {
      sessionStorageSafe.setItem(key, answer);
      if (sessionStorageSafe.getItem(key) !== answer) {
        setError(true);
        return;
      }
    } else {
      sessionStorageSafe.removeItem(key);
    }
    router.push(href);
  }
  return (
    <>
      <label>试着用自己的话回答
        <textarea rows={6} maxLength={2000} placeholder="先说结论，再讲原因、例子和取舍…" value={answer}
          onChange={e => setAnswer(e.target.value)} />
      </label>
      <small>草稿仅在当前标签页临时保存。登录后确认提交才会消耗点评次数，请勿填写隐私或公司机密。</small>
      <div className="im-actions"><button className="im-btn" onClick={start}>进入 AI 训练</button></div>
      {error && <p role="alert">浏览器无法保存草稿，请先复制回答，再<a href={href}>进入训练</a>。</p>}
    </>
  );
}
