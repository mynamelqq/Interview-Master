import { visualSvg } from "./visual-svg.ts";
import { structureSvg } from "./structure-svg.ts";

export const topicVisualLimit = 5;
// Negative order reserves a position before the first chapter while retaining the point FK.
export const overviewOrder = -1;

export function isTopicOverview(visual: { sort_order: number; visual_type: string }) {
  return visual.sort_order === overviewOrder && visual.visual_type === "svg";
}

// Structure scans share a placeholder FK. Resolve their reading positions on
// the client so already approved and offline diagrams also follow the text.
export function placeReaderVisuals(visuals: Visual[], points: {
  id: string; parent_id: string | null; title: string; content_md: string | null;
}[], topic: string) {
  const byPoint = new Map<string, Visual[]>();
  function append(id: string, visual: Visual) {
    const group = byPoint.get(id) ?? [];
    group.push(visual);
    byPoint.set(id, group);
  }
  const overview = visuals.filter(isTopicOverview);
  for (const visual of visuals) {
    if (!isTopicOverview(visual) && visual.knowledge_point_id) append(visual.knowledge_point_id, visual);
  }
  const targets = points.filter(point => point.parent_id);
  if (overview.length < 2 || !targets.length) return { overview, byPoint };

  // Match whole identifiers and adjacent Chinese characters without a dictionary.
  function terms(value: string) {
    return new Set(Array.from(value.toLowerCase().matchAll(/[a-z][a-z0-9_]+|(?=(\p{Script=Han}{2}))/gu),
      match => match[1] || match[0]));
  }
  function overlap(a: Set<string>, b: Set<string>) {
    let score = 0;
    for (const term of a) if (b.has(term)) score += /^[a-z]/.test(term) ? 3 : 1;
    return score;
  }
  const subject = terms(topic);
  const diagrams = overview.map(visual => ({
    visual, title: terms(visual.title), caption: terms(visual.caption || ""),
  })).sort((a, b) => overlap(b.title, subject) - overlap(a.title, subject));
  const sections = targets.map(point => ({
    id: point.id, title: terms(point.title), body: terms(point.content_md || ""),
  }));
  for (const diagram of diagrams.slice(1)) {
    const ranked = sections.map(point => ({
      id: point.id,
      score: 8 * overlap(diagram.title, point.title) + 2 * overlap(diagram.title, point.body)
        + 2 * overlap(diagram.caption, point.title) + overlap(diagram.caption, point.body),
    })).sort((a, b) => b.score - a.score || (byPoint.get(a.id)?.length ?? 0) - (byPoint.get(b.id)?.length ?? 0));
    append(ranked[0].score ? ranked[0].id : sections.at(-1)!.id, diagram.visual);
  }
  return { overview: [diagrams[0].visual], byPoint };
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
  overview?: boolean;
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

function diagramKey(value = "") {
  // Keep operators meaningful in technical names such as C++, ++i and i++.
  return value.normalize("NFKC").toLowerCase().replace(/[\s，。！？、：；,:;!?“”‘’「」【】`]+/gu, "");
}

export function repeatsDiagram(item: VisualSuggestion, existing: ExistingDiagram[]) {
  const title = diagramKey(item.title);
  const caption = diagramKey(item.caption).replace(/^读图结论/, "");
  return existing.some(other =>
    (!!title && title === diagramKey(other.title)) ||
    (caption.length >= 8 && caption === diagramKey(other.caption).replace(/^读图结论/, "")) ||
    (!!item.prompt && item.prompt.trim() === other.source_content?.trim()));
}

export function asExistingDiagram(item: VisualSuggestion): ExistingDiagram {
  return { title: item.title, caption: item.caption, visual_type: item.visual_type, source_content: item.prompt, status: "pending" };
}

export function selectVisualSuggestions(candidates: VisualSuggestion[], conversion: boolean, covered: ExistingDiagram[] = []): VisualSuggestion[] {
  const score = (item: VisualSuggestion) => visualPriority(item.complexity, item.relationships, item.benefit);
  const sorted = candidates.filter(item => (item.overview || isWorthVisualizing(item)) && (!conversion || item.visual_type === "svg"))
    .sort((a, b) => Number(!!b.overview) - Number(!!a.overview) || score(b) - score(a));
  const selected: VisualSuggestion[] = [];
  const seen = [...covered];
  for (const item of sorted) {
    if (repeatsDiagram(item, seen)) continue;
    seen.push(asExistingDiagram(item));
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

export type ExistingDiagram = Pick<Visual, "title" | "caption" | "visual_type" | "source_content" | "status">;

export function diagramContext(diagrams: ExistingDiagram[]) {
  const approved = diagrams.filter(diagram => diagram.status === "approved");
  const budget = Math.floor(12000 / Math.max(1, approved.length));
  return approved.map(({ title, caption, visual_type, source_content, status }) => ({
    title, caption, type: visual_type, status,
    ...(visual_type === "mermaid" ? { mermaid: source_content } :
      visual_type === "image" ? { image_description: source_content.slice(0, budget) } : {}),
  }));
}

export function overviewContext(points: { content_md: string | null }[]) {
  const excerpts = points.map(point => (point.content_md || "")
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/^#{1,6}\s+.*$/gm, "")
    .replace(/\s+/g, " ").trim()).filter(Boolean);
  const limit = Math.min(320, Math.floor(6000 / Math.max(1, excerpts.length)));
  return excerpts.map(text => text.slice(0, limit));
}

export function pointContext(content: string, limit: number) {
  const mermaid = extractMermaid(content);
  return { content: withoutMermaid(content).slice(0, limit), ...(mermaid.length ? { mermaid } : {}) };
}

export function normalizeStructures(data: unknown, anchor: string): VisualSuggestion[] {
  const structures = (data as { structures?: unknown })?.structures;
  if (!Array.isArray(structures)) throw new Error("结构图评估缺少 structures 数组");
  const suggestions = structures.map(item => ({ ...item, point_id: anchor, visual_type: "svg",
    prompt: [item?.prompt, item?.svg].find(source => typeof source === "string" && visualSvg(source)) ?? structureSvg(item),
    complexity: 0, relationships: 0, benefit: 0 }));
  const rows = normalizeVisualSuggestions({ suggestions }, new Set([anchor]));
  if (structures.length && !rows.length) throw new Error("模型返回的结构图未通过 SVG 或格式校验，请重试");
  return rows.map(item => ({ ...item, overview: true }));
}
