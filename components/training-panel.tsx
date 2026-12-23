"use client";

import { MemberCenter } from "./member-center";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getBrowserClient } from "@/lib/supabase";
import { sessionStorageSafe } from "@/lib/browser-storage";
import { topics } from "@/lib/java-topics";
import { practiceQueue, type Exercise, type TrainingState } from "@/lib/training";

const sections = {
  train: "文字作答",
  due: "薄弱题复习",
  pass: "会员中心",
  manage: "会员管理",
  pilot: "内测报名",
  review: "题目审核",
};
const date = (value: string) => new Date(value).toLocaleString("zh-CN", { hour12: false });
const title = (slug: string) => topics.find((t) => t.slug === slug)?.title;

function GradingStatus({ saved }: { saved: boolean }) {
  const [seconds, setSeconds] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    card.current?.scrollIntoView({ block: "nearest" });
    const start = performance.now();
    const timer = window.setInterval(() => {
      setSeconds(Math.floor((performance.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="im-grading" ref={card}>
      <div className="im-grading-head">
        <strong role="status">{saved ? "点评已保存，正在读取结果" : "正在等待 AI 点评"}</strong>
        <span role="timer">已等待 {seconds} 秒</span>
      </div>
      <small>
        {saved ? "无需再次提交，结果会显示在这里。" : seconds >= 30
          ? "这次等待稍长，仍在等待服务返回。请保持页面打开，无需重复提交。"
          : "点评可能需要约 30 秒。请保持页面打开，完成后会在这里显示要点和追问。"}
      </small>
    </div>
  );
}

async function send(action: string, values: object = {}) {
  const token = (await getBrowserClient()?.auth.getSession())?.data.session?.access_token;
  if (!token) return null;
  const response = await fetch("/api/training", {
    method: "POST",
    signal: action === "answer" ? AbortSignal.timeout(70000) : action === "load" ? AbortSignal.timeout(25000) : undefined,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ action, ...values }),
  });
  if (response.status === 401) return null;
  const result = await response.json().catch(() => null);
  if (!result) throw new Error("训练接口未返回有效数据（" + response.status + "），请重试");
  if (!response.ok) throw new Error(result.error || "请求失败");
  return result;
}

export function TrainingPanel({ tab, topic, question }: { tab?: string; topic?: string; question?: string }) {
  const selected = tab && Object.hasOwn(sections, tab) ? (tab as keyof typeof sections) : "train";
  const [data, setData] = useState<TrainingState | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [grading, setGrading] = useState<"waiting" | "saved" | null>(null);
  const [pendingResult, setPendingResult] = useState("");
  const [experience, setExperience] = useState("1～3 年");
  const [filter, setFilter] = useState(topics.some((t) => t.slug === topic) ? topic : "");
  const [chosen, setChosen] = useState(selected === "train" ? question || "" : "");
  const [submitted, setSubmitted] = useState("");
  const [batch, setBatch] = useState<string[] | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    let live = true;
    const reload = () =>
      send("load", { tab: selected })
        .then((result) => {
          if (live) {
            setData(result);
            setNow(Date.now());
          }
        })
        .catch((cause) => {
          if (live) setError(cause instanceof Error && !(cause instanceof TypeError)
            ? cause.message : "未能连接训练服务，请检查网络后重试。");
        });
    const { data: listener } =
      getBrowserClient()?.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") window.location.reload();
      }) ?? {};
    void reload();
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => {
      live = false;
      clearInterval(timer);
      listener?.subscription.unsubscribe();
    };
  }, [selected]);
  async function act(action: string, values: object = {}) {
    if (busy) return;
    const answerId = action === "answer" && "id" in values && typeof values.id === "string" ? values.id : "";
    if (answerId) setGrading("waiting");
    let savedId = pendingResult;
    setBatch(null);
    setBusy(true);
    setError("");
    try {
      const result = await send(action, action === "load" ? { tab: selected } : values);
      if (!result) {
        setData(null);
        return;
      }
      if (action === "checkout") {
        window.location.assign(result.url);
        return;
      }
      if (answerId) {
        sessionStorageSafe.removeItem("training-draft:" + answerId);
        savedId = answerId;
        setPendingResult(answerId);
        setGrading("saved");
      }
      const next: TrainingState | null = action === "load" ? result : await send("load", { tab: selected });
      if (savedId && next && !next.questions.some(q => q.id === savedId && q.feedback)) {
        throw new Error("暂时无法读取最新点评");
      }
      setData(next);
      if (savedId && next) {
        setSubmitted(savedId);
        setChosen(savedId);
        setPendingResult("");
      }
      setNow(Date.now());
      if (action === "review") setChosen("");
    } catch (e) {
      setError(savedId ? "点评已保存，暂时无法读取结果。请重新加载，无需再次提交。"
        : answerId && (e instanceof TypeError || (e instanceof Error && e.name === "TimeoutError"))
          ? "未能确认点评结果。请先重新加载，检查最近一次点评。"
        : e instanceof Error ? e.message : "请求失败，请稍后重试");
    } finally {
      setGrading(null);
      setBusy(false);
    }
  }
  const review = selected === "review" && data?.admin;
  const published = data?.questions.filter((q) => q.approved) ?? [];
  const due = practiceQueue(published, now);
  const recent = published.find((q) => q.id === submitted);
  const pool = review
    ? data.questions
    : selected === "due"
      ? recent && !due.includes(recent)
        ? [recent, ...due]
        : due
      : published;
  const list = pool.filter((q) => !filter || q.topic === filter);
  const pending = review ? list.filter(q => q.approved === undefined) : [];
  const current =
    list.find((q) => q.id === chosen) ??
    list.find((q) => (review ? q.approved === undefined : !q.feedback)) ??
    list[0];
  const back = "/practice?tab=" + selected + (filter ? "&topic=" + filter : "") +
    (selected === "train" && chosen ? "&question=" + chosen : "");
  return (
    <article className="im-article">
      <h1>Java 面试训练</h1>
      <div className="im-tabs">
        {Object.entries(sections).map(([id, label]) =>
          (id === "review" || id === "manage") && !data?.admin ? null : (
            <Link key={id} href={"/practice?tab=" + id} aria-current={id === selected ? "page" : undefined}>
              {label}
              {id === "due" && due.length ? " (" + due.length + ")" : ""}
            </Link>
          ),
        )}
      </div>
      {selected === "pilot" && (
        <>
          <h2>最近在准备 Java 后端面试？</h2>
          <p>
            邀请正在校招或准备跳槽的同学完成一次免费自测，体验文字作答，并反馈一处最想改进的地方。无需付费，无需提交简历。
          </p>
          <p>
            报名后，我们会保存你的账号
            ID、工作年限区间、报名时间及你主动提交的意见，仅用于本次内测。退出内测会同步删除报名记录与意见。
          </p>
        </>
      )}
      {selected === "pass" && (
        <>
          <h2>30 天文字点评冲刺卡 · {data?.payment === "live" ? "售价" : "计划价"} ¥39</h2>
          <p>
            免费账户每天有 3 次点评，按北京时间零点重置。冲刺卡每期共 300
            次，替代每日免费额度，到期恢复免费版。已有会员按期顺延，未用次数不结转，不自动续费。
          </p>
          <p>{data?.payment === "live" ? "已开放购买。" : "目前仅限内测赠送或激活码兑换，暂不收款。"}</p>
        </>
      )}
      {(error || data?.warning) && (
        <p role="alert">
          {error || data?.warning}{" "}
          <button className="im-outline" disabled={busy} onClick={() => void act("load")}>
            {busy ? "正在加载…" : "重新加载"}
          </button>{" "}
          <Link href="/quiz">免费自测</Link>
        </p>
      )}
      {data === undefined ? (
        !error && <p>正在加载…</p>
      ) : !data ? (
        <>
          {(selected === "train" || selected === "due") && (
            <p>{selected === "due" ? "登录查看 AI 点评和到期的薄弱题。自测错题可在本机免费自测中继续练习。" :
              "登录后继续作答，查看 AI 点评和到期的薄弱题。也可以先浏览公开题库。"}</p>
          )}
          <div className="im-actions">
            <Link className="im-btn" href={"/workspace?back=" + encodeURIComponent(back)}>
              登录或注册{selected === "pilot" ? "后报名" : ""}
            </Link>
            <Link href="/questions">浏览题库</Link>
            <Link href="/quiz">免费自测</Link>
          </div>
        </>
      ) : selected === "due" && data.historyUnavailable ? (
        <p>复习列表暂时无法显示，可以先<Link href="/questions">浏览训练题</Link>。</p>
      ) : selected === "pilot" ? (
        data.joined ? (
          <>
            <p role="status">已报名。可以开始自测和训练了。</p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void act("feedback", { feedback: new FormData(event.currentTarget).get("feedback") });
              }}
            >
              <label>
                最想改进的地方（可选）
                <textarea
                  name="feedback"
                  key={data.pilotFeedback}
                  defaultValue={data.pilotFeedback ?? ""}
                  rows={3}
                  required
                  maxLength={800}
                  placeholder="请勿填写个人信息或公司机密"
                />
              </label>
              <button disabled={busy} className="im-outline">
                {data.pilotFeedback ? "更新反馈" : "提交反馈"}
              </button>
              {data.pilotFeedback && <small role="status">反馈已保存</small>}
            </form>
            <div className="im-actions">
              <Link href="/quiz">开始自测</Link>
              <button className="im-outline" disabled={busy} onClick={() => act("leave")}>
                退出内测
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act("join", { experience });
            }}
          >
            <label>
              工作年限
              <select value={experience} onChange={(e) => setExperience(e.target.value)}>
                {["校招", "1～3 年", "3～5 年", "5 年以上"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <button className="im-btn" disabled={busy}>
              同意并报名
            </button>
          </form>
        )
      ) : selected === "manage" && data.admin ? (
        <MemberCenter manage live={data.payment === "live"} notify={() => act("launch")} />
      ) : selected === "pass" ? (
        <>
          <p>
            已开放 {published.length} 道题。{!data.available && "文字点评暂未就绪，建议开放后再兑换。"}
          </p>
          <MemberCenter manage={false} live={data.payment === "live"} notify={() => act("launch")} />
          {data.payment ? (
            <button
              className="im-btn"
              disabled={busy}
              onClick={() => act("checkout", { mobile: window.matchMedia("(max-width: 760px)").matches })}
            >
              {data.payment === "sandbox" ? "沙箱测试 · " : ""}支付宝支付 ¥39
            </button>
          ) : null}
          {(data.payment || data.orders.length > 0) && (
            <>
              <h2>最近订单</h2>
              <button className="im-outline" disabled={busy} onClick={() => act("load")}>
                刷新订单
              </button>
              {!data.orders.length && <p>暂无订单</p>}
              {data.orders.map((o) => (
                <p key={o.id}>
                  {o.revoked_at
                    ? "已关闭"
                    : o.starts_at && o.ends_at
                      ? date(o.starts_at) + " 至 " + date(o.ends_at)
                      : "未确认付款"}
                  <br />
                  <small>{o.id}</small>
                  {o.starts_at &&
                    !o.revoked_at &&
                    (o.refund_requested_at ? (
                      <small>已申请退款，等待人工处理</small>
                    ) : (
                      <button
                        className="im-outline"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm("确认申请退款？提交后由管理员人工核对。"))
                            void act("refund", { id: o.id });
                        }}
                      >
                        申请退款
                      </button>
                    ))}
                </p>
              ))}
            </>
          )}
        </>
      ) : (
        <>
          {review ? (
            <p>
              已通过 {published.length} / {data.questions.length}
              。请核对题干、适用条件和两项评分依据，逐题决定是否发布。
            </p>
          ) : (
            <p>
              {data.available && data.balance
                ? "剩余 " +
                  data.balance.remaining +
                  " 次点评，" +
                  (data.balance.expires ? "本期至 " + date(data.balance.expires) : "每日免费 3 次") +
                  "。"
                : data.warning ? "当前只能浏览题目。" : "文字点评暂未开放。"}{" "}
              {selected === "due"
                ? "按到期时间排序，补齐两项要点后移出复习。"
                : "遗漏两项 6 小时后复习，遗漏一项 1 天后复习。"}
            </p>
          )}
          <label>
            选择专题
            <select
              disabled={busy || !!pendingResult}
              value={filter}
              onChange={(e) => {
                setBatch(null);
                setFilter(e.target.value);
                setChosen("");
                setSubmitted("");
              }}
            >
              <option value="">全部专题</option>
              {topics.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {t.title}（{pool.filter((q) => q.topic === t.slug).length}）
                </option>
              ))}
            </select>
          </label>
          {pending.length > 0 && (
            <div className="im-actions">
              {batch ? (
                <>
                  <button className="im-btn" disabled={busy} onClick={() => act("publishPending", { versions: batch })}>
                    确认向所有用户发布 {batch.length} 道题
                  </button>
                  <button className="im-outline" disabled={busy} onClick={() => setBatch(null)}>取消</button>
                </>
              ) : (
                <button className="im-outline" disabled={busy} onClick={() => setBatch(pending.map(q => q.version))}>
                  批量发布当前范围的 {pending.length} 道待审核题
                </button>
              )}
            </div>
          )}
          {chosen && selected === "train" && current?.id !== chosen ? (
            <p>这道题已下架或不属于当前专题。<Link href="/questions">重新选题</Link></p>
          ) : current ? (
            <>
              <label>
                选择题目
                <select
                  disabled={busy || !!pendingResult}
                  value={current.id}
                  onChange={(e) => {
                    setChosen(e.target.value);
                    setSubmitted("");
                  }}
                >
                  {list.map((q) => (
                    <option value={q.id} key={q.id}>
                      {review
                        ? q.approved === undefined
                          ? "待审核"
                          : q.approved
                            ? "已发布"
                            : "已退回"
                        : q.feedback
                          ? "已练"
                          : "未练"}{" "}
                      · {q.question}
                    </option>
                  ))}
                </select>
              </label>
              {submitted === current.id && !grading && !pendingResult && (
                <p role="status">
                  本次点评已保存。
                  {selected === "due" && (
                    <button
                      className="im-outline"
                      onClick={() => {
                        setSubmitted("");
                        setChosen("");
                      }}
                    >
                      返回到期列表
                    </button>
                  )}
                </p>
              )}
              <ExercisePanel
                key={current.id + selected}
                item={current}
                grading={grading}
                pendingResult={!!pendingResult}
                busy={busy}
                review={!!review}
                act={act}
                enabled={data.available && !!data.balance?.remaining}
              />
            </>
          ) : (
            <p>
              {selected === "due" ? "当前没有到期的薄弱题。" : "暂无符合条件的题目。"}{" "}
              <Link href="/#library">阅读免费专题</Link>
            </p>
          )}
        </>
      )}
    </article>
  );
}

function ExercisePanel({
  item,
  grading,
  pendingResult,
  review,
  busy,
  enabled,
  act,
}: {
  item: Exercise;
  grading: "waiting" | "saved" | null;
  pendingResult: boolean;
  review: boolean;
  busy: boolean;
  enabled: boolean;
  act: (name: string, values: object) => Promise<void>;
}) {
  const [answer, setAnswer] = useState(() => review ? "" : sessionStorageSafe.getItem("training-draft:" + item.id) ?? "");
  const key = { id: item.id, version: item.version };
  return (
    <>
      <Link href={"/java/" + item.topic} target="_blank">
        {title(item.topic)} · 专题讲解 ↗
      </Link>
      <h2>{item.question}</h2>
      {review ? (
        <>
          {item.criteria?.map((c) => (
            <p key={c}>{c}</p>
          ))}
          <div className="im-actions">
            <button
              disabled={busy || item.approved === true}
              className="im-btn"
              onClick={() => act("review", { ...key, approved: true })}
            >
              已核对，发布本题
            </button>
            <button
              disabled={busy || item.approved === false}
              className="im-outline"
              onClick={() => act("review", { ...key, approved: false })}
            >
              退回修改
            </button>
          </div>
        </>
      ) : (
        <>
          <textarea
            aria-label="我的回答"
            rows={6}
            maxLength={2000}
            value={answer}
            disabled={busy || pendingResult}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="先给结论，再讲原因、例子和取舍…"
          />
          <small>回答将发送给 AI 服务，仅保存点评及其中的回答摘录。请勿输入个人信息或公司机密。</small>
          {grading ? <GradingStatus saved={grading === "saved"} /> : pendingResult ? (
            <button className="im-outline" disabled={busy} onClick={() => act("load", {})}>
              {busy ? "正在读取…" : "读取已保存的点评"}
            </button>
          ) : (
            <button
              className="im-btn"
              disabled={busy || !enabled || !answer.trim()}
              onClick={() => act("answer", { ...key, answer })}
            >
              提交点评 · 1 次
            </button>
          )}
          {!grading && !pendingResult && item.feedback && (
            <section aria-live="polite">
              <h2>最近一次 AI 点评</h2>
              {item.feedback.checks.map((c, i) => (
                <p key={i}>
                  <strong>{c.met ? "已答到" : "建议补充"}</strong> {c.quote && "「" + c.quote + "」"} {c.note}
                </p>
              ))}
              <p>追问 · {item.feedback.followup}</p>
              <p>{item.due ? "复习时间 " + date(item.due) : "已覆盖两个要点，暂不安排复习。"}</p>
              <div className="im-actions">
                <Link href="/practice?tab=due">查看到期复习</Link>
                <Link href={"/questions?topic=" + item.topic}>继续练习同专题</Link>
              </div>
              <small>AI 判断可能有误，请结合专题和原始资料核对。</small>
            </section>
          )}
        </>
      )}
    </>
  );
}
