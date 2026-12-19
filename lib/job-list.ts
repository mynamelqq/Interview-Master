import type { GenerationJob } from "./types.ts";

// PostgREST JSON operators keep outlines, prompts and failed model output in Postgres.
export const jobFields =
  "id,topic_id,input_title,status,error_message,created_at,finished_at,stage:raw_output->stage,completed_sections:raw_output->completed_sections,total_sections:raw_output->total_sections,http_status:raw_output->http_status,regeneration:raw_output->regeneration,draft_id:raw_output->draft_id";
type Progress = NonNullable<GenerationJob["raw_output"]>;
type Projected = Omit<GenerationJob, "raw_output"> & Progress;

export function toJob(row: Projected): GenerationJob {
  const {
    stage,
    completed_sections,
    total_sections,
    http_status,
    regeneration,
    draft_id,
    ...job
  } = row;
  return {
    ...job,
    raw_output: {
      stage,
      completed_sections,
      total_sections,
      http_status,
      regeneration,
      draft_id,
    },
  };
}

export function pollFilter(previous: GenerationJob[]) {
  // Use DB timestamps, not the browser clock. Include ties at the cursor.
  const clauses = ["status.in.(pending,running)"];
  for (const field of ["created_at", "finished_at"] as const) {
    const latest = previous.reduce(
      (max, row) => Math.max(max, Date.parse(row[field] || "") || 0),
      0,
    );
    if (!latest) clauses.push(field + ".not.is.null");
    else clauses.push(field + ".gte." + new Date(latest).toISOString());
  }
  return clauses.join(",");
}

export function mergeJobs(previous: GenerationJob[], updates: GenerationJob[]) {
  const byId = new Map(previous.map((job) => [job.id, job]));
  for (const job of updates) byId.set(job.id, job);
  return Array.from(byId.values()).sort(
    (a, b) =>
      b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
  );
}
