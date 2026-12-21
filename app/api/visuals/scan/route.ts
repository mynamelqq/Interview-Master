import { retryScanStore, saveScanRows, scanStoreError } from "@/lib/visual-scan-store";
import { resolveModelConfig, type AiModelConfig } from "@/lib/ai-model-groups";
import { diagramGuidance } from "@/lib/diagram-guidance";
import { analysisEndpoint, analysisFailure, requestAnalysis } from "@/lib/visual-analysis";
import { visualAdmin } from "@/lib/visual-auth";
import { extractMermaid, isWorthVisualizing, normalizeVisualSuggestions, shouldSkipVisualScan, visualPriority } from "@/lib/visual-enhancement";

export const maxDuration = 300;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

type ScanPoint = { id: string; title: string; content_md: string | null; parent_id: string | null };
type ExistingVisual = { knowledge_point_id: string | null; visual_type: string; title: string; caption: string; source_content: string; replaces_mermaid: boolean };

async function analyze(topic: string, chapter: string, points: ScanPoint[], existing: ExistingVisual[], mermaidOnly: boolean, config: AiModelConfig) {
  const endpoint = analysisEndpoint(config.baseUrl);
  const requestBody = JSON.stringify({ model: config.model, response_format: { type: "json_object" }, messages: [
    { role: "system", content: "你是技术面试知识图解编辑。按章节理解整体结构和知识点之间的关系，只提出能明显降低理解难度的图示。重点检查结构、执行流程、时序、状态变化和关键对比。一个知识点本轮最多一条建议，纯定义或画面只能重复文字时跳过。严格返回 JSON。" },
    { role: "user", content: `
专题：${topic}；章节：${chapter}。

【本次任务】
${mermaidOnly ? "评估输入图的可读性。只有存在明显阅读障碍且能保留关键条件、方向和结果时，才给出简化方案。" : "先找本章最适合用画面解释的机制。即使正文准确易懂，只要图片能让读者直接看见需要在脑中推演的变化，就主动建议 image。优先挑一两个有明显视觉收益的例子，不为凑数给每个方法配图。相同机制只画一次，不重复已有建议。"}
先用一句话写出图要回答的问题，再选择一种表达方式。caption 用一句话说明读图结论，rationale 解释为什么需要这张图。简单定义、清单或只需记住一个结论的内容直接跳过。
仅使用原文支持的机制，不能为缩短图示省略决定结果的前提。按 allowed_visual_type 选择，找不到合适的形式就跳过。

【选择图示形式】
- 需要追踪元素去向、数据形状、分组聚合、拆分合并或执行时机时，优先用手绘示意图（image）。选一组小而具体的输入，用颜色和位置保持元素对应，展示关键步骤及实际输出。比较两种操作时用相同输入并排展示结果，避免只把方法名串成流程框。
- 例如 map 与 flatMap 可以从同一组嵌套数据出发，对照保留分组和展开合并后的结果。短路操作可以突出首次命中的元素，把未访问的后续元素淡化。只在原文涉及相应机制时采用，不额外引入无关示例。
- 如果理解难点在于进程边界、数据归属或组件如何协作，优先用手绘架构图（visual_type 为 image）。
- 架构图的 prompt 以“架构图”开头，围绕一个具体问题安排布局。先画系统边界和核心组件，再突出一条典型请求或数据的路径。静态结构用分区和嵌套表达，无需强加执行顺序。必要时用局部放大解释一个内部机制。
- 例如讲消息队列如何解耦时，可把生产者和消费者放在两侧，把队列画在消息代理内部，用带动词的箭头区分发送与消费。仅在原文有依据时画出确认、重试或持久化，不照搬示例组件。
- mermaid 用于短流程、一个关键判断或简短消息时序。prompt 只给 Mermaid 源码，不加 Markdown 围栏。换行按 JSON 字符串转义一次。
${diagramGuidance}
- table 用于属性差异、适用条件、方案取舍。给出 Markdown 表格，列名简短，每行只比较一个维度。避免把对比拆成多条流程分支。
- image 用于架构边界、内存布局、对象引用、数据结构和空间关系。流程过于复杂时，可选一个关键阶段或前后两个状态对照。prompt 写成可直接作画的中文说明，明确主体、相对位置、必要标签、箭头方向和要突出的一处变化。优先用容器表达包含、用位置表达层级、用同一对象的前后对照表达变化。保持标签简短，不画整页文字、装饰性图标或密集的方框连线。

【评分与输出】

complexity、relationships、benefit 均为 0-5。

complexity：技术机制的理解复杂度。
relationships：用图展示组件关系、元素对应、数据变形或状态演进的价值。
benefit：能明显减少读者逐步推演的负担、直观揭示结果差异或澄清易错关系，可给 4–5 分。仅复述正文、补充装饰或略微方便记忆，最多给 2 分。

benefit 至少 4。优先级 = complexity × 0.4 + relationships × 0.3 + benefit × 0.3。${mermaidOnly ? "优先级至少 3.5。" : "image 优先级至少 3.0，其他类型至少 3.5。"}
没有合适内容返回 {"suggestions":[]}。

严格返回 JSON，不添加其他说明：

{"suggestions":[{
  "point_id":"原始 ID",
  "visual_type":"mermaid|image|table",
  "title":"简洁准确的技术标题",
  "caption":"一行图注",
  "rationale":"解决的具体理解困难",
  "prompt":"详细中文图像描述或 Mermaid 源码或 Markdown 表格",
  "complexity":4,
  "relationships":4,
  "benefit":5
}]}
知识点：${JSON.stringify(points.map(point => ({ id: point.id, title: point.title, content: (point.content_md || "").slice(0, 3000), ...(mermaidOnly ? { mermaid: extractMermaid(point.content_md || "").slice(0, 2) } : {}), allowed_visual_type: existing.filter(visual => visual.knowledge_point_id === point.id).length >= 2 && !mermaidOnly ? "image" : "mermaid|image|table", existing_visuals: existing.filter(visual => visual.knowledge_point_id === point.id).map(visual => ({ type: visual.visual_type, title: visual.title, caption: visual.caption, description: visual.visual_type === "image" ? visual.source_content.slice(0, 700) : visual.source_content.slice(0, 300) })) })))}` },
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
    const { data: existing, error: existingError } = await retryScanStore(() => db.from("knowledge_point_visuals").select("knowledge_point_id,visual_type,title,caption,source_content,replaces_mermaid").eq("topic_id", topic.id));
    if (existingError) throw new Error(`读取已有图示失败：${existingError.message}`);
    const visuals = (existing || []) as ExistingVisual[];
    const sections = (points || []).filter(point => !point.parent_id);
    const eligible = (points || []).filter(point => {
      if (!point.parent_id) return false;
      const pointVisuals = visuals.filter(visual => visual.knowledge_point_id === point.id);
      if (body.mode === "mermaid") return extractMermaid(point.content_md || "").length > 0 && !pointVisuals.some(visual => visual.replaces_mermaid);
      if (extractMermaid(point.content_md || "").length || pointVisuals.some(visual => visual.visual_type === "mermaid")) return false;
      return pointVisuals.length < 2 || pointVisuals.length === 2 && !pointVisuals.some(visual => visual.visual_type === "image");
    });
    const groups = sections.map(section => ({ title: section.title, points: eligible.filter(point => point.parent_id === section.id) }));
    const ungrouped = eligible.filter(point => !sections.some(section => section.id === point.parent_id));
    if (ungrouped.length) groups.push({ title: "其他知识点", points: ungrouped });
    for (const group of groups) for (let start = 0; start < group.points.length; start += 8) {
      if (await cancelled()) return Response.json({ jobId, cancelled: true });
      const chunk = group.points.slice(start, start + 8);
      const suggestions = await analyze(topic.title, group.title, chunk, visuals, body.mode === "mermaid", modelConfig);
      if (await cancelled()) return Response.json({ jobId, cancelled: true });
      const proposed = new Set<string>();
      const rows = suggestions.filter(item => {
        if (!isWorthVisualizing(item, body.mode === "mermaid") || proposed.has(item.point_id)) return false;
        proposed.add(item.point_id);
        const pointVisuals = visuals.filter(visual => visual.knowledge_point_id === item.point_id);
        if (body.mode !== "mermaid" && pointVisuals.length >= 2 && (item.visual_type !== "image" || pointVisuals.some(visual => visual.visual_type === "image"))) return false;
        return !visuals.some(visual => visual.knowledge_point_id === item.point_id && visual.visual_type === item.visual_type && visual.title.trim().toLowerCase() === item.title.trim().toLowerCase());
      }).map(item => ({
        topic_id: topic.id, knowledge_point_id: item.point_id, point_title: chunk.find(point => point.id === item.point_id)?.title || "知识点", visual_type: item.visual_type, title: item.title, caption: item.caption,
        rationale: item.rationale, source_content: item.prompt, priority_score: visualPriority(item.complexity, item.relationships, item.benefit),
        replaces_mermaid: body.mode === "mermaid", status: "pending",
      }));
      if (rows.length) {
        const saved = await saveScanRows(rows, batch => db.from("knowledge_point_visuals")
          .upsert(batch, { onConflict: "id", ignoreDuplicates: true }));
        if (saved.error) throw scanStoreError("保存视觉建议", saved);
        inserted += rows.length;
        const progress = await updateJob({});
        if (progress.error) throw scanStoreError("更新建议数量", progress);
        visuals.push(...rows.map(row => ({ knowledge_point_id: row.knowledge_point_id, visual_type: row.visual_type, title: row.title, caption: row.caption, source_content: row.source_content, replaces_mermaid: row.replaces_mermaid })));
      }
    }
    if (await cancelled()) return Response.json({ jobId, cancelled: true });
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
