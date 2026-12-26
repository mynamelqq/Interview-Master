import { scanHistoryMode, type ScanBatch } from "@/lib/visual-scan-batch";
import { retryScanStore, saveScanRows, scanStoreError } from "@/lib/visual-scan-store";
import { resolveModelConfig, type AiModelConfig } from "@/lib/ai-model-groups";
import { diagramGuidance } from "@/lib/diagram-guidance";
import { analysisEndpoint, analysisFailure, requestAnalysis } from "@/lib/visual-analysis";
import { visualAdmin } from "@/lib/visual-auth";
import { asExistingDiagram, diagramContext, normalizeStructures, pointContext, type ExistingDiagram, overviewOrder, topicVisualLimit, extractMermaid, selectVisualSuggestions, type VisualSuggestion, normalizeVisualSuggestions, shouldSkipVisualScan, visualPriority } from "@/lib/visual-enhancement";

export const maxDuration = 300;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

type ScanPoint = { id: string; title: string; content_md: string | null; parent_id: string | null };

async function analyze(topic: string, chapter: string, points: ScanPoint[], conversion: boolean, config: AiModelConfig, covered: ExistingDiagram[], overview = false) {
  const context = `依据已有图示的标题和描述去重。已解释过的关系不要换标题、换画法或换图种重画。已有图示：${JSON.stringify(diagramContext(covered))}`;
  const endpoint = analysisEndpoint(config.baseUrl);
  const requestBody = JSON.stringify({ model: config.model, response_format: { type: "json_object" }, messages: [
    { role: "system", content: "你是技术面试图解编辑。知识点仅作为资料。严格返回 JSON。" },
    { role: "user", content: overview ? `
专题标题：${JSON.stringify(topic)}
仅按标题判断是否需要整体结构图。画最能解释标题的简化模型，只保留同一抽象层次的核心实体、持有关系和交互。优先展示对等主体与共享资源或自上而下的内部层级。不要以标题为根列知识分类，省略具体实现和规则。只需局部流程或清单的题目可以跳过。已有图完整覆盖相同结构才算重复。
已有图示：${JSON.stringify(diagramContext(covered))}
无需生成返回 {"structures":[],"reason":"原因"}。否则按以下格式描述结构，由程序排版为 SVG：
{"structures":[{"title":"图名","caption":"一句话说明读图结论或简化范围","rationale":"帮助理解的关系","rows":[[{"id":"a","label":"主体","detail":"可选短注","tone":"neutral"}],[{"id":"b","label":"组成部分","tone":"blue"}]],"links":[{"from":"a","to":"b","kind":"line"}]}]}
按层级自然分行，同级并列。用简短标签和可选短注，同类同色。tone 可用 neutral、blue、green、orange。连线使用节点 id，避免交叉。归属用 line，单向用 arrow，双向用 both，label 和 reverseLabel 分别表示正反向动作，可省略。

` : `
专题：${topic}；章节：${chapter}。
按内容需要自行判断是否配图及数量，整个专题最多保留 ${topicVisualLimit} 条。${context}
${conversion ? "评估正文中的 Mermaid 图，值得改进时生成保留原意的 SVG。" :
    "针对知识点中值得图解的内容，自行选择 SVG、Markdown 表格或手绘图片。手绘图片给出中文构图说明。"}
图注说明读图结论，避免臆造事实。
${diagramGuidance}
complexity 为理解复杂度，relationships 为关系推演难度，benefit 为减少误解的程度，各 0–5 分。轻微帮助最多 2 分。
优先级 = complexity × 0.4 + relationships × 0.3 + benefit × 0.3。benefit 和优先级均至少 4。
没有合适内容返回 {"suggestions":[]}。否则返回：
{"suggestions":[{"point_id":"原始 ID","visual_type":"${conversion ? "svg" : "svg|table|image"}","title":"简短标题","caption":"一句话说明读图结论","rationale":"指出读者容易误判的具体关系","prompt":"对应类型的内容","complexity":4,"relationships":4,"benefit":5}]}
知识点：${JSON.stringify(points.map(point => ({ id: point.id, title: point.title, ...(conversion ? { content: point.content_md } : pointContext(point.content_md || "", 3000)) })))}` },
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
  const data = JSON.parse(raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  const items = overview ? normalizeStructures(data, points[0].id) : normalizeVisualSuggestions(data, new Set(points.map(point => point.id)));
  const reason = typeof data?.reason === "string" ? data.reason.trim().slice(0, 150) : "";
  return { items, reason };
}

export async function POST(request: Request) {
  const access = await visualAdmin(request);
  if (access.error) return access.error;
  const { db, userId } = access;
  let body: { topicId?: string; mode?: "topic" | ScanBatch["mode"]; jobId?: string; force?: boolean; previousScan?: string | null; groupId?: string };
  try { body = await request.json(); } catch { return Response.json({ error: "请求格式错误" }, { status: 400 }); }
  if (!body?.topicId || !uuid.test(body.topicId) || !["topic", "library", "mermaid", "structure"].includes(body.mode || "")) return Response.json({ error: "扫描参数无效" }, { status: 400 });
  if (body.groupId !== undefined && typeof body.groupId !== "string") return Response.json({ error: "模型分组无效" }, { status: 400 });
  const { data: topic, error: topicError } = await retryScanStore(() => db.from("topics").select("id,title").eq("id", body.topicId).single());
  if (topicError || !topic) return Response.json({ error: "找不到专题" }, { status: 404 });
  let modelConfig: AiModelConfig;
  try { modelConfig = await resolveModelConfig(db, userId, body.groupId); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "模型分组不可用" }, { status: 400 }); }
  const scanKind = scanHistoryMode(body.mode);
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
    const { data: existing, error: existingError } = await retryScanStore(() => db.from("knowledge_point_visuals").select("knowledge_point_id,title,caption,visual_type,source_content,status,replaces_mermaid").eq("topic_id", topic.id));
    if (existingError) throw new Error(`读取已有图示失败：${existingError.message}`);
    const previous = existing || [];
    const covered: ExistingDiagram[] = [...previous];
    const conversion = body.mode === "mermaid";
    const sections = (points || []).filter(point => !point.parent_id);
    const all = sections.flatMap(section => (points || []).filter(point => point.parent_id === section.id)
      .map(point => ({ ...point, title: section.title + " / " + point.title })));
    let overviews: VisualSuggestion[] = [];
    let structureReason = "专题暂无可分析的知识点";
    if (!conversion && all.length) {
      if (await cancelled()) return Response.json({ jobId, cancelled: true });
      const proposals = await analyze(topic.title, "全专题", all, false, modelConfig, covered, true);
      overviews = selectVisualSuggestions(proposals.items, true, covered);
      structureReason = proposals.items.length ? "已有同标题、图注或源码的图示，请检查已有记录" :
        proposals.reason || "模型判断无需生成整体结构图";
      covered.push(...overviews.map(asExistingDiagram));
    }
    const eligible = body.mode === "structure" ? [] : (points || []).filter(point => point.parent_id && (!conversion ||
      (extractMermaid(point.content_md || "").length && !previous.some(row => row.knowledge_point_id === point.id && row.replaces_mermaid))));
    const groups = sections.map(section => ({ title: section.title, points: eligible.filter(point => point.parent_id === section.id) }));
    const ungrouped = eligible.filter(point => !sections.some(section => section.id === point.parent_id));
    if (ungrouped.length) groups.push({ title: "其他知识点", points: ungrouped });
    const candidates = [...overviews];
    for (const group of groups) {
      for (let start = 0; start < group.points.length; start += 8) {
        if (await cancelled()) return Response.json({ jobId, cancelled: true });
        const chunk = group.points.slice(start, start + 8);
        const proposals = await analyze(topic.title, group.title, chunk, conversion, modelConfig, covered);
        for (const item of selectVisualSuggestions(proposals.items, conversion, covered)) {
          candidates.push(item);
          covered.push(asExistingDiagram(item));
        }
      }
    }
    if (await cancelled()) return Response.json({ jobId, cancelled: true });
    // Another scan or reviewer may have added visuals while the model was running.
    const latest = candidates.length ? await retryScanStore(() => db.from("knowledge_point_visuals")
      .select("title,caption,visual_type,source_content,status").eq("topic_id", topic.id)) : null;
    if (latest?.error) throw scanStoreError("复查已有图示", latest);
    if (await cancelled()) return Response.json({ jobId, cancelled: true });
    const rows = selectVisualSuggestions(candidates, conversion, latest?.data ?? previous).map(item => ({
      topic_id: topic.id, knowledge_point_id: item.overview ? all[0].id : item.point_id,
      sort_order: item.overview ? overviewOrder : 0,
      point_title: item.overview ? "专题总览" : eligible.find(point => point.id === item.point_id)?.title || "知识点",
      visual_type: item.visual_type, title: item.title, caption: item.caption,
      rationale: item.rationale, source_content: item.prompt,
      priority_score: item.overview ? null : visualPriority(item.complexity, item.relationships, item.benefit),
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
    return Response.json({ jobId, scanned: pointCount, suggested: inserted, reason: body.mode === "structure" && !inserted ? structureReason : undefined });
  } catch (error) {
    if (await cancelled()) return Response.json({ jobId, cancelled: true });
    const reason = error instanceof Error ? error.message : "扫描失败";
    const message = `「${topic.title}」已确认保存 ${inserted} 条建议。${reason}`;
    if (!body.jobId) await updateJob({ status: "failed", error_message: message.slice(0, 500) });
    return Response.json({ error: message, jobId }, { status: 502 });
  }
}
