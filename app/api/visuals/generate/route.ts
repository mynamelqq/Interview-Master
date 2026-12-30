import { resolveImageModelConfig, type AiImageModelConfig } from "@/lib/ai-model-groups";
import { visualAdmin } from "@/lib/visual-auth";
import { detectImageFormat, imageBase64, imageGenerationBody, imagePayloadError, imageResponseDiagnostic, imageResultUrl, isDashscopeImageEndpoint } from "@/lib/visual-enhancement";
import { after } from "next/server";
import { qiniu, qiniuEnabled, removeDiagram } from "@/lib/qiniu";
import { visualWebp } from "@/lib/visual-webp";

export const maxDuration = 300;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export async function POST(request: Request) {
  const access = await visualAdmin(request);
  if (access.error) return access.error;
  const { db } = access;
  let body: { visualId?: string; prompt?: string; groupId?: string };
  try { body = await request.json(); } catch { return Response.json({ error: "请求格式错误" }, { status: 400 }); }
  if (!body?.visualId || !uuid.test(body.visualId) || body.prompt !== undefined && (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 3000)) {
    return Response.json({ error: "图片参数无效" }, { status: 400 });
  }
  if (body.groupId !== undefined && typeof body.groupId !== "string") {
    return Response.json({ error: "视觉模型分组无效" }, { status: 400 });
  }
  const { data: visual, error: visualError } = await db.from("knowledge_point_visuals").select("id,topic_id,knowledge_point_id,visual_type,title,source_content,storage_path,generation_status").eq("id", body.visualId).single();
  if (visualError || !visual) return Response.json({ error: "找不到视觉建议" }, { status: 404 });
  if (visual.visual_type !== "image") return Response.json({ error: "这条建议不是图片" }, { status: 400 });
  if (!visual.knowledge_point_id) return Response.json({ error: "请先把图示重新关联到知识点" }, { status: 409 });
  if (visual.generation_status === "running") return Response.json({ error: "图片正在生成" }, { status: 409 });
  let imageConfig: AiImageModelConfig;
  try { imageConfig = await resolveImageModelConfig(db, access.userId, body.groupId); }
  catch (error) {
    const status = !body.groupId || body.groupId === "env" ? 503 : 400;
    return Response.json({ error: error instanceof Error ? error.message : "视觉模型分组不可用" }, { status });
  }
  const { endpoint, model, apiKey: key } = imageConfig;
  const prompt = (body.prompt || visual.source_content).trim();
  if (!prompt) return Response.json({ error: "请先填写图片描述" }, { status: 400 });
  const architectureGuide = /架构|拓扑|内存区域|组成|层级|模块关系|组件协作|系统边界|调用链路|数据流向/.test(`${visual.title} ${prompt}`)
    ? "\n按技术架构讲解图绘制。用留白和浅色边界区分不同系统，用嵌套表示组件归属。核心组件在视觉中心，每个组件标名称，必要时附一个简短的职责短语。有交互时沿一条主路径组织布局，箭头旁用动词说明具体动作，次要依赖弱化。仅有包含关系时不画箭头。严格依据描述，不自行增加中间件、链路或部署节点。"
    : "";
  const { data: imageJob, error: jobError } = await db.from("visual_enhancement_jobs").insert({ user_id: access.userId, topic_id: visual.topic_id, visual_id: visual.id, scan_mode: "image", status: "running" }).select("id").single();
  if (jobError || !imageJob) return Response.json({ error: jobError?.message || "创建图片任务失败" }, { status: 503 });
  const { data: started, error: startError } = await db.from("knowledge_point_visuals").update({ generation_status: "running", generation_error: null, source_content: prompt, updated_at: new Date().toISOString() }).eq("id", visual.id).neq("generation_status", "running").select("id").maybeSingle();
  if (startError || !started) {
    await db.from("visual_enhancement_jobs").delete().eq("id", imageJob.id);
    return Response.json({ error: startError?.message || "图片正在生成" }, { status: startError ? 503 : 409 });
  }
  after(async () => {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(imageGenerationBody(model, `${prompt}${architectureGuide}\n画面风格：手绘讲解风，浅色纸张底色，清晰技术关系与箭头，适量中文标签，易读且准确。先让读者看到一个核心关系，用一种强调色标出关键对象或变化。关联标签贴近主体，连线不穿过文字，避免交叉。保留充足留白，不重复绘制标题、图注和解释段落。中文标签简短清晰、字号足够大，兼顾手机阅读。根据内容安排横向或纵向布局，不为填满画面添加装饰。`, isDashscopeImageEndpoint(endpoint))),
        signal: AbortSignal.timeout(240000),
      });
      const responseText = await response.text();
      let payload: Record<string, unknown> = {};
      try { payload = JSON.parse(responseText) as Record<string, unknown>; } catch { /* 上游可能返回纯文本或 HTML。 */ }
      if (!response.ok) {
        const upstreamError = payload.error && typeof payload.error === "object" ? payload.error as Record<string, unknown> : null;
        const detail = typeof upstreamError?.message === "string" ? upstreamError.message : typeof payload.message === "string" ? payload.message : typeof payload.code === "string" ? payload.code : responseText.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        throw new Error(`图片生成失败（${response.status}）：${detail.slice(0, 250) || "上游未返回错误详情"}`);
      }
      const payloadError = imagePayloadError(payload);
      if (payloadError) throw new Error(`图片生成失败：${payloadError.slice(0, 250)}`);
      const encoded = imageBase64(payload);
      let data: Uint8Array;
      if (encoded) {
        if (encoded.length > 14 * 1024 * 1024) throw new Error("生成图片超过 10 MB");
        data = new Uint8Array(Buffer.from(encoded, "base64"));
      } else {
        const imageUrl = imageResultUrl(payload);
        const download = await fetch(imageUrl, { signal: AbortSignal.timeout(30000), redirect: "error" });
        if (!download.ok) throw new Error(`下载生成图片失败（${download.status}）`);
        const downloadData = new Uint8Array(await download.arrayBuffer());
        if (downloadData.length > 10 * 1024 * 1024) throw new Error("生成图片超过 10 MB");
        if (!detectImageFormat(downloadData)) throw new Error(imageResponseDiagnostic(downloadData, download.headers.get("content-type") || ""));
        data = downloadData;
      }
      if (!data.length || data.length > 10 * 1024 * 1024) throw new Error("生成图片为空或超过 10 MB");
      const format = detectImageFormat(data);
      if (!format) throw new Error(imageResponseDiagnostic(data));
      const useQiniu = qiniuEnabled();
      const path = `${visual.knowledge_point_id}/${visual.id}-${crypto.randomUUID()}.${useQiniu ? "q.webp" : format.extension}`;
      if (useQiniu) {
        await qiniu("PUT", path, await visualWebp(data));
      } else {
        const { error: uploadError } = await db.storage.from("knowledge-visuals").upload(path, data, { contentType: format.contentType, cacheControl: "31536000", upsert: false });
        if (uploadError) throw new Error(`保存图片失败：${uploadError.message}`);
      }
      const { error: saveError } = await db.from("knowledge_point_visuals").update({ storage_path: path, generation_status: "completed", generation_error: null, status: "approved", updated_at: new Date().toISOString() }).eq("id", visual.id);
      if (saveError) {
        await removeDiagram(db, path);
        throw new Error(`保存图片记录失败：${saveError.message}`);
      }
      if (visual.storage_path) await removeDiagram(db, visual.storage_path).catch(() => console.warn("旧图清理失败", visual.id));
      await db.from("visual_enhancement_jobs").update({ status: "approved", updated_at: new Date().toISOString() }).eq("id", imageJob.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "生成图片失败";
      await db.from("knowledge_point_visuals").update({ generation_status: "failed", generation_error: message.slice(0, 500), updated_at: new Date().toISOString() }).eq("id", visual.id);
      await db.from("visual_enhancement_jobs").update({ status: "failed", error_message: message.slice(0, 500), updated_at: new Date().toISOString() }).eq("id", imageJob.id);
    }
  });
  return Response.json({ jobId: imageJob.id, status: "running" }, { status: 202 });
}
