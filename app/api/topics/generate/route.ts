import { after } from "next/server";
import { dispatchGenerationJobs } from "@/lib/generation-queue";
import { getRequestClient } from "@/lib/supabase";
import { resolveModelConfig } from "@/lib/ai-model-groups";

export const maxDuration = 300;

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "请先登录" }, { status: 401 });
  let body: { title?: string; titles?: string[]; difficulty?: number; groupId?: string; additionalPrompt?: string };
  try { body = await request.json(); } catch { return Response.json({ error: "请求格式错误" }, { status: 400 }); }
  if (!body || typeof body !== "object") return Response.json({ error: "请求格式错误" }, { status: 400 });
  if (body.additionalPrompt !== undefined && (typeof body.additionalPrompt !== "string" || body.additionalPrompt.length > 4000)) {
    return Response.json({ error: "附加提示词须为不超过 4000 字的文本" }, { status: 400 });
  }
  const titles = body.titles ?? (body.title ? [body.title] : []);
  if (!Array.isArray(titles) || !titles.length || titles.length > 100 || titles.some(title => typeof title !== "string" || !title.trim() || title.trim().length > 120)) {
    return Response.json({ error: "每次可提交 1 至 100 个专题，标题长度须为 1 至 120 个字符" }, { status: 400 });
  }
  const db = getRequestClient(token);
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return Response.json({ error: "登录已过期，请重新登录" }, { status: 401 });
  const { data: profile, error: profileError } = await db.from("profiles").select("is_admin").eq("id", auth.user.id).single();
  if (profileError) return Response.json({ error: "无法验证管理员权限" }, { status: 503 });
  if (!profile.is_admin) return Response.json({ error: "只有管理员可以创建专题" }, { status: 403 });
  if (body.groupId !== undefined && typeof body.groupId !== "string") return Response.json({ error: "模型分组无效" }, { status: 400 });
  let config;
  try { config = await resolveModelConfig(db, auth.user.id, body.groupId); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "模型分组不可用" }, { status: 400 }); }
  const { error: queueError } = await db.rpc("claim_generation_jobs", { p_limit: 0 });
  if (queueError) return Response.json({ error: `生成队列不可用（${queueError.code}）：${queueError.message}` }, { status: 503 });
  if (body.difficulty !== undefined && (!Number.isInteger(body.difficulty) || body.difficulty < 1 || body.difficulty > 5)) {
    return Response.json({ error: "难度须为 1 至 5 的整数" }, { status: 400 });
  }
  const { data: result, error: enqueueError } = await db.rpc("enqueue_generation_topics", {
    p_titles: titles.map(title => title.trim()),
    p_difficulty: body.difficulty ?? 2,
    p_model: config.model,
    p_additional_prompt: body.additionalPrompt?.trim() || "",
    p_group_id: body.groupId && body.groupId !== "env" ? body.groupId : null,
  });
  if (enqueueError) return Response.json({ error: "创建生成任务失败，请确认数据库迁移已应用" }, { status: 503 });
  const { created, skipped } = result as { created: { title: string; topicId: string; jobId: string }[]; skipped: { title: string; reason: string }[] };
  const failed: { title: string; error: string }[] = [];
  if (created.length) after(() => dispatchGenerationJobs(token));
  return Response.json({ created, skipped, failed, status: created.length ? "pending" : skipped.length && !failed.length ? "skipped" : "failed", ...(titles.length === 1 && created[0] ? { topicId: created[0].topicId, jobId: created[0].jobId } : {}) }, { status: created.length ? 202 : skipped.length && !failed.length ? 200 : 500 });
}
