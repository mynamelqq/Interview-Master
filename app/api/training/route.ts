import { environmentModelConfig } from "@/lib/ai-model-groups";
import { bank } from "@/lib/training-bank";
import { nextReview, type Exercise } from "@/lib/training";
import { authenticate, evaluateAnswer, failure, serviceDb } from "@/lib/training-server";
import { paymentConfig, checkout, paymentEnv } from "@/lib/training-payment";

export const maxDuration = 60;
// Pilot release: do not accept purchases or announce a launch.
const salesEnabled = false;

export async function POST(request: Request) {
  try {
    const auth = await authenticate(request);
    if (!auth) return failure("请登录后继续", 401);
    const { db, userId } = auth;
    if (Number(request.headers.get("content-length")) > 16384) return failure("请求过大", 413);
    const input = await request.json().catch(() => null);
    const action = input?.action;
    if (action === "join" || action === "leave") {
      const result =
        action === "join"
          ? await db.from("pilot_signups").insert({ user_id: userId, experience: input.experience })
          : await db.from("pilot_signups").delete().eq("user_id", userId);
      return result.error ? failure("报名状态未更新，请刷新后再试", 503) : Response.json({ ok: true });
    }
    if (action === "feedback") {
      const feedback = typeof input.feedback === "string" ? input.feedback.trim() : "";
      if (!feedback || feedback.length > 800) return failure("请填写 1～800 字的反馈");
      const result = await db
        .from("pilot_signups")
        .update({ feedback })
        .eq("user_id", userId)
        .select("user_id")
        .single();
      return result.error ? failure("未能保存反馈，请确认已报名") : Response.json({ ok: true });
    }
    const service = serviceDb();
    const key = { p_user: userId, p_env: paymentEnv() };
    if (action === "refund") {
      if (!service || typeof input.id !== "string") return failure("当前无法提交申请");
      const result = await service
        .from("training_orders")
        .update({ refund_requested_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("environment", key.p_env)
        .eq("source", "alipay")
        .eq("id", input.id)
        .not("starts_at", "is", null)
        .is("revoked_at", null)
        .is("refund_requested_at", null)
        .select("id")
        .single();
      return result.error ? failure("请刷新订单确认申请状态") : Response.json({ ok: true });
    }
    const [{ data: reviews, error }, { data: profile, error: profileError }] = await Promise.all([
      db.from("training_reviews").select("question_id,version,approved"),
      db.from("profiles").select("is_admin").eq("id", userId).maybeSingle(),
    ]);
    if (profileError) return failure("暂时无法读取账号权限，请重试", 503);
    const tab = typeof input.tab === "string" ? input.tab : null;
    if (error && !(action === "load" && (tab === "pilot" || tab === "manage" || tab === "pass")))
      return failure("暂时无法读取题目审核状态，请重试", 503);
    const admin = profile?.is_admin === true;
    const approved = (item: (typeof bank)[number]) =>
      reviews?.find((row) => row.question_id === item.id && row.version === item.version)?.approved as
        boolean | undefined;
    const published = bank.filter(approved);
    const available = !!(service && environmentModelConfig() && published.length);
    if (action === "load") {
      const training = !tab || tab === "train" || tab === "due";
      const [signup, balance, history, orders] = await Promise.all([
        !tab || tab === "pilot" ? db.from("pilot_signups").select("user_id,feedback").eq("user_id", userId).maybeSingle() : null,
        training ? service?.rpc("training_balance", key).single() : null,
        training ? service?.rpc("training_latest", { p_user: userId }) : null,
        !tab || tab === "pass" ? service
          ?.from("training_orders")
          .select("id,starts_at,ends_at,revoked_at,refund_requested_at")
          .eq("user_id", userId)
          .eq("source", "alipay")
          .eq("environment", key.p_env)
          .order("created_at", { ascending: false })
          .limit(5) : null,
      ]);
      if (signup?.error) return failure("暂时无法读取报名状态，请重试", 503);
      const warnings = [
        admin && training && !service && "服务端未配置 SUPABASE_SERVICE_ROLE_KEY，无法加载额度和复习记录",
        error && "题目状态暂时无法读取",
        balance?.error && "点评额度暂时无法读取",
        history?.error && "复习记录暂时无法读取",
        orders?.error && "订单暂时无法读取",
      ].filter(Boolean);
      if (admin && warnings.length) {
        const failures = [balance, history, orders].filter(result => result?.error);
        if (failures.some(result => result?.status === 401 || /invalid api key/i.test(result?.error?.message ?? ""))) {
          warnings.push("Supabase 拒绝了服务端认证，请核对生产环境 SUPABASE_SERVICE_ROLE_KEY 是否为本项目有效的服务端密钥");
        } else if (failures.some(result => result?.status === 403)) {
          warnings.push("服务端数据库权限不足，请检查密钥角色与函数授权");
        } else if (failures.length) {
          warnings.push("服务端请求状态 " + [...new Set(failures.map(result => result?.status || "连接失败"))].join(" / "));
        }
        const codes = [error, balance?.error, history?.error, orders?.error]
          .map(issue => issue?.code).filter(code => code && /^[A-Z0-9]{4,12}$/.test(code));
        if (codes.length) warnings.push("错误码 " + [...new Set(codes)].join(" / "));
      }
      const questions: Exercise[] = (admin ? bank : published).map((item) => {
        const { id, topic, question, version } = item;
        const last = history?.data?.find(
          (row: { question_id: string; version: string }) =>
            row.question_id === id && row.version === version,
        );
        return {
          id,
          topic,
          question,
          version,
          approved: approved(item),
          criteria: admin ? item.criteria : undefined,
          due: last?.next_review_at,
          feedback: last?.feedback,
        };
      });
      return Response.json(
        {
          admin,
          questions,
          available: available && !balance?.error && !history?.error,
          warning: warnings.join("，"),
          historyUnavailable: training && (!service || !!history?.error),
          joined: !!signup?.data,
          pilotFeedback: signup?.data?.feedback,
          balance: balance?.data ?? null,
          orders: orders?.data ?? [],
          payment: available && salesEnabled ? (paymentConfig()?.env ?? null) : null,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (action === "publishPending") {
      if (!admin) return failure("需要管理员审核", 403);
      const versions = input.versions;
      if (!Array.isArray(versions) || !versions.length || versions.length > 100 ||
          versions.some(v => typeof v !== "string") || new Set(versions).size !== versions.length)
        return failure("请选择待发布的题目");
      const pending = bank.filter(q => versions.includes(q.version) && approved(q) === undefined);
      if (pending.length !== versions.length) return failure("题目或审核状态已变更，请重新加载后核对", 409);
      // Insert only. Never overwrite a concurrent review or a previous version.
      const result = await db.from("training_reviews").insert(pending.map(q => ({
        question_id: q.id, version: q.version, approved: true, reviewer: userId,
      })));
      if (result.error) return result.error.code === "23505"
        ? failure("已有审核记录，请重新加载，改版题请单独发布", 409)
        : failure("批量发布失败，请重试", 503);
      return Response.json({ ok: true, published: pending.length });
    }
    if (action === "launch") {
      if (!admin || !service || !available || !salesEnabled || paymentConfig()?.env !== "live")
        return failure("未正式开售或没有权限", 403);
      const result = await service.rpc("send_training_launch", { p_actor: userId });
      return result.error ? failure("提醒未发送", 503) : Response.json({ ok: true });
    }
    if (action === "checkout") {
      const config = paymentConfig();
      if (!salesEnabled || !config || !service || !available) return failure("暂未开放购买", 503);
      const { data, error } = await service
        .from("training_orders")
        .insert({ user_id: userId, environment: config.env })
        .select("id")
        .single();
      if (error) return failure("订单创建失败", 503);
      return Response.json({ url: checkout(config, data.id, input.mobile === true) });
    }
    const item = bank.find((q) => q.id === input?.id && q.version === input?.version);
    if (!item) return failure("题目已更新，请刷新");
    if (action === "review") {
      if (!admin || typeof input.approved !== "boolean") return failure("需要管理员审核", 403);
      const result = await db.from("training_reviews").upsert({
        question_id: item.id,
        version: item.version,
        reviewer: userId,
        approved: input.approved,
        updated_at: new Date().toISOString(),
      });
      return result.error ? failure("审核保存失败", 503) : Response.json({ ok: true });
    }
    if (action !== "answer" || !approved(item)) return failure("题目暂未开放", 403);
    if (!service || !available) return failure("点评暂不可用", 503);
    const answer = typeof input.answer === "string" ? input.answer.trim() : "";
    if (!answer || answer.length > 2000) return failure("请输入 1～2000 字的回答");
    const { data: ticket, error: reserveError } = await service.rpc("reserve_training", {
      ...key,
      p_question: item.id,
      p_version: item.version,
    });
    if (reserveError?.message.includes("grading_rate_limit"))
      return failure("点评请求过于频繁，请稍后重试", 429);
    if (reserveError) return failure("请稍后重试", 503);
    if (!ticket) return failure("有点评正在处理或额度已用完，请刷新查看", 429);
    try {
      const feedback = await evaluateAnswer(item, answer, async (usage) => {
        const result = await service.from("grading_calls").update(usage).eq("id", ticket);
        if (result.error) console.warn("Grading telemetry unavailable", result.error.code);
      });
      const { error } = await service
        .from("training_attempts")
        .update({
          feedback,
          completed_at: new Date().toISOString(),
          next_review_at: nextReview(feedback),
        })
        .eq("id", ticket)
        .is("completed_at", null)
        .select("id")
        .single();
      if (error) throw error;
      return Response.json({ ok: true });
    } catch {
      await service.from("training_attempts").delete().eq("id", ticket).is("completed_at", null);
      return failure("未能完成点评，请稍后重试。未完成的点评不扣次数。", 502);
    }
  } catch {
    return failure("服务连接失败，请稍后重试", 503);
  }
}
