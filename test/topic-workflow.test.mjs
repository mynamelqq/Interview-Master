import assert from "node:assert/strict";
import test from "node:test";
import { reviewableDrafts } from "../lib/topic-workflow.ts";

test("only finished content enters the draft review workspace", () => {
  const topics = [
    { id: "pending", status: "draft", generation_status: "pending" },
    { id: "failed", status: "draft", generation_status: "failed" },
    { id: "race", status: "draft", generation_status: "completed" },
    { id: "ready", status: "draft", generation_status: "completed" },
    { id: "manual", status: "draft", generation_status: "completed" },
    { id: "legacy-manual", status: "draft", generation_status: "pending" },
    { id: "published", status: "published", generation_status: "completed" },
  ];
  const jobs = [
    { topic_id: "pending", status: "running" },
    { topic_id: "failed", status: "failed" },
    { topic_id: "race", status: "running" },
    { topic_id: "ready", status: "completed" },
    { topic_id: "published", status: "completed" },
  ];
  assert.deepEqual(reviewableDrafts(topics, jobs).map(topic => topic.id), ["ready", "manual", "legacy-manual"]);
  assert.deepEqual(reviewableDrafts(topics, jobs, false).map(topic => topic.id), ["ready", "manual"]);
});
