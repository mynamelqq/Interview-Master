"use client";

import Link from "next/link";
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
import { useEffect, useRef, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase";
import { publishableKey } from "@/lib/supabase-publishable.mjs";
import { normalizeDisplayName } from "@/lib/user-profile";
import { sessionStorageSafe } from "@/lib/browser-storage";

type Mode = "password" | "signup" | "email" | "recovery";
type Step = "start" | "verify" | "reset";
const cooldownKey = "im:auth-mail-until";
const labels = { password: "欢迎回来", signup: "创建账户", email: "验证码登录", recovery: "找回密码" };

function recoveryClient() {
  // Never publish a recovery session to the workspace auth listener.
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, publishableKey()!, {
    auth: {
      storageKey: "im-reset-only",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

async function confirmationEnabled() {
  const response = await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + "/auth/v1/settings", {
    headers: { apikey: publishableKey()! },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error();
  return (await response.json()).mailer_autoconfirm === false;
}

function errorText(error: { code?: string; status?: number }, step: Step) {
  if (error.status === 429) return "操作过于频繁，请稍后再试。";
  switch (error.code) {
    case "otp_expired":
      return "验证码错误或已过期，请使用最新邮件中的验证码。";
    case "invalid_credentials":
      return "邮箱或密码不正确，请检查后重试。";
    case "weak_password":
      return "密码不符合安全要求，请使用更长的字母、数字和符号组合。";
    case "same_password":
      return "请使用与原密码不同的新密码。";
    case "user_already_exists":
      return "无法重复注册，请登录或找回密码。";
    case "otp_disabled":
      return "无法发送验证码，请确认已注册或改用密码登录。";
    default:
      return step === "verify"
        ? "验证未通过，请检查验证码或重新发送。"
        : step === "reset"
          ? "密码更新失败，若验证已失效，请重新找回密码。"
          : "请求未成功，请检查邮箱或稍后重试。";
  }
}

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>("password");
  const [step, setStep] = useState<Step>("start");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [displayName, setDisplayName] = useState("");
  const challenge = useRef<TurnstileInstance>(null);
  const [captchaToken, captcha] = useState<string>();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [seconds, setSeconds] = useState(0);
  const until = useRef(0);
  const lock = useRef(false);
  const reset = useRef<SupabaseClient | null>(null);
  const address = email.trim();
  const start = step === "start";
  const verifying = step === "verify";
  const signup = mode === "signup";
  const sending = start && mode !== "password";

  useEffect(() => {
    const tick = () => setSeconds(Math.max(0, Math.ceil((until.current - Date.now()) / 1000)));
    until.current = Math.min(Number(sessionStorageSafe.getItem(cooldownKey)) || 0, Date.now() + 60000);
    const timer = setInterval(tick, 1000);
    queueMicrotask(tick);
    return () => clearInterval(timer);
  }, []);
  function cooldown() {
    until.current = Date.now() + 60000;
    sessionStorageSafe.setItem(cooldownKey, String(until.current));
    setSeconds(60);
  }
  function change(next: Mode) {
    reset.current = null;
    setMode(next);
    setStep("start");
    setToken("");
    setPassword("");
    setConfirm("");
    setMessage("");
    setNotice("");
  }
  async function run(resend = false) {
    const db = getBrowserClient();
    if (!db || lock.current || ((resend || sending) && until.current > Date.now())) return;
    if (siteKey && (start || resend) && !captchaToken) {
      setMessage("请先完成人机验证。");
      return;
    }
    lock.current = true;
    setBusy(true);
    setMessage("");
    setNotice("");
    try {
      if (step === "reset" || (start && signup)) {
        if (password !== confirm) {
          setMessage("两次输入的密码不一致。");
          return;
        }
      }
      if (step === "reset") {
        const client = reset.current;
        if (!client) {
          change("recovery");
          return;
        }
        const { error } = await client.auth.updateUser({ password });
        if (error) {
          setMessage(errorText(error, step));
          return;
        }
        await client.auth.signOut({ scope: "local" }).catch(() => {});
        change("password");
        setNotice("密码已更新，请使用新密码登录。");
        return;
      }
      if (verifying && !resend) {
        if (!/^\d{6}$/.test(token)) {
          setMessage("请输入 6 位数字验证码。");
          return;
        }
        const client = mode === "recovery" ? recoveryClient() : db;
        const { data, error } = await client.auth.verifyOtp({
          email: address,
          token,
          type: mode === "recovery" ? "recovery" : signup ? "signup" : "email",
        });
        if (error || !data.session) {
          setMessage(errorText(error ?? {}, step));
          return;
        }
        if (mode === "recovery") {
          reset.current = client;
          setToken("");
          setStep("reset");
        }
        return;
      }
      if (mode === "password") {
        const { error } = await db.auth.signInWithPassword({
          email: address,
          password,
          options: { captchaToken },
        });
        if (error?.code === "email_not_confirmed") {
          change("signup");
          setStep("verify");
          setNotice("邮箱尚未验证，请输入注册验证码或重新发送。");
        } else if (error) setMessage(errorText(error, step));
        return;
      }
      const redirect =
        window.location.origin +
        "/workspace" +
        (window.location.pathname === "/workspace" ? window.location.search : "");
      const name = normalizeDisplayName(displayName);
      if (signup && !resend) {
        if (!name) {
          setMessage("显示名称需要 2–40 个字符。");
          return;
        }
        if (!(await confirmationEnabled())) {
          setMessage("注册验证暂未开放，请稍后再试。已有账号可直接登录。");
          return;
        }
      }
      const result = signup
        ? resend
          ? await db.auth.resend({
              type: "signup",
              email: address,
              options: { captchaToken, emailRedirectTo: redirect },
            })
          : await db.auth.signUp({
              email: address,
              password,
              options: { data: { display_name: name }, captchaToken, emailRedirectTo: redirect },
            })
        : mode === "email"
          ? await db.auth.signInWithOtp({
              email: address,
              options: { shouldCreateUser: false, captchaToken, emailRedirectTo: redirect },
            })
          : await db.auth.resetPasswordForEmail(address, { captchaToken });
      if (result.error) {
        if (result.error.status === 429) cooldown();
        setMessage(errorText(result.error, "start"));
        return;
      }
      cooldown();
      setStep("verify");
      setPassword("");
      setConfirm("");
      setToken("");
      setNotice(resend ? "已请求重新发送，请以最新邮件为准。" : "请查收邮件中的 6 位数字验证码。");
    } catch {
      setMessage("暂时无法连接认证服务，请检查网络后重试。");
    } finally {
      if (siteKey && (start || resend)) {
        captcha(undefined);
        challenge.current?.reset();
      }
      lock.current = false;
      setBusy(false);
    }
  }

  const title = verifying
    ? signup
      ? "验证注册邮箱"
      : mode === "email"
        ? "输入登录验证码"
        : "验证找回密码请求"
    : step === "reset"
      ? "设置新密码"
      : labels[mode];
  return (
    <main className="auth-page im-auth">
      <div className="auth-intro">
        <Link href="/" className="im-auth-logo">
          <span className="brand-mark">IM</span>Interview Master
        </Link>
        <h1>
          把每个面试专题，
          <br />
          学成自己的知识。
        </h1>
        <p>阅读技术专题，练习回答，复习还没讲清楚的地方。</p>
      </div>
      <form
        className="auth-form auth-register"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <h2>{title}</h2>
        <p>
          {!start
            ? address
            : mode === "password"
              ? "登录后同步你的学习记录。"
              : signup
                ? "设置密码后，还需验证邮箱才能完成注册。"
                : mode === "email"
                  ? "仅限已注册账号，不会自动创建账户。"
                  : "输入注册邮箱，验证后即可设置新密码。"}
        </p>
        {start && signup && (
          <>
            <label htmlFor="display-name">显示名称</label>
            <input
              id="display-name"
              required
              autoComplete="nickname"
              minLength={2}
              maxLength={40}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </>
        )}
        {start && (
          <>
            <label htmlFor="email">邮箱</label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              readOnly={busy}
            />
          </>
        )}
        {verifying && (
          <>
            <label htmlFor="otp">邮箱验证码</label>
            <input
              id="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              placeholder="6 位数字"
              value={token}
              onChange={(e) => setToken(e.target.value.replace(/\D/g, "").slice(0, 6))}
              required
            />
            <small className="auth-field-help">
              没收到？请检查垃圾邮件和邮箱拼写。{signup ? "如果已注册，请直接登录。" : ""}
            </small>
          </>
        )}
        {(step === "reset" || (start && (signup || mode === "password"))) && (
          <>
            <label htmlFor="password">{step === "reset" ? "新密码" : "密码"}</label>
            <input
              id="password"
              type="password"
              autoComplete={mode === "password" ? "current-password" : "new-password"}
              minLength={6}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode !== "password" && (
              <>
                <label htmlFor="confirm-password">确认密码</label>
                <input
                  id="confirm-password"
                  type="password"
                  required
                  autoComplete="new-password"
                  minLength={6}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </>
            )}
          </>
        )}
        {signup && start && (
          <label style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input required type="checkbox" style={{ width: 17, minHeight: 17, margin: 0 }} />
            我已阅读并同意
            <Link href="/terms" target="_blank">
              用户协议
            </Link>
            和
            <Link href="/privacy" target="_blank">
              隐私政策
            </Link>
          </label>
        )}
        {siteKey && step !== "reset" && (
          <Turnstile
            ref={challenge}
            siteKey={siteKey}
            options={{ size: "flexible" }}
            onSuccess={captcha}
            onExpire={() => captcha(undefined)}
            onError={() => captcha(undefined)}
          />
        )}
        {notice && <small role="status">{notice}</small>}
        {message && (
          <p className="auth-message" role="alert">
            {message}
          </p>
        )}
        <button disabled={busy || (sending && seconds > 0)} className="primary-btn">
          {busy
            ? "请稍候…"
            : verifying
              ? mode === "recovery"
                ? "验证并继续"
                : signup
                  ? "验证并完成注册"
                  : "验证并登录"
              : step === "reset"
                ? "保存新密码"
                : mode === "password"
                  ? "登录"
                  : seconds
                    ? seconds + " 秒后可发送"
                    : "发送验证码"}
        </button>
        <div className="im-auth-options">
          {verifying && (
            <button type="button" disabled={busy || seconds > 0} onClick={() => run(true)}>
              {seconds ? seconds + " 秒后重发" : "重新发送"}
            </button>
          )}
          {verifying && (
            <button type="button" disabled={busy} onClick={() => change(mode)}>
              修改邮箱
            </button>
          )}
          {start && mode === "password" && (
            <>
              <button type="button" disabled={busy} onClick={() => change("email")}>
                验证码登录
              </button>
              <button type="button" disabled={busy} onClick={() => change("recovery")}>
                忘记密码？
              </button>
            </>
          )}
        </div>
        <button
          className="text-btn"
          type="button"
          disabled={busy}
          onClick={() => change(mode === "password" ? "signup" : "password")}
        >
          {mode === "password" ? "还没有账户？注册" : "返回密码登录"}
        </button>
        <Link href="/quiz">先体验免费自测</Link>
      </form>
    </main>
  );
}
