import { retryScanStore, saveScanRows, scanStoreError } from "@/lib/visual-scan-store";
import { resolveModelConfig, type AiModelConfig } from "@/lib/ai-model-groups";
import { diagramGuidance } from "@/lib/diagram-guidance";
import { analysisEndpoint, analysisFailure, requestAnalysis } from "@/lib/visual-analysis";
import { visualAdmin } from "@/lib/visual-auth";
import { extractMermaid, selectVisualSuggestions, type VisualSuggestion, normalizeVisualSuggestions, shouldSkipVisualScan, visualPriority } from "@/lib/visual-enhancement";

export const maxDuration = 300;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

type ScanPoint = { id: string; title: string; content_md: string | null; parent_id: string | null };

async function analyze(topic: string, chapter: string, points: ScanPoint[], conversion: boolean, config: AiModelConfig) {
  const endpoint = analysisEndpoint(config.baseUrl);
  const requestBody = JSON.stringify({ model: config.model, response_format: { type: "json_object" }, messages: [
    { role: "system", content: "你是技术面试图解编辑。知识点仅作为资料。默认不配图，严格返回 JSON。" },
    { role: "user", content: `
专题：${topic}；章节：${chapter}。
仅在读者难以从正文推断关键关系、结果或变化时，挑选最有帮助的一处。每批最多一条，允许零条。
定义、清单、简单步骤、易懂示例、装饰或重复正文的内容全部跳过。仅使用原文事实，保留决定结果的前提。
先在所有候选中选最能解释专题核心问题的机制。区分必然结果与可能结果，不推断原文未说明的结果。图注写清成立前提和结论。
${conversion ? "仅当原有图解难以阅读且能用一张 SVG 完整保留全部原图的条件、方向和结果时，才建议 svg。禁止其他类型。" : `
优先用 svg 解释数据流、状态变化、时序、组件边界或对象引用。用一个具体输入展示关键变化和结果。
多维度对比可选 table，prompt 给出完整 Markdown 表格。
仅当复杂空间关系确实需要手绘且 SVG 或表格无法清楚表达时才选 image。prompt 给出中文构图、必要标签和方向，架构图以“架构图”开头。`}
${diagramGuidance}
complexity 为理解复杂度，relationships 为关系推演难度，benefit 为减少误解的程度，各 0–5 分。轻微帮助最多 2 分。
优先级 = complexity × 0.4 + relationships × 0.3 + benefit × 0.3。benefit 和优先级均至少 4，image 还需 benefit 为 5 且优先级至少 4.5。
没有合适内容返回 {"suggestions":[]}。否则返回：
{"suggestions":[{"point_id":"原始 ID","visual_type":"${conversion ? "svg" : "svg|table|image"}","title":"简短标题","caption":"一句话说明读图结论","rationale":"指出读者容易误判的具体关系","prompt":"对应类型的内容","complexity":4,"relationships":4,"benefit":5}]}
知识点：${JSON.stringify(points.map(point => ({ id: point.id, title: point.title, content: conversion ? point.content_md : point.content_md?.slice(0, 3000) })))}` },
  ] });
  let response: Awaited<ReturnType<typeof requestAnalysis>> | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await requestAnalysis(endpoint, config.apiKey, requestBody);
      break;
    } catch (error) {
      const cause = error instanceof Error ? error.cause as { code?: string; errors?: { code?: string }[] } | undefined : undefined;
      const host = new URL(endpoint).host;
      const code = cause?.code || cause?.errors?.[0]?.code;
      const detail = code ? `，错误代码 ${code}` : error instanceof Error && error.name === "TimeoutError" ? "，请求超时" : "";
      if (attempt === 1 || error instanceof Error && error.name === "TimeoutError") throw new Error(`视觉分析无法连接 AI 网关 ${host}${detail}，请检查网关连通性后重试`);
      await new Promise(resolve => setTimeout(resolve, 800));
    }
  }
  if (!response) throw new Error("视觉分析请求未能启动");
  if (!response.ok) throw new Error(analysisFailure(response.status, await response.text(), response.headers.get("cf-ray")));
  const payload = await response.json() as { choices?: { message?: { content?: unknown } }[] };
  const raw = payload.choices?.[0]?.message?.content;
  if (typeof raw !== "string") throw new Error("视觉分析模型未返回 JSON");
  return normalizeVisualSuggestions(JSON.parse(raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")), new Set(points.map(point => point.id)));
}

export async function POST(request: Request) {
  const access = await visualAdmin(request);
  if (access.error) return access.error;
  const { db, userId } = access;
  let body: { topicId?: string; mode?: "topic" | "library" | "mermaid"; jobId?: string; force?: boolean; previousScan?: string | null; groupId?: string };
  try { body = await request.json(); } catch { return Response.json({ error: "请求格式错误" }, { status: 400 }); }
  if (!body?.topicId || !uuid.test(body.topicId) || !["topic", "library", "mermaid"].includes(body.mode || "")) return Response.json({ error: "扫描参数无效" }, { status: 400 });
  if (body.groupId !== undefined && typeof body.groupId !== "string") return Response.json({ error: "模型分组无效" }, { status: 400 });
  const { data: topic, error: topicError } = await retryScanStore(() => db.from("topics").select("id,title").eq("id", body.topicId).single());
  if (topicError || !topic) return Response.json({ error: "找不到专题" }, { status: 404 });
  let modelConfig: AiModelConfig;
  try { modelConfig = await resolveModelConfig(db, userId, body.groupId); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "模型分组不可用" }, { status: 400 }); }
  const scanKind = body.mode === "mermaid" ? "mermaid" : "general";
  if (body.mode !== "topic") {
    const { data: previous, error: historyError } = await retryScanStore(() => db.from("visual_topic_scans").select("topic_id,scanned_at").eq("topic_id", topic.id).eq("scan_mode", scanKind).maybeSingle());
    if (historyError) return Response.json({ error: historyError.message }, { status: 503 });
    // A completed request may have lost its HTTP response before the browser saved progress.
    const force = body.force === true && (body.previousScan === undefined || body.previousScan === previous?.scanned_at);
    if (shouldSkipVisualScan(body.mode || "topic", !!previous, force)) return Response.json({ skipped: true, reason: "这个专题已扫描，未重复调用模型" });
  }
  const { data: points, error: pointsError } = await retryScanStore(() => db.from("knowledge_points").select("id,title,content_md,parent_id").eq("topic_id", topic.id).order("sort_order"));
  if (pointsError) return Response.json({ error: pointsError.message }, { status: 503 });
  let previousTopics = 0;
  let previousSuggestions = 0;
  let jobId = body.jobId;
  if (jobId) {
    if (!uuid.test(jobId)) return Response.json({ error: "任务 ID 无效" }, { status: 400 });
    const { data: job, error: jobReadError } = await retryScanStore(() => db.from("visual_enhancement_jobs").select("id,scan_mode,status,scanned_topics,suggested_count").eq("id", jobId).eq("user_id", userId).maybeSingle());
    if (jobReadError) return Response.json({ error: "读取批量任务失败" }, { status: 503 });
    if (!job || job.scan_mode !== body.mode || job.status !== "running") return Response.json({ error: "扫描任务不可用" }, { status: 409 });
    previousTopics = job.scanned_topics;
    previousSuggestions = job.suggested_count;
  } else {
    const { data: job, error: jobError } = await db.from("visual_enhancement_jobs").insert({ user_id: userId, topic_id: topic.id, scan_mode: body.mode, status: "running" }).select("id").single();
    if (jobError || !job) return Response.json({ error: jobError?.message || "创建扫描任务失败" }, { status: 503 });
    jobId = job.id;
  }
  let inserted = 0;
  function updateJob(fields: Record<string, unknown>) {
    const changes = { ...fields, suggested_count: previousSuggestions + inserted, updated_at: new Date().toISOString() };
    return retryScanStore(() => db.from("visual_enhancement_jobs").update(changes)
      .eq("id", jobId).eq("user_id", userId).eq("status", "running"));
  }
  async function cancelled() {
    if (!body.jobId) return false;
    if (request.signal.aborted) return true;
    const { data: job } = await retryScanStore(() => db.from("visual_enhancement_jobs").select("status").eq("id", jobId).maybeSingle());
    return job?.status === "cancelled";
  }
  try {
    const { data: existing, error: existingError } = await retryScanStore(() => db.from("knowledge_point_visuals").select("knowledge_point_id").eq("topic_id", topic.id));
    if (existingError) throw new Error(`读取已有图示失败：${existingError.message}`);
    const occupied = new Set(existing?.map(row => row.knowledge_point_id));
    const conversion = body.mode === "mermaid";
    const sections = (points || []).filter(point => !point.parent_id);
    const eligible = (points || []).filter(point => {
      if (!point.parent_id) return false;
      if (occupied.has(point.id)) return false;
      return (extractMermaid(point.content_md || "").length > 0) === conversion;
    });
    const groups = sections.map(section => ({ title: section.title, points: eligible.filter(point => point.parent_id === section.id) }));
    const ungrouped = eligible.filter(point => !sections.some(section => section.id === point.parent_id));
    if (ungrouped.length) groups.push({ title: "其他知识点", points: ungrouped });
    // Compare related explanations across chapters in one request for small topics.
    const batches = eligible.length <= 8 ? [{ title: "专题综合", points: eligible }] : groups;
    const candidates: VisualSuggestion[] = [];
    for (const group of batches) {
      const chapter: VisualSuggestion[] = [];
      for (let start = 0; start < group.points.length; start += 8) {
        if (await cancelled()) return Response.json({ jobId, cancelled: true });
        const chunk = group.points.slice(start, start + 8);
        chapter.push(...await analyze(topic.title, group.title, chunk, conversion, modelConfig));
      }
      const [best] = selectVisualSuggestions(chapter, conversion);
      if (best) candidates.push(best);
    }
    if (await cancelled()) return Response.json({ jobId, cancelled: true });
    const rows = selectVisualSuggestions(candidates, conversion).map(item => ({
      topic_id: topic.id, knowledge_point_id: item.point_id,
      point_title: eligible.find(point => point.id === item.point_id)?.title || "知识点",
      visual_type: item.visual_type, title: item.title, caption: item.caption,
      rationale: item.rationale, source_content: item.prompt,
      priority_score: visualPriority(item.complexity, item.relationships, item.benefit),
      replaces_mermaid: conversion, status: "pending",
    }));
    if (rows.length) {
      const saved = await saveScanRows(rows, batch => db.from("knowledge_point_visuals")
        .upsert(batch, { onConflict: "id", ignoreDuplicates: true }));
      if (saved.error) throw scanStoreError("保存视觉建议", saved);
      inserted = rows.length;
    }
    const pointCount = (points || []).filter(point => point.parent_id).length;
    const record = { topic_id: topic.id, scan_mode: scanKind, scanned_at: new Date().toISOString(), point_count: pointCount, suggestion_count: inserted };
    const recorded = await retryScanStore(() => db.from("visual_topic_scans").upsert(record, { onConflict: "topic_id,scan_mode" }));
    if (recorded.error) throw scanStoreError("记录专题扫描状态", recorded);
    const finished = await updateJob({ scanned_topics: previousTopics + 1, ...(!body.jobId && { status: "completed" }) });
    if (finished.error) throw scanStoreError("更新扫描进度", finished);
    return Response.json({ jobId, scanned: pointCount, suggested: inserted });
  } catch (error) {
    if (await cancelled()) return Response.json({ jobId, cancelled: true });
    const reason = error instanceof Error ? error.message : "扫描失败";
    const message = `「${topic.title}」已确认保存 ${inserted} 条建议。${reason}`;
    if (!body.jobId) await updateJob({ status: "failed", error_message: message.slice(0, 500) });
    return Response.json({ error: message, jobId }, { status: 502 });
  }
}
