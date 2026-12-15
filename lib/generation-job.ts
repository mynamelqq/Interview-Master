import { AiOutputError, AiRequestError, generateOutline, generateSection, type Outline } from "@/lib/ai";
import { getRequestClient } from "@/lib/supabase";
import { categoryPaths, matchCategoryId, type CategoryOption } from "@/lib/category-match";
import { formatTopicAnswer } from "@/lib/topic-answer";
import { formatCardContent } from "@/lib/card-content";
import type { AiModelConfig } from "@/lib/ai-model-groups";

type JobInput = { token: string; topicId: string; jobId: string; title: string; config: AiModelConfig; additionalPrompt?: string; replaceExisting?: boolean };

export async function runGenerationJob({ token, topicId, jobId, title, config, additionalPrompt = "", replaceExisting = false }: JobInput) {
  const db = getRequestClient(token);
  const startedAt = new Date().toISOString();
  let outline: Outline | null = null;
  let failureStage = "generation_failed";
  try {
    const { data: started, error: startError } = await db.from("topic_generation_jobs").update({ raw_output: { stage: "starting", started_at: startedAt, additional_prompt: additionalPrompt, regeneration: replaceExisting } }).eq("id", jobId).eq("status", "running").select("id").maybeSingle();
    if (startError) throw startError;
    if (!started) return;
    if (!replaceExisting) {
      const { data: existing, error: duplicateError } = await db.from("topics")
        .select("id").neq("id", topicId).neq("status", "archived").neq("generation_status", "failed").eq("title", title).limit(1);
      if (duplicateError) throw duplicateError;
      if (existing?.length) {
        failureStage = "duplicate_title";
        throw new Error("已有同名专题，已跳过生成");
      }
    }
    const { data: categoryRows, error: categoryError } = await db.from("categories").select("id,name,parent_id").order("sort_order").order("name");
    if (categoryError) throw categoryError;
    const categories = (categoryRows || []) as CategoryOption[];
    outline = await generateOutline(title, categoryPaths(categories).map(category => category.path), config, additionalPrompt);
    const { error: outlineError } = await db.from("topic_generation_jobs").update({ raw_output: { stage: "generating_sections", started_at: startedAt, outline, additional_prompt: additionalPrompt, regeneration: replaceExisting } }).eq("id", jobId);
    if (outlineError) throw outlineError;

    const sectionRows = [];
    for (const section of outline.sections) {
      sectionRows.push({ section, points: await generateSection(title, section, config, additionalPrompt) });
      const { error: progressError } = await db.from("topic_generation_jobs").update({ raw_output: { stage: "generating_sections", started_at: startedAt, outline, completed_sections: sectionRows.length, total_sections: outline.sections.length, additional_prompt: additionalPrompt, regeneration: replaceExisting } }).eq("id", jobId);
      if (progressError) throw progressError;
    }

    config.signal?.throwIfAborted();
    const answerFocus = outline.answer_focus;
    const { error: saveError } = await db.rpc("finish_topic_generation", {
      p_job_id: jobId,
      p_topic_id: topicId,
      p_summary: outline.summary,
      p_category_id: matchCategoryId(outline.category, categories),
      p_sections: sectionRows.map(({ section, points }, index) => ({
        title: section.title,
        content_md: index === 0 ? formatTopicAnswer(answerFocus) : null,
        points: points.map(point => ({
          title: point.title,
          content_md: formatCardContent(point.recall_prompt, point.content_md),
          example_md: point.example_md,
          key_takeaways: point.key_takeaways,
          common_mistakes: point.common_mistakes,
          interview_questions: point.interview_questions,
        })),
      })),
      p_job_output: { stage: "completed", started_at: startedAt, outline, additional_prompt: additionalPrompt, regeneration: replaceExisting },
    });
    if (saveError) throw saveError;
  } catch (error) {
    const errorLike = error !== null && typeof error === "object" ? error as { message?: unknown; details?: unknown } : null;
    const message = error instanceof Error && error.message.trim()
      ? error.message
      : typeof errorLike?.message === "string" && errorLike.message.trim()
        ? errorLike.message
        : typeof errorLike?.details === "string" && errorLike.details.trim()
          ? errorLike.details
          : "生成失败，服务未返回具体错误原因";
    if (!replaceExisting) await db.from("topics").update({ generation_status: "failed" }).eq("id", topicId);
    await db.from("topic_generation_jobs").update({
      status: "failed",
      error_message: message,
      raw_output: error instanceof AiOutputError ? { stage: error.stage, outline, model_output: error.rawOutput, additional_prompt: additionalPrompt, regeneration: replaceExisting }
        : error instanceof AiRequestError ? { stage: error.stage, outline, http_status: error.status, request_id: error.requestId, additional_prompt: additionalPrompt, regeneration: replaceExisting }
        : { stage: failureStage, outline, additional_prompt: additionalPrompt, regeneration: replaceExisting },
      finished_at: new Date().toISOString(),
    }).eq("id", jobId);
  }
}
