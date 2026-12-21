import { after } from "next/server";
import { dispatchGenerationJobs } from "@/lib/generation-queue";
import { getRequestClient } from "@/lib/supabase";
import { resolveModelConfig } from "@/lib/ai-model-groups";

export const maxDuration = 300;

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "请先登录" }, { status: 401 });
  let body: { topicId?: string; groupId?: string };
  try { body = await request.json(); } catch { return Response.json({ error: "请求格式错误" }, { status: 400 }); }
  if (!body.topicId) return Response.json({ error: "缺少专题 ID" }, { status: 400 });

  const db = getRequestClient(token);
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return Response.json({ error: "登录已过期，请重新登录" }, { status: 401 });
  const { data: profile, error: profileError } = await db.from("profiles").select("is_admin").eq("id", auth.user.id).single();
  if (profileError) return Response.json({ error: "无法验证管理员权限" }, { status: 503 });
  if (!profile.is_admin) return Response.json({ error: "只有管理员可以重新生成专题" }, { status: 403 });
  if (body.groupId !== undefined && typeof body.groupId !== "string") return Response.json({ error: "模型分组无效" }, { status: 400 });
  let config;
  try { config = await resolveModelConfig(db, auth.user.id, body.groupId); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "模型分组不可用" }, { status: 400 }); }
  const { error: queueError } = await db.rpc("claim_generation_jobs", { p_limit: 0 });
  if (queueError) return Response.json({ error: `生成队列不可用（${queueError.code}）：${queueError.message}` }, { status: 503 });

  const { data: topic, error: topicError } = await db.from("topics")
    .select("id,title,status").eq("id", body.topicId).eq("user_id", auth.user.id).single();
  if (topicError || !topic || topic.status !== "published") return Response.json({ error: "找不到已发布的专题" }, { status: 404 });
  const { data: revision, error: revisionError } = await db.from("topics")
    .select("id").eq("revision_of", topic.id).maybeSingle();
  if (revisionError) return Response.json({ error: "无法检查修订草稿" }, { status: 503 });
  if (revision) return Response.json({ error: "已有未发布的修订，请先在知识库中发布或删除该修订" }, { status: 409 });
  const { data: activeJobs, error: activeError } = await db.from("topic_generation_jobs")
    .select("id").eq("topic_id", topic.id).in("status", ["pending", "running"]).limit(1);
  if (activeError) return Response.json({ error: activeError.message }, { status: 500 });
  if (activeJobs?.length) return Response.json({ error: "这个专题正在生成中" }, { status: 409 });

  const { data: job, error: jobError } = await db.from("topic_generation_jobs").insert({
    user_id: auth.user.id, topic_id: topic.id, input_title: topic.title,
    model_name: config.model, model_group_id: body.groupId && body.groupId !== "env" ? body.groupId : null, prompt_version: "v6", status: "pending",
    raw_output: { regeneration: true },
  }).select("id").single();
  if (jobError || !job) return Response.json({ error: jobError?.message || "创建生成任务失败" }, { status: 500 });
  after(() => dispatchGenerationJobs(token));
  return Response.json({ topicId: topic.id, jobId: job.id, status: "pending" }, { status: 202 });
}
