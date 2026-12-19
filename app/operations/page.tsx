"use client";
import Link from "next/link";
import { useState, useEffect, useCallback } from "react";
import { getBrowserClient } from "@/lib/supabase";
import "./operations.css";

type Dashboard = {
  total: number;
  newToday: number;
  daily: number;
  weekly: number;
  monthly: number;
  quiz: number;
  graded: number;
  matches: number;
  expiring: number;
  members: number;
  retention: { day: number; base: number; kept: number }[] | null;
  growth: [string, number][];
  people:
    | {
        id: string;
        name: string;
        email: string;
        login: string;
        joined: string;
        read: number;
        reviews: number;
        graded: number;
        recent: string;
        expiry: string;
      }[]
    | null;
  stats: Record<string, number>;
  usedCodes: { email: string; created_at: string; ends_at: string }[] | null;
  topics: { title: string; readers: number }[] | null;
  misses: { question_id: string; mistakes: number }[] | null;
  feedback: { content: string; status: string }[] | null;
  calls:
    | {
        day: string;
        model: string;
        total: number;
        failed: number;
        inputs: number | null;
        outputs: number | null;
        cost: number | null;
        priced: number;
      }[]
    | null;
};
const tabs = ["数据概览", "用户管理", "会员运营", "内容运营", "AI 成本"];
const date = (s: string) =>
  s ? new Date(s).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "—";
function Table({ heads, rows }: { heads: string[]; rows?: React.ReactNode[][] }) {
  return (
    <div className="op-scroll">
      <table>
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows?.length ? (
            rows.map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td key={j}>{v ?? "—"}</td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={heads.length}>暂无记录</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
export default function Operations() {
  const [tab, setTab] = useState(0),
    [data, setData] = useState<Dashboard>(),
    [notice, setNotice] = useState(""),
    [loading, busy] = useState(true);
  const [page, setPage] = useState(0),
    [query, setQuery] = useState(""),
    [count, setCount] = useState(5),
    [codes, setCodes] = useState<string[]>([]);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const db = getBrowserClient();
      if (!db) {
        setNotice("未配置登录服务");
        busy(false);
        return;
      }
      busy(true);
      const request = db.rpc("operations_snapshot", { search_text: query, page_index: page });
      const result = await (signal ? request.abortSignal(signal) : request);
      if (signal?.aborted) return;
      setData(result.error ? undefined : result.data);
      if (result.error)
        setNotice(
          result.error.code === "42501" ? "请以管理员身份登录" : "暂时无法加载，请检查运营迁移和网络",
        );
      busy(false);
    },
    [query, page],
  );
  useEffect(() => {
    const controller = new AbortController();
    const { data: listener } =
      getBrowserClient()?.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") location.replace("/workspace");
      }) ?? {};
    queueMicrotask(() => {
      if (!controller.signal.aborted) void load(controller.signal);
    });
    return () => {
      controller.abort();
      listener?.subscription.unsubscribe();
    };
  }, [load]);
  async function issue(email?: string) {
    const db = getBrowserClient();
    if (
      !db ||
      loading ||
      !confirm(email ? "向 " + email + " 赠送 30 天会员？" : "生成 " + count + " 枚激活码？")
    )
      return;
    busy(true);
    setNotice("");
    const r = email
      ? await db.rpc("member_center", { p_action: "gift", p_value: email, p_request: crypto.randomUUID() })
      : await db.rpc("operations_snapshot", { batch: count });
    if (r.error) setNotice("操作未确认，请刷新核对后再试");
    else if (email) setNotice("已赠送，生效时间 " + date(r.data.starts));
    else setCodes(r.data);
    await load();
  }
  const d = data;
  const keep = (n: number) => d?.retention?.find((r) => r.day === n);
  const rate = (n: number) => {
    const r = keep(n);
    return r ? ((100 * r.kept) / r.base).toFixed(1) + "% (" + r.kept + "/" + r.base + ")" : "样本不足";
  };
  return (
    <main className="ops">
      <header>
        <Link href="/workspace">← 工作台</Link>
        <span>北京时间 · 支付宝停购</span>
        <button
          disabled={loading}
          onClick={() => {
            setNotice("");
            void load();
          }}
        >
          刷新
        </button>
      </header>
      <h1>运营中心</h1>
      {notice && <p role="status">{notice}</p>}
      {loading && <p>正在读取…</p>}
      {d && (
        <>
          <nav>
            {tabs.map((label, i) => (
              <button
                key={label}
                aria-pressed={i === tab}
                onClick={() => {
                  setTab(i);
                  setNotice("");
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          {tab === 0 && (
            <>
              <section>
                {[
                  ["已验证用户", d.total],
                  ["今日新增", d.newToday],
                  ["日活", d.daily],
                  ["周活", d.weekly],
                  ["月活", d.monthly],
                ].map(([k, v]) => (
                  <div key={k}>
                    {k}
                    <strong>{v}</strong>
                  </div>
                ))}
              </section>
              <h2>近 14 天注册趋势</h2>
              <div className="op-bars">
                {d.growth.map(([day, n]) => (
                  <div key={day} title={day}>
                    <b>{n}</b>
                    <i
                      style={{ height: Math.max(2, (n / Math.max(1, ...d.growth.map((v) => v[1]))) * 112) }}
                    />
                    {day.slice(5)}
                  </div>
                ))}
              </div>
              <h2>首期验证</h2>
              <Table
                heads={["指标", "实际", "目标"]}
                rows={[
                  ["已验证注册", d.total, 100],
                  ["完成整套自测", d.quiz, 60],
                  ["使用文字点评", d.graded, 40],
                  ["次日留存", rate(1), "—"],
                  ["七日留存", rate(7), "20%"],
                  ["愿意购买", d.stats.yes, 10],
                  ["实际付费", "尚未开售", "开售后验证"],
                ]}
              />
              <p>
                仅统计已验证的普通账号。自测按登录账号去重。活跃包含访问、复习或完成点评，周和月分别取近 7、30
                天。留存按注册后第 N 个自然日回访计算，只计已结束且有访问埋点覆盖的观察日。
              </p>
            </>
          )}
          {tab === 1 && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setQuery(String(new FormData(e.currentTarget).get("q")));
                  setPage(0);
                }}
              >
                <input name="q" defaultValue={query} aria-label="邮箱或昵称" placeholder="邮箱或昵称" />
                <button>查找用户</button>
              </form>
              <Table
                heads={["用户", "注册日", "最近登录", "最近活跃", "读过 / 复习 / 点评", "会员截止", "操作"]}
                rows={d.people?.map((u) => [
                  <>
                    {u.name}
                    <br />
                    {u.email}
                  </>,
                  u.joined,
                  date(u.login),
                  u.recent,
                  [u.read, u.reviews, u.graded].join(" / "),
                  date(u.expiry),
                  <button key={u.id} disabled={loading} onClick={() => issue(u.email)}>
                    赠送一期
                  </button>,
                ])}
              />
              <button disabled={loading || !page} onClick={() => setPage(page - 1)}>
                上一页
              </button>{" "}
              第 {page + 1} 页，共 {d.matches} 人{" "}
              <button disabled={loading || (page + 1) * 20 >= d.matches} onClick={() => setPage(page + 1)}>
                下一页
              </button>
            </>
          )}
          {tab === 2 && (
            <>
              <h2>会员与购买意愿</h2>
              <p>
                有效会员 {d.members} 人，7 天内到期 {d.expiring} 人。已赠送 {d.stats.gifted} 期，可兑换{" "}
                {d.stats.unused} 枚，已兑换 {d.stats.used} 枚。
              </p>
              <p>
                愿意购买 {d.stats.yes} 人，还在考虑 {d.stats.maybe} 人，暂不购买 {d.stats.no} 人。
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void issue();
                }}
              >
                <input
                  aria-label="发码数量"
                  type="number"
                  required
                  min="1"
                  max="50"
                  value={count || ""}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
                <button disabled={loading || !!codes.length}>批量生成激活码</button>
              </form>
              {!!codes.length && (
                <>
                  <p>仅显示本次生成的明文，请及时保存。30 天内可兑换。</p>
                  <textarea aria-label="激活码" rows={6} readOnly value={codes.join("\n")} />
                  <button onClick={() => setCodes([])}>已保存，清除显示</button>
                </>
              )}
              <h2>最近 50 次兑换</h2>
              <Table
                heads={["账号", "兑换时间", "本期截止"]}
                rows={d.usedCodes?.map((c) => [c.email, date(c.created_at), date(c.ends_at)])}
              />
            </>
          )}
          {tab === 3 && (
            <>
              <Link href="/practice?tab=review">进入训练题审核</Link>
              <h2>知识库热门专题</h2>
              <Table heads={["专题", "累计阅读人数"]} rows={d.topics?.map((t) => [t.title, t.readers])} />
              <h2>近 30 天高频遗漏</h2>
              <Table
                heads={["训练题号", "未覆盖全部要点的次数"]}
                rows={d.misses?.map((t) => [t.question_id, t.mistakes])}
              />
              <h2>用户反馈</h2>
              <Table
                heads={["状态", "内容"]}
                rows={d.feedback?.map((f) => [
                  (
                    { pending: "待处理", resolved: "已处理", dismissed: "已忽略", pilot: "内测" } as Record<
                      string,
                      string
                    >
                  )[f.status],
                  f.content,
                ])}
              />
            </>
          )}
          {tab === 4 && (
            <>
              <h2>文字点评 · 近 30 天</h2>
              <Table
                heads={[
                  "日期",
                  "模型",
                  "调用",
                  "输入 Token",
                  "输出 Token",
                  "失败率",
                  "有费用记录",
                  "估算费用",
                ]}
                rows={d.calls?.map((c) => [
                  c.day,
                  c.model,
                  c.total,
                  c.inputs,
                  c.outputs,
                  ((100 * c.failed) / c.total).toFixed(1) + "%",
                  c.priced + "/" + c.total,
                  c.cost === null ? "—" : "¥" + Number(c.cost).toFixed(5),
                ])}
              />
              <p>
                从启用统计起按点评预占计次，包含失败及超时。Token
                与费用仅累计有记录的请求，缺少用量或单价时不估算。未计入后台生图和专题生成。
              </p>
            </>
          )}
        </>
      )}
    </main>
  );
}
