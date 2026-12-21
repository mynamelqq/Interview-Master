import { fetch as proxyFetch, ProxyAgent } from "undici";

let agent: ProxyAgent | undefined;

export function analysisEndpoint(baseUrl: string): string {
  const url = new URL(baseUrl);
  url.pathname = url.pathname.replace(/^\/+/, "/").replace(/\/+$/, "") + "/chat/completions";
  return url.href;
}

export async function requestAnalysis(endpoint: string, apiKey: string, body: string) {
  const options = {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body,
    signal: AbortSignal.timeout(180000),
    redirect: "error" as const,
  };
  const proxy = process.env.VISUAL_ANALYSIS_PROXY?.trim();
  if (!proxy || new URL(endpoint).protocol !== "https:") return fetch(endpoint, options);
  agent ??= new ProxyAgent(proxy);
  return proxyFetch(endpoint, { ...options, dispatcher: agent });
}

export function analysisFailure(status: number, text: string, ray: string | null): string {
  const prefix = `视觉分析请求失败（${status}）`;
  if (status === 403 && (ray || /cloudflare/i.test(text)) && /^\s*</.test(text)) {
    return `${prefix}，Cloudflare 拦截了请求，请检查服务器代理或联系 AI 网关放行。${ray ? " Ray ID " + ray : ""}`;
  }
  if (/<[a-z!]/i.test(text)) return `${prefix}，网关返回了网页，请检查接口地址和访问权限。`;
  let detail = text;
  try {
    const data = JSON.parse(text);
    detail = data?.error?.message || data?.message || data?.code || "";
  } catch { /* Some providers return plain text. */ }
  return typeof detail === "string" && detail.trim() ? `${prefix}，${detail.trim().slice(0, 180)}` : prefix;
}
