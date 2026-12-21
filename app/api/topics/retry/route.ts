import { after } from "next/server";
import { dispatchGenerationJobs } from "@/lib/generation-queue";
import { getRequestClient } from "@/lib/supabase";
import { resolveModelConfig } from "@/lib/ai-model-groups";

export const maxDuration = 300;

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "请先登录" }, { status: 401 });
  let body: { jobId?: string; groupId?: string };
  try { body = await request.json(); } catch { return Response.json({ error: "请求格式错误" }, { status: 400 }); }
  if (!body.jobId) return Response.json({ error: "缺少任务 ID" }, { status: 400 });
  const db = getRequestClient(token);
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return Response.json({ error: "登录已过期，请重新登录" }, { status: 401 });
  const { data: profile, error: profileError } = await db.from("profiles").select("is_admin").eq("id", auth.user.id).single();
  if (profileError) return Response.json({ error: "无法验证管理员权限" }, { status: 503 });
  if (!profile.is_admin) return Response.json({ error: "只有管理员可以重试生成任务" }, { status: 403 });
  const { data: job, error: jobError } = await db.from("topic_generation_jobs")
    .select("id,topic_id,input_title,status,raw_output,prompt_version").eq("id", body.jobId).eq("user_id", auth.user.id).single();
  if (jobError || !job) return Response.json({ error: "找不到这项生成任务" }, { status: 404 });
  if (job.prompt_version === "restore-v1" && job.raw_output?.stage === "restore") {
    const { data, error } = await db.from("topic_generation_jobs")
      .update({ status: "pending", finished_at: null, error_message: null, raw_output: { ...job.raw_output, retry: true } })
      .eq("id", job.id).eq("user_id", auth.user.id).eq("status", "failed").is("topic_id", null)
      .select("id").maybeSingle();
    if (error || !data) return Response.json({ error: "恢复任务状态已变更，请刷新后重试" }, { status: 409 });
    return Response.json({ queued: true });
  }
  if (!body.groupId || typeof body.groupId !== "string") return Response.json({ error: "请先选择本次重试使用的模型分组" }, { status: 400 });
  let config;
  try { config = await resolveModelConfig(db, auth.user.id, body.groupId); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "模型分组不可用" }, { status: 400 }); }
  const { error: queueError } = await db.rpc("claim_generation_jobs", { p_limit: 0 });
  if (queueError) return Response.json({ error: `生成队列不可用（${queueError.code}）：${queueError.message}` }, { status: 503 });
  if (job.status !== "failed") return Response.json({ error: "只有失败的任务可以重试" }, { status: 409 });
  const replaceExisting = job.raw_output?.regeneration === true;
  const duplicateOnly = !job.topic_id && job.raw_output?.stage === "duplicate_title";
  if (!job.topic_id && !duplicateOnly) return Response.json({ error: "找不到对应的专题" }, { status: 404 });
  if (!replaceExisting) {
    const { data: existing, error: duplicateError } = await db.from("topics")
      .select("id").neq("status", "archived").neq("generation_status", "failed").eq("title", job.input_title).limit(1);
    if (duplicateError) return Response.json({ error: "检查同名专题失败，请稍后重试" }, { status: 503 });
    if (existing?.length) return Response.json({ error: "仍有同名专题正在生成或等待处理，请先处理重名后再试" }, { status: 409 });
  }
  let topicId = job.topic_id;
  if (topicId) {
    const { data: topic, error: topicError } = await db.from("topics")
      .select("id,status,generation_status").eq("id", topicId).eq("user_id", auth.user.id).single();
    if (topicError || !topic) return Response.json({ error: "找不到对应的专题" }, { status: 404 });
    if (replaceExisting ? topic.status !== "published" : topic.status !== "draft" || topic.generation_status !== "failed") {
      return Response.json({ error: "这个专题当前不能重新生成" }, { status: 409 });
    }
    const { data: activeJobs, error: activeError } = await db.from("topic_generation_jobs")
      .select("id").eq("topic_id", topicId).in("status", ["pending", "running"]).limit(1);
    if (activeError) return Response.json({ error: activeError.message }, { status: 500 });
    if (activeJobs?.length) return Response.json({ error: "这个专题正在生成中" }, { status: 409 });
  } else {
    const { data: topic, error: topicError } = await db.from("topics").insert({
      user_id: auth.user.id, title: job.input_title, status: "draft", generation_status: "pending",
    }).select("id").single();
    if (topicError || !topic) return Response.json({ error: topicError?.message || "创建专题失败" }, { status: 500 });
    topicId = topic.id;
  }

  const { data: restarted, error: restartError } = await db.from("topic_generation_jobs").update({
    topic_id: topicId,
    status: "pending", error_message: null, raw_output: { additional_prompt: job.raw_output?.additional_prompt || "", ...(replaceExisting ? { regeneration: true } : {}) }, finished_at: null,
    created_at: new Date().toISOString(), model_name: config.model,
    model_group_id: body.groupId === "env" ? null : body.groupId, prompt_version: "v6",
  }).eq("id", job.id).eq("status", "failed").select("id").maybeSingle();
  if (duplicateOnly && (restartError || !restarted)) await db.from("topics").delete().eq("id", topicId);
  if (restartError) return Response.json({ error: restartError.message }, { status: 500 });
  if (!restarted) return Response.json({ error: "任务已经开始重试" }, { status: 409 });

  if (!replaceExisting && !duplicateOnly) {
    const { error: clearError } = await db.from("knowledge_points").delete().eq("topic_id", topicId);
    const { error: resetError } = clearError ? { error: clearError } : await db.from("topics").update({
      generation_status: "pending", summary: null,
    }).eq("id", topicId);
    if (resetError) {
      await db.from("topic_generation_jobs").update({ status: "failed", error_message: resetError.message, finished_at: new Date().toISOString() }).eq("id", job.id);
      return Response.json({ error: "重试准备失败，请稍后再试" }, { status: 500 });
    }
  }

  after(() => dispatchGenerationJobs(token));
  return Response.json({ topicId, jobId: job.id, status: "pending" }, { status: 202 });
}
