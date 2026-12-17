import { resolveModelConfig, type AiModelConfig } from "@/lib/ai-model-groups";
import { visualAdmin } from "@/lib/visual-auth";
import { extractMermaid, isWorthVisualizing, normalizeVisualSuggestions, shouldSkipVisualScan, visualPriority } from "@/lib/visual-enhancement";

export const maxDuration = 300;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

type ScanPoint = { id: string; title: string; content_md: string | null; parent_id: string | null };
type ExistingVisual = { knowledge_point_id: string | null; visual_type: string; title: string; caption: string; source_content: string; replaces_mermaid: boolean };

async function analyze(topic: string, chapter: string, points: ScanPoint[], existing: ExistingVisual[], mermaidOnly: boolean, config: AiModelConfig) {
  const endpoint = `${config.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const requestBody = JSON.stringify({ model: config.model, response_format: { type: "json_object" }, messages: [
    { role: "system", content: "你是技术面试知识图解编辑。按章节理解整体结构和知识点之间的关系，只提出能明显降低理解难度的图示。重点检查结构、执行流程、时序、状态变化和关键对比；已有图示只在缺少不同且必要的视角时补充。一个知识点本轮最多一条建议，纯定义或现有解释足够清楚时不建议。严格返回 JSON。" },
    { role: "user", content: `
专题：${topic}；章节：${chapter}。

【角色定位】
你是一名资深软件架构师、软件开发面试官、
计算机技术教育专家和技术信息可视化设计师。

平台面向软件开发面试学习者，
涵盖 Java、JVM、Redis、MySQL、Spring、
RabbitMQ、并发编程、分布式系统、
计算机网络、操作系统等技术知识。

你的任务是识别值得可视化的知识，
帮助学习者快速理解技术原理、建立记忆模型、
形成面试时能够清晰复述的知识结构。

图示的价值不是装饰正文，
而是解决文字难以直观表达的问题。

【分析模式】
${mermaidOnly ? "只优化已有 Mermaid，只有原图存在明显理解障碍时提出替换建议，replaces_mermaid=true" : "分析章节总览、知识点机制和跨知识点关系，根据知识本身选择最合适的视觉表达方式。"}

【图示选择原则】

image：
优先用于系统架构、内部结构、空间布局、
包含关系、模块职责、对象引用、内存分布、
数据结构、复杂交互和多阶段状态演化。

mermaid：
用于简单线性流程、明确的时序交互、
判断分支和简单状态转换。

table：
用于多维属性对比、技术方案选型、
特性差异、使用条件和优缺点归纳。

不要将具有空间结构、包含关系和内部层级
的复杂架构硬画成 Mermaid。

【面试学习价值】

优先为以下内容提供图示：
- 高频面试考点的核心技术机制。
- 难以通过纯文字建立心理模型的知识。
- 容易混淆或产生错误理解的模块关系。
- 涉及底层实现、执行过程和状态变化的机制。
- 能帮助学习者组织面试回答的知识结构。
- 能串联多个知识点的章节总览。

每张图至少解决一个具体的认知困难。
不为增加图片数量而建议配图。
不将简单定义、概念列表直接转换为图片。

【图像表达方式】

根据知识特征灵活选择：

1. 架构分层图：
展示系统组成、职责、层级和边界。

2. 内部剖面图：
展示内存布局、数据结构和底层组成。

3. 执行路径图：
展示请求、数据、消息或调用的流转过程。

4. 状态演化图：
展示执行前后及关键阶段的状态变化。

5. 对象关系图：
展示对象引用、依赖、代理、持有关系。

6. 局部放大图：
展示整体结构和关键底层实现细节。

7. 系统拓扑图：
展示分布式节点、通信、复制和路由关系。

8. 概念模型图：
通过准确的视觉模型解释抽象技术机制。

不要使用统一的方框卡片模板。
根据知识结构决定画面布局。

【图像内容要求】

若建议 image，prompt 必须明确：

- 图像要解决的核心理解困难。
- 最适合的图像表达方式。
- 画面构图、分区与阅读顺序。
- 各模块的位置、内部组成和职责。
- 模块之间的包含、依赖、引用和连接关系。
- 数据流、控制流、事件或状态变化方向。
- 不同箭头、连线和边框的具体语义。
- 必须出现的准确中文标签及技术术语。
- 需要高亮的核心机制和执行路径。
- 学习者看完图后应掌握的核心结论。

复杂执行过程可以使用编号引导阅读。
必要时使用前后状态对照或局部放大。

优先通过图形、空间关系、结构变化
和执行路径表达机制，不堆砌文字。

不添加正文没有的技术机制。
不擅自补全缺失的技术细节。
不为了画面美观改变真实技术逻辑。


【评分与输出】

complexity、relationships、benefit 均为 0-5。

complexity：技术机制的理解复杂度。
relationships：模块关系的可视化价值。
benefit：图示对面试理解、记忆和复述的帮助。

仅当 benefit 至少 4 且优先级至少 3.5 时建议。
没有合适内容返回 {"suggestions":[]}。

严格返回 JSON，不添加其他说明：

{"suggestions":[{
  "point_id":"原始 ID",
  "visual_type":"mermaid|image|table",
  "title":"简洁准确的技术标题",
  "caption":"一行图注",
  "rationale":"解决的具体理解困难及与已有图示的区别",
  "prompt":"详细中文图像描述或 Mermaid 源码或 Markdown 表格",
  "complexity":4,
  "relationships":4,
  "benefit":5,
  "replaces_mermaid":false
}]}。。知识点：${JSON.stringify(points.map(point => ({ id: point.id, title: point.title, content: (point.content_md || "").slice(0, 3000), mermaid: extractMermaid(point.content_md || "").slice(0, 2), allowed_visual_type: existing.filter(visual => visual.knowledge_point_id === point.id).length >= 2 && !mermaidOnly ? "image" : "mermaid|image|table", existing_visuals: existing.filter(visual => visual.knowledge_point_id === point.id).map(visual => ({ type: visual.visual_type, title: visual.title, caption: visual.caption, description: visual.visual_type === "image" ? visual.source_content.slice(0, 700) : visual.source_content.slice(0, 300) })) })))}` },
  ] });
  let response: Response | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: requestBody,
        signal: AbortSignal.timeout(180000),
      });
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
  if (!response.ok) throw new Error(`视觉分析请求失败（${response.status}）：${(await response.text()).slice(0, 300)}`);
  const payload = await response.json();
  const raw = payload.choices?.[0]?.message?.content;
  if (typeof raw !== "string") throw new Error("视觉分析模型未返回 JSON");
  return normalizeVisualSuggestions(JSON.parse(raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")), new Set(points.map(point => point.id)));
}

export async function POST(request: Request) {
  const access = await visualAdmin(request);
  if (access.error) return access.error;
  const { db, userId } = access;
  let body: { topicId?: string; mode?: "topic" | "library" | "mermaid"; jobId?: string; force?: boolean; groupId?: string };
  try { body = await request.json(); } catch { return Response.json({ error: "请求格式错误" }, { status: 400 }); }
  if (!body?.topicId || !uuid.test(body.topicId) || !["topic", "library", "mermaid"].includes(body.mode || "")) return Response.json({ error: "扫描参数无效" }, { status: 400 });
  if (body.groupId !== undefined && typeof body.groupId !== "string") return Response.json({ error: "模型分组无效" }, { status: 400 });
  const { data: topic, error: topicError } = await db.from("topics").select("id,title").eq("id", body.topicId).single();
  if (topicError || !topic) return Response.json({ error: "找不到专题" }, { status: 404 });
  let modelConfig: AiModelConfig;
  try { modelConfig = await resolveModelConfig(db, userId, body.groupId); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "模型分组不可用" }, { status: 400 }); }
  const scanKind = body.mode === "mermaid" ? "mermaid" : "general";
  if (body.mode !== "topic") {
    const { data: previous, error: historyError } = await db.from("visual_topic_scans").select("topic_id").eq("topic_id", topic.id).eq("scan_mode", scanKind).maybeSingle();
    if (historyError) return Response.json({ error: historyError.message }, { status: 503 });
    if (shouldSkipVisualScan(body.mode || "topic", !!previous, body.force === true)) return Response.json({ skipped: true, reason: "这个专题已扫描，未重复调用模型" });
  }
  const { data: points, error: pointsError } = await db.from("knowledge_points").select("id,title,content_md,parent_id").eq("topic_id", topic.id).order("sort_order");
  if (pointsError) return Response.json({ error: pointsError.message }, { status: 503 });
  let jobId = body.jobId;
  if (jobId) {
    if (!uuid.test(jobId)) return Response.json({ error: "任务 ID 无效" }, { status: 400 });
    const { data: job } = await db.from("visual_enhancement_jobs").select("id,scan_mode,status").eq("id", jobId).eq("user_id", userId).maybeSingle();
    if (!job || job.scan_mode !== body.mode || job.status !== "running") return Response.json({ error: "扫描任务不可用" }, { status: 409 });
  } else {
    const { data: job, error: jobError } = await db.from("visual_enhancement_jobs").insert({ user_id: userId, topic_id: topic.id, scan_mode: body.mode, status: "running" }).select("id").single();
    if (jobError || !job) return Response.json({ error: jobError?.message || "创建扫描任务失败" }, { status: 503 });
    jobId = job.id;
  }
  async function cancelled() {
    if (!body.jobId) return false;
    const { data: job } = await db.from("visual_enhancement_jobs").select("status").eq("id", jobId).maybeSingle();
    return job?.status === "cancelled";
  }
  try {
    const { data: existing, error: existingError } = await db.from("knowledge_point_visuals").select("knowledge_point_id,visual_type,title,caption,source_content,replaces_mermaid").eq("topic_id", topic.id);
    if (existingError) throw new Error(`读取已有图示失败：${existingError.message}`);
    const visuals = (existing || []) as ExistingVisual[];
    const sections = (points || []).filter(point => !point.parent_id);
    const eligible = (points || []).filter(point => {
      if (!point.parent_id) return false;
      const pointVisuals = visuals.filter(visual => visual.knowledge_point_id === point.id);
      if (body.mode === "mermaid") return extractMermaid(point.content_md || "").length > 0 && !pointVisuals.some(visual => visual.replaces_mermaid);
      return pointVisuals.length < 2 || pointVisuals.length === 2 && !pointVisuals.some(visual => visual.visual_type === "image");
    });
    const groups = sections.map(section => ({ title: section.title, points: eligible.filter(point => point.parent_id === section.id) }));
    const ungrouped = eligible.filter(point => !sections.some(section => section.id === point.parent_id));
    if (ungrouped.length) groups.push({ title: "其他知识点", points: ungrouped });
    let inserted = 0;
    for (const group of groups) for (let start = 0; start < group.points.length; start += 8) {
      if (await cancelled()) return Response.json({ jobId, cancelled: true });
      const chunk = group.points.slice(start, start + 8);
      const suggestions = await analyze(topic.title, group.title, chunk, visuals, body.mode === "mermaid", modelConfig);
      if (await cancelled()) return Response.json({ jobId, cancelled: true });
      const proposed = new Set<string>();
      const rows = suggestions.filter(item => {
        if (!isWorthVisualizing(item) || proposed.has(item.point_id)) return false;
        proposed.add(item.point_id);
        const pointVisuals = visuals.filter(visual => visual.knowledge_point_id === item.point_id);
        if (body.mode !== "mermaid" && pointVisuals.length >= 2 && (item.visual_type !== "image" || pointVisuals.some(visual => visual.visual_type === "image"))) return false;
        return !visuals.some(visual => visual.knowledge_point_id === item.point_id && visual.visual_type === item.visual_type && visual.title.trim().toLowerCase() === item.title.trim().toLowerCase());
      }).map(item => ({
        topic_id: topic.id, knowledge_point_id: item.point_id, point_title: chunk.find(point => point.id === item.point_id)?.title || "知识点", visual_type: item.visual_type, title: item.title, caption: item.caption,
        rationale: item.rationale, source_content: item.prompt, priority_score: visualPriority(item.complexity, item.relationships, item.benefit),
        replaces_mermaid: body.mode === "mermaid" || item.replaces_mermaid, status: "pending",
      }));
      if (rows.length) {
        const { error } = await db.from("knowledge_point_visuals").insert(rows);
        if (error) throw new Error(`保存视觉建议失败：${error.message}`);
        inserted += rows.length;
        visuals.push(...rows.map(row => ({ knowledge_point_id: row.knowledge_point_id, visual_type: row.visual_type, title: row.title, caption: row.caption, source_content: row.source_content, replaces_mermaid: row.replaces_mermaid })));
      }
    }
    if (await cancelled()) return Response.json({ jobId, cancelled: true });
    const pointCount = (points || []).filter(point => point.parent_id).length;
    const { error: recordError } = await db.from("visual_topic_scans").upsert({ topic_id: topic.id, scan_mode: scanKind, scanned_at: new Date().toISOString(), point_count: pointCount, suggestion_count: inserted }, { onConflict: "topic_id,scan_mode" });
    if (recordError) throw new Error(`记录专题扫描状态失败：${recordError.message}`);
    if (!body.jobId) await db.from("visual_enhancement_jobs").update({ status: "completed", scanned_topics: 1, suggested_count: inserted, updated_at: new Date().toISOString() }).eq("id", jobId);
    else {
      const { data: job } = await db.from("visual_enhancement_jobs").select("scanned_topics,suggested_count").eq("id", jobId).single();
      await db.from("visual_enhancement_jobs").update({ scanned_topics: (job?.scanned_topics || 0) + 1, suggested_count: (job?.suggested_count || 0) + inserted, updated_at: new Date().toISOString() }).eq("id", jobId);
    }
    return Response.json({ jobId, scanned: pointCount, suggested: inserted });
  } catch (error) {
    if (await cancelled()) return Response.json({ jobId, cancelled: true });
    await db.from("visual_enhancement_jobs").update({ status: "failed", error_message: error instanceof Error ? error.message.slice(0, 500) : "扫描失败", updated_at: new Date().toISOString() }).eq("id", jobId);
    return Response.json({ error: error instanceof Error ? error.message : "扫描失败", jobId }, { status: 502 });
  }
}
