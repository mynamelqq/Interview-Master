import { visualSvg } from "./visual-svg.ts";

// Negative order reserves a position before the first chapter while retaining the point FK.
export const topicVisualLimit = 5;
export const overviewOrder = -1;

export function isTopicOverview(visual: { sort_order: number; visual_type: string }) {
  return visual.sort_order === overviewOrder && visual.visual_type === "svg";
}

export type VisualType = "mermaid" | "svg" | "image" | "interactive" | "table";
export type Visual = {
  id: string;
  topic_id: string;
  knowledge_point_id: string | null;
  point_title: string;
  visual_type: VisualType;
  title: string;
  source_content: string;
  storage_path: string | null;
  caption: string;
  rationale: string;
  priority_score: number | null;
  replaces_mermaid: boolean;
  sort_order: number;
  status: "pending" | "approved" | "rejected";
  generation_status: "idle" | "running" | "failed" | "completed";
  generation_error: string | null;
};

export type VisualSuggestion = {
  point_id: string;
  visual_type: "svg" | "image" | "table";
  title: string;
  caption: string;
  rationale: string;
  prompt: string;
  complexity: number;
  relationships: number;
  benefit: number;
};

export function topicApprovals(topicId: string, visuals: Visual[], pointIds: Set<string>, drafts: Record<string, string>) {
  return visuals.flatMap(visual => {
    if (visual.topic_id !== topicId || visual.status !== "pending" ||
      !visual.knowledge_point_id || !pointIds.has(visual.knowledge_point_id) ||
      !["svg", "mermaid", "table"].includes(visual.visual_type) ||
      visual.generation_status === "running" || visual.generation_status === "failed") return [];
    const source = (drafts[visual.id] ?? visual.source_content).trim();
    if (visual.visual_type === "svg" && !visualSvg(source)) return [];
    return source ? [{ id: visual.id, pointId: visual.knowledge_point_id, source, original: visual.source_content }] : [];
  });
}

export function shouldSkipVisualScan(mode: "topic" | "library" | "mermaid" | "structure", previouslyScanned: boolean, force: boolean): boolean {
  return mode !== "topic" && previouslyScanned && !force;
}

export function visualPriority(complexity: number, relationships: number, benefit: number): number {
  return Math.round((0.4 * complexity + 0.3 * relationships + 0.3 * benefit) * 10) / 10;
}

export function isWorthVisualizing(suggestion: VisualSuggestion): boolean {
  return suggestion.benefit >= 4 && visualPriority(suggestion.complexity, suggestion.relationships, suggestion.benefit) >= 4;
}

export function selectVisualSuggestions(candidates: VisualSuggestion[], conversion: boolean): VisualSuggestion[] {
  const score = (item: VisualSuggestion) => visualPriority(item.complexity, item.relationships, item.benefit);
  const sorted = candidates.filter(item => isWorthVisualizing(item) && (!conversion || item.visual_type === "svg"))
    .sort((a, b) => score(b) - score(a));
  const selected: VisualSuggestion[] = [];
  for (const item of sorted) {
    if (selected.some(other => other.title === item.title || other.prompt === item.prompt && !!item.prompt)) continue;
    selected.push(item);
    if (selected.length === topicVisualLimit) break;
  }
  return selected;
}

export function extractMermaid(content: string): string[] {
  return [...content.matchAll(/```mermaid\s*\r?\n([\s\S]*?)```/gi)].map(match => match[1].trim()).filter(Boolean);
}

export function withoutMermaid(content: string): string {
  return content.replace(/```mermaid\s*\r?\n[\s\S]*?```/gi, "").trim();
}

export function imageGenerationEndpoint(baseUrl: string, imageUrl?: string): string {
  const url = new URL(imageUrl || baseUrl);
  if (url.protocol !== "https:") throw new Error("图片生成接口必须使用 HTTPS");
  if (url.username || url.password) throw new Error("图片生成接口不能包含账号或密码");
  if (imageUrl) {
    if (url.pathname.replace(/\/$/, "").endsWith("/v1")) url.pathname = `${url.pathname.replace(/\/$/, "")}/images/generations`;
    return url.toString();
  }
  url.pathname = "/api/v1/services/aigc/multimodal-generation/generation";
  url.search = "";
  url.hash = "";
  return url.toString();
}

export function resolveImageEndpoint(inputUrl: string): string {
  const parsed = new URL(inputUrl.trim());
  const path = parsed.pathname.replace(/\/+$/, "");
  return path ? imageGenerationEndpoint("", inputUrl.trim()) : imageGenerationEndpoint(inputUrl.trim());
}

export function isDashscopeImageEndpoint(endpoint: string): boolean {
  return new URL(endpoint).pathname.endsWith("/api/v1/services/aigc/multimodal-generation/generation");
}

export function imageGenerationBody(model: string, prompt: string, dashscope: boolean): object {
  if (dashscope) return { model, input: { messages: [{ role: "user", content: [{ text: prompt }] }] }, parameters: { prompt_extend: true, size: "1536*1024" } };
  return { model, prompt, n: 1, size: "1536x1024" };
}

export function imageBase64(data: unknown): string | null {
  const root = data as { data?: { b64_json?: unknown }[]; output?: { choices?: { message?: { content?: { b64_json?: unknown; image?: unknown }[] } }[] } };
  const value = root?.data?.[0]?.b64_json ?? root?.output?.choices?.[0]?.message?.content?.find(item => typeof item.b64_json === "string" || typeof item.image === "string")?.b64_json;
  const candidate = typeof value === "string" ? value : root?.output?.choices?.[0]?.message?.content?.find(item => typeof item.image === "string")?.image;
  if (typeof candidate !== "string" || !candidate) return null;
  const match = candidate.match(/^data:image\/(?:png|jpe?g|webp|gif|svg\+xml);base64,([\s\S]+)$/i);
  return (match?.[1] || candidate).replace(/\s/g, "") || null;
}

export function imageResponseDiagnostic(data: Uint8Array, contentType = ""): string {
  const text = new TextDecoder().decode(data.subarray(0, 512)).replace(/\s+/g, " ").trim();
  try {
    const parsed = JSON.parse(text) as unknown;
    const error = imagePayloadError(parsed);
    if (error) return `上游返回错误：${error.slice(0, 220)}`;
    return "上游返回 JSON，但没有图片数据或下载地址";
  } catch { /* Binary image or text response. */ }
  if (/text\/html/i.test(contentType) || /^<!doctype html|^<html/i.test(text)) return "下载地址返回了 HTML 页面，不是图片文件";
  if (/json/i.test(contentType)) return "下载地址返回了 JSON，不是图片文件";
  return `图片格式无法识别（Content-Type: ${contentType || "未知"}；响应开头：${text.slice(0, 100) || "空响应"}）`;
}

export function imagePayloadError(data: unknown): string | null {
  const root = data as { error?: unknown; message?: unknown; code?: unknown };
  if (root?.error && typeof root.error === "object") {
    const error = root.error as { message?: unknown; code?: unknown };
    if (typeof error.message === "string") return error.message;
    if (typeof error.code === "string") return error.code;
  }
  if (typeof root?.message === "string") return root.message;
  if (typeof root?.code === "string") return root.code;
  return null;
}

export function detectImageFormat(data: Uint8Array): { extension: "png" | "jpg" | "webp" | "gif" | "svg"; contentType: string } | null {
  const starts = (...bytes: number[]) => bytes.every((byte, index) => data[index] === byte);
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return { extension: "png", contentType: "image/png" };
  if (starts(255, 216, 255)) return { extension: "jpg", contentType: "image/jpeg" };
  if (starts(82, 73, 70, 70) && [87, 69, 66, 80].every((byte, index) => data[index + 8] === byte)) return { extension: "webp", contentType: "image/webp" };
  if (starts(71, 73, 70, 56, 55, 97) || starts(71, 73, 70, 56, 57, 97)) return { extension: "gif", contentType: "image/gif" };
  const prefix = new TextDecoder().decode(data.subarray(0, 512)).replace(/^\uFEFF?\s*/, "");
  if (/<svg(?:\s|>)/i.test(prefix)) return { extension: "svg", contentType: "image/svg+xml" };
  return null;
}

export function imageResultUrl(data: unknown): string {
  const result = data as { data?: { url?: string }[]; output?: { choices?: { message?: { content?: { image?: string }[] } }[] } };
  const image = result?.data?.[0]?.url || result?.output?.choices?.[0]?.message?.content?.find(item => typeof item.image === "string")?.image;
  if (!image) throw new Error("图片模型未返回图片地址");
  const url = new URL(image);
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".") || /^(localhost|\d+\.\d+\.\d+\.\d+)$/i.test(url.hostname) || /\.(local|localhost|internal)$/i.test(url.hostname)) {
    throw new Error("图片模型返回了非预期的下载地址");
  }
  return image;
}

export function isPng(data: Uint8Array): boolean {
  return detectImageFormat(data)?.extension === "png";
}

export function normalizeVisualSuggestions(data: unknown, pointIds: Set<string>): VisualSuggestion[] {
  const root = data as { suggestions?: unknown };
  if (!Array.isArray(root?.suggestions)) throw new Error("视觉分析结果缺少 suggestions 数组");
  return root.suggestions.flatMap(entry => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.point_id !== "string" || !pointIds.has(item.point_id)) return [];
    if (item.visual_type !== "svg" && item.visual_type !== "image" && item.visual_type !== "table") return [];
    const score = [item.complexity, item.relationships, item.benefit].map(value => Number(value));
    if (score.some(value => !Number.isFinite(value) || value < 0 || value > 5)) return [];
    if (typeof item.title !== "string" || !item.title.trim() || typeof item.prompt !== "string" || !item.prompt.trim()) return [];
    const prompt = item.visual_type === "svg" ? visualSvg(item.prompt) : item.prompt.trim().slice(0, 3000);
    if (!prompt) return [];
    if (item.visual_type === "table" && (/^\s*(?:```|~~~)/m.test(prompt) || !prompt.includes("|"))) return [];
    return [{
      point_id: item.point_id,
      visual_type: item.visual_type as VisualSuggestion["visual_type"],
      title: item.title.trim().slice(0, 120),
      caption: typeof item.caption === "string" ? item.caption.trim().slice(0, 300) : "",
      rationale: typeof item.rationale === "string" ? item.rationale.trim().slice(0, 300) : "",
      prompt,
      complexity: score[0], relationships: score[1], benefit: score[2],
    }];
  });
}
