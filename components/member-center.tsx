"use client";

import { useEffect, useState } from "react";
import { getBrowserClient } from "@/lib/supabase";

type Status = {
  stats: null | Record<string, number>;
  interest: null | { intent: string | null; remind: boolean; sent: boolean };
  balance: { remaining: number; expires: string | null };
  until: string | null;
};
const choices = [
  ["yes", "愿意购买"],
  ["maybe", "还在考虑"],
  ["no", "暂不购买"],
];
const format = (value: string) => new Date(value).toLocaleString("zh-CN", { hour12: false });

async function rpc(action: string, value = "", request?: string) {
  const result = await getBrowserClient()?.rpc("member_center", {
    p_action: action,
    p_value: value,
    p_request: request ?? null,
  });
  if (!result || result.error) throw new Error("会员服务暂不可用，请稍后重试");
  return result.data;
}

export function MemberCenter({
  manage,
  live,
  notify,
}: {
  manage: boolean;
  live: boolean;
  notify: () => Promise<void>;
}) {
  const [state, setState] = useState<Status>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [request, setRequest] = useState("");
  useEffect(() => {
    let active = true;
    rpc("status")
      .then((data) => {
        if (active) setState(data);
      })
      .catch(() => {
        if (active) setMessage("会员服务尚未就绪，请稍后刷新。");
      });
    return () => {
      active = false;
    };
  }, []);
  async function change(action: string, value = "") {
    setBusy(true);
    setMessage("");
    try {
      if (action === "launch") {
        await notify();
      } else {
        const result = await rpc(action, value, action === "gift" ? request : undefined);
        if (result.code) setCode(result.code.match(/.{4}/g).join("-"));
        if (result.starts) {
          setToken("");
          setEmail("");
          setMessage(
            (action === "gift" ? "赠送成功" : "兑换成功") + "，本期生效时间为 " + format(result.starts),
          );
        }
        if ("balance" in result) {
          setState(result);
          setMessage(
            action === "intent" ? "已更新购买意愿" : value === "on" ? "已订阅站内提醒" : "已取消提醒",
          );
          return;
        }
      }
      setState(await rpc("status"));
    } catch {
      setMessage(
        action === "redeem"
          ? "兑换未确认，请检查激活码是否正确、过期或已使用，并刷新核对会员期限。"
          : action === "gift"
            ? "赠送未确认，请核对收件账号已验证邮箱，并检查赠送记录。"
            : "操作未确认，请刷新后核对。",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!state) return <p role="status">{message || "正在查询会员状态…"}</p>;
  const s = state.stats;
  const interest = state.interest;
  if (manage && !s) return <p>仅管理员可查看。</p>;
  return (
    <div className="im-member">
      {manage && s ? (
        <>
          <h2>付费意愿 · 计划价 ¥39</h2>
          <p>共 {s.yes + s.maybe + s.no} 人表态，按账号的最新选择统计。预约和实际成交单独计算。</p>
          <dl>
            {choices.map(([id, label]) => (
              <div key={id}>
                <dt>{label}</dt>
                <dd>{s[id]}</dd>
              </div>
            ))}
            <div>
              <dt>待提醒</dt>
              <dd>{s.waiting}</dd>
            </div>
            <div>
              <dt>已提醒</dt>
              <dd>{s.sent}</dd>
            </div>
          </dl>
          {live && (
            <button
              className="im-outline"
              disabled={!s.waiting || busy}
              onClick={() => {
                if (confirm("向全部待提醒用户发送开售站内信？")) void change("launch");
              }}
            >
              发送开售提醒
            </button>
          )}
          <h2>赠送 30 天会员</h2>
          <p>已直接赠送 {s.gifted} 期。每期 300 次，已有会员自动顺延。收件人会收到站内信。</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (confirm("确认向 " + email + " 赠送一期会员？")) void change("gift", email);
            }}
          >
            <input
              type="email"
              required
              aria-label="会员邮箱"
              placeholder="对方已验证的注册邮箱"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setRequest(crypto.randomUUID());
              }}
            />
            <button className="im-btn" disabled={busy}>
              确认赠送
            </button>
          </form>
          <h2>生成单次激活码</h2>
          <p>
            有效待兑换 {s.unused} 个，已兑换 {s.used} 个。生成后 30 天内可用，仅本次显示原码。
          </p>
          <button
            className="im-outline"
            disabled={busy}
            onClick={() => {
              if (!code || confirm("请先保存当前激活码。继续生成新码？")) void change("issue");
            }}
          >
            生成激活码
          </button>
          {code && (
            <div className="im-actions">
              <code>{code}</code>
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(code);
                    setMessage("已复制");
                  } catch {
                    setMessage("请选择激活码手动复制");
                  }
                }}
              >
                复制
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <h2>{state.until ? "冲刺卡已生效" : "当前为免费会员"}</h2>
          <p>
            {state.until ? "会员有效至 " + format(state.until) + "。本期" : "今日"}剩余{" "}
            {state.balance.remaining} 次点评。
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void change("redeem", token);
            }}
          >
            <input
              required
              maxLength={64}
              autoComplete="off"
              aria-label="会员激活码"
              placeholder="粘贴单次激活码"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <button className="im-btn" disabled={busy || !token.trim()}>
              兑换会员
            </button>
          </form>
          {!live && (
            <>
              <h2>如果 30 天售价 ¥39，你会购买吗？</h2>
              <p>自愿参与，可修改或撤回。选择仅用于需求统计，不会创建订单或扣费。</p>
              <div className="im-actions">
                {choices.map(([id, label]) => (
                  <button
                    className="im-outline"
                    key={id}
                    disabled={busy}
                    aria-pressed={interest?.intent === id}
                    onClick={() => change("intent", id)}
                  >
                    {label}
                  </button>
                ))}
                {interest?.intent && (
                  <button disabled={busy} onClick={() => change("intent", "clear")}>
                    撤回
                  </button>
                )}
              </div>
              <h2>开售提醒</h2>
              <p>正式开售时通过工作台发送一次站内信。可随时取消。</p>
              <button
                className="im-outline"
                disabled={busy}
                onClick={() => change("remind", interest?.remind ? "off" : "on")}
              >
                {interest?.remind ? "取消开售提醒" : "开售时提醒我"}
              </button>
            </>
          )}
        </>
      )}
      <p role="status">{message}</p>
    </div>
  );
}
