import { scheduleReview } from "./review-schedule.ts";

export type Feedback = {
  checks: { met: boolean; note: string; quote: string }[];
  followup: string;
};

export function parseFeedback(raw: string, answer: string): Feedback {
  const data = JSON.parse(raw);
  const invalid = new Error("Invalid assessment");
  if (
    !Array.isArray(data?.checks) ||
    data.checks.length !== 2 ||
    typeof data.followup !== "string" ||
    !data.followup.trim() ||
    data.followup.length > 240
  )
    throw invalid;
  const checks = data.checks.map((item: Feedback["checks"][number]) => {
    if (
      typeof item?.met !== "boolean" ||
      typeof item.note !== "string" ||
      !item.note.trim() ||
      item.note.length > 400 ||
      typeof item.quote !== "string" ||
      item.quote.length > 200 ||
      (item.met && !item.quote.trim()) ||
      !answer.includes(item.quote)
    )
      throw invalid;
    return { met: item.met, note: item.note, quote: item.quote };
  });
  return { checks, followup: data.followup };
}

export function nextReview(feedback: Feedback, now = new Date()) {
  const matched = feedback.checks.filter((item) => item.met).length;
  return matched === 2 ? null : scheduleReview(matched === 0 ? 1 : 2, now).next_review_at;
}

export type Exercise = {
  id: string;
  topic: string;
  question: string;
  version: string;
  criteria?: string[];
  approved?: boolean;
  feedback?: Feedback;
  due?: string | null;
};

export function practiceQueue(items: Exercise[], now = Date.now()) {
  return items
    .filter((item) => item.due && Date.parse(item.due) <= now)
    .sort((a, b) => Date.parse(a.due!) - Date.parse(b.due!));
}

export type TrainingState = {
  warning?: string;
  historyUnavailable?: boolean;
  questions: Exercise[];
  admin: boolean;
  joined: boolean;
  pilotFeedback?: string;
  available: boolean;
  balance: { remaining: number; expires: string | null } | null;
  payment: "sandbox" | "live" | null;
  orders: {
    id: string;
    starts_at: string | null;
    ends_at: string | null;
    refund_requested_at: string | null;
    revoked_at: string | null;
  }[];
};
