import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { AiOutputError, AiRequestError, generateOutline, generateSection, normalizeInterviewQuestionAnswer, normalizeOutline } from "../lib/ai.ts";
import { normalizeMarkdown } from "../lib/markdown.ts";
import { formatTopicAnswer, readTopicAnswer } from "../lib/topic-answer.ts";
import { formatCardContent, readCardContent } from "../lib/card-content.ts";
import { isReviewDue, scheduleReview } from "../lib/review-schedule.ts";

test("accepts only a nonempty followup answer within 300 characters", () => {
  assert.equal(normalizeInterviewQuestionAnswer({ answer: " 先缩短事务，再按固定顺序加锁。 " }), "先缩短事务，再按固定顺序加锁。");
  assert.throws(() => normalizeInterviewQuestionAnswer({ answer: " " }), AiOutputError);
  assert.throws(() => normalizeInterviewQuestionAnswer({ answer: "字".repeat(301) }), AiOutputError);
});

test("keeps the recall prompt on the card front and reference content behind it", () => {
  const content = formatCardContent("解释哈希槽如何分配。", "## 核心结论\nRedis 使用 16384 个槽。");
  assert.deepEqual(readCardContent(content), { prompt: "解释哈希槽如何分配。", reference: "## 核心结论\nRedis 使用 16384 个槽。" });
  assert.deepEqual(readCardContent("旧知识点正文"), { prompt: null, reference: "旧知识点正文" });
});

test("higher mastery schedules a later review", () => {
  const now = new Date("2026-11-24T00:00:00.000Z");
  assert.deepEqual([1, 2, 3, 4].map(level => scheduleReview(level, now).next_review_at), [
    "2026-11-24T06:00:00.000Z", "2026-11-25T00:00:00.000Z", "2026-11-27T00:00:00.000Z", "2026-12-01T00:00:00.000Z",
  ]);
  assert.equal(isReviewDue("2026-11-24T06:00:00.000Z", now), false);
  assert.equal(isReviewDue("2026-11-24T00:00:00.000Z", now), true);
  assert.equal(isReviewDue(null, now), true);
});

test("stores the topic answer in the first section body without a new database column", () => {
  const content = formatTopicAnswer("  Redis 热点 key 可以通过本地缓存、请求合并和读副本分流。  ");
  assert.equal(content, "## 回答重点\n\nRedis 热点 key 可以通过本地缓存、请求合并和读副本分流。");
  assert.equal(readTopicAnswer(content), "Redis 热点 key 可以通过本地缓存、请求合并和读副本分流。");
  assert.equal(readTopicAnswer("普通章节正文"), null);
});

test("repairs double escaped Markdown line breaks without changing code escapes", () => {
  assert.equal(normalizeMarkdown("核心概念\\n\\n## 工作原理\\n这里介绍快照流程。"), "核心概念\n\n## 工作原理\n这里介绍快照流程。");
  assert.equal(normalizeMarkdown("面试回答可以说 Redis 通过快照持久化数据。\\n再说明触发条件与恢复过程。"), "面试回答可以说 Redis 通过快照持久化数据。\n再说明触发条件与恢复过程。");
  assert.equal(normalizeMarkdown("const escaped = '\\n';"), "const escaped = '\\n';");
  assert.equal(normalizeMarkdown("```js\nconst escaped = '\\n';\n```"), "```js\nconst escaped = '\\n';\n```");
  assert.equal(normalizeMarkdown("```text\n槽范围由哈希值计算，节点负责其中一部分槽。\n```", true), "槽范围由哈希值计算，节点负责其中一部分槽。");
  assert.equal(normalizeMarkdown("text\n槽范围由哈希值计算。", true), "槽范围由哈希值计算。");
});

test("renders punctuation before HashMap, numbers and inline code in restored prose", () => {
  const sentence = "不同键可能映射到同一个数组桶，冲突越集中，该桶中的链表越长。";
  for (const marker of ["**", "\\*\\*"]) {
    const source = `${marker}${sentence}${marker}HashMap 先根据键的 \`hashCode()\` 计算桶下标。**容量上限：**16`;
    const normalized = normalizeMarkdown(source, true);
    const html = renderToStaticMarkup(React.createElement(ReactMarkdown, {}, normalized));
    assert.ok(html.includes(`<strong>${sentence}</strong>\u2009HashMap`));
    assert.match(html, /<code>hashCode\(\)<\/code>/);
    assert.match(html, /<strong>容量上限：<\/strong>\u200916/);
    assert.equal(normalizeMarkdown(normalized, true), normalized);
  }
  const mixed = "**调用 `hashCode()`。**JDK 8";
  assert.equal(normalizeMarkdown(mixed, true), mixed.replace("JDK", "\u2009JDK"));
  const code = "`**示例。**HashMap`\n\n~~~java\n**示例。**HashMap\n~~~";
  assert.equal(normalizeMarkdown(code, true), code);
});

test("renders Chinese bold text before adjacent prose without changing code", () => {
  const source = "**全局锁会让所有表进入只读状态。**常见做法是执行 `FLUSH TABLES WITH READ LOCK`。\n\n```text\n**代码。**保持原样\n```";
  const normalized = normalizeMarkdown(source, true);
  const html = renderToStaticMarkup(React.createElement(ReactMarkdown, {}, normalized));
  assert.match(html, /<strong>全局锁会让所有表进入只读状态。<\/strong>/);
  assert.match(html, /<code>FLUSH TABLES WITH READ LOCK<\/code>/);
  assert.match(html, /<code[^>]*>\*\*代码。\*\*保持原样\n<\/code>/);
  assert.equal(normalizeMarkdown("`**代码。**保持原样`", true), "`**代码。**保持原样`");
});

test("normalizes escaped Markdown in generated knowledge points", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.AI_API_KEY;
  const originalModel = process.env.AI_MODEL;
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  const content = { points: [{ title: "RDB", recall_prompt: "RDB 如何保存数据？", content_md: "核心概念\\n\\n## 工作原理\\n快照保存数据集。", common_mistakes: ["把 RDB 当作操作日志"] }] };
  globalThis.fetch = async (_url, options) => {
    const prompt = JSON.parse(options.body).messages[1].content;
    assert.doesNotMatch(prompt, /mermaid|flowchart|sequenceDiagram/i);
    assert.match(prompt, /正文里已经有答案的问题不要重复列出，没有有意义的追问就返回空数组/);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 });
  };
  try {
    const points = await generateSection("Redis", { title: "持久化", points: ["RDB"] });
    assert.equal(points[0].content_md, "核心概念\n\n## 工作原理\n快照保存数据集。");
    assert.equal(points[0].recall_prompt, "RDB 如何保存数据？");
    assert.equal("answer_focus" in points[0], false);
    assert.deepEqual(points[0].common_mistakes, ["把 RDB 当作操作日志"]);
    content.points[0].content_md = "保留正文。\n\n```mermaid\nflowchart TD\nA --> B\n```";
    const [clean] = await generateSection("Redis", { title: "持久化", points: ["RDB"] });
    assert.equal(clean.content_md, "保留正文。");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.AI_MODEL; else process.env.AI_MODEL = originalModel;
  }
});

test("generates one interview answer in the topic outline, not in each point", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.AI_API_KEY;
  const originalModel = process.env.AI_MODEL;
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  const raw = JSON.stringify({ category: "", summary: "Redis 持久化", answer_focus: "Redis 持久化主要用 RDB 快照和 AOF 日志；前者恢复快，后者通常能减少数据丢失。", sections: [{ title: "持久化", points: ["RDB", "AOF"] }] });
  globalThis.fetch = async (_url, options) => {
    const prompt = JSON.parse(options.body).messages[1].content;
    assert.match(prompt, /只针对专题.*生成一份/);
    return new Response(JSON.stringify({ choices: [{ message: { content: raw } }] }), { status: 200 });
  };
  try {
    const outline = await generateOutline("Redis 持久化");
    assert.equal(outline.answer_focus, "Redis 持久化主要用 RDB 快照和 AOF 日志；前者恢复快，后者通常能减少数据丢失。");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.AI_MODEL; else process.env.AI_MODEL = originalModel;
  }
});

test("accepts a useful outline beyond the suggested section count", () => {
  const sections = Array.from({ length: 6 }, (_, index) => ({ title: `章节 ${index + 1}`, points: ["原理", "实践", "追问", "边界"] }));
  const outline = normalizeOutline({ summary: "完整专题", answer_focus: "这是专题的整体回答。", sections });
  assert.equal(outline.sections.length, 6);
  assert.equal(outline.sections[0].points.length, 4);
});

test("keeps the category selected in the outline JSON", () => {
  const outline = normalizeOutline({ category: "后端 / Redis 与缓存", summary: "集群原理", answer_focus: "集群通过槽分配数据并支持扩容。", sections: [{ title: "架构", points: ["哈希槽"] }] });
  assert.equal(outline.category, "后端 / Redis 与缓存");
});

test("rejects a topic outline without its overall interview answer", () => {
  const raw = { summary: "Redis 持久化", sections: [{ title: "原理", points: ["RDB"] }] };
  assert.throws(() => normalizeOutline(raw), error => {
    assert.ok(error instanceof AiOutputError);
    assert.match(error.message, /专题缺少整体回答重点/);
    assert.strictEqual(error.rawOutput, raw);
    return true;
  });
});

test("preserves upstream error details and request ID for a failed generation", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.AI_API_KEY;
  const originalModel = process.env.AI_MODEL;
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "upstream model unavailable" } }), {
    status: 502, headers: { "x-request-id": "req-123" },
  });
  try {
    await assert.rejects(generateOutline("Redis"), error => {
      assert.ok(error instanceof AiRequestError);
      assert.equal(error.stage, "outline_request_failed");
      assert.equal(error.status, 502);
      assert.equal(error.requestId, "req-123");
      assert.match(error.message, /upstream model unavailable/);
      return true;
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.AI_MODEL; else process.env.AI_MODEL = originalModel;
  }
});

test("explains when Cloudflare blocks the AI gateway", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.AI_API_KEY;
  const originalModel = process.env.AI_MODEL;
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  globalThis.fetch = async () => new Response("<html><title>Attention Required! | Cloudflare</title></html>", { status: 403 });
  try {
    await assert.rejects(generateOutline("Redis"), error => {
      assert.ok(error instanceof AiRequestError);
      assert.match(error.message, /Cloudflare 防护拦截/);
      return true;
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.AI_MODEL; else process.env.AI_MODEL = originalModel;
  }
});

test("normalizes common model field names and nested point titles", () => {
  const outline = normalizeOutline({ topic: { description: "Redis 专题", answer_focus: "RDB 通过快照保存数据集。" }, chapters: [{ name: "RDB", knowledge_points: [{ title: "快照原理" }, { name: "恢复流程" }] }] });
  assert.deepEqual(outline, { summary: "Redis 专题", answer_focus: "RDB 通过快照保存数据集。", sections: [{ title: "RDB", points: ["快照原理", "恢复流程"] }] });
});

test("identifies the invalid field and retains the original response", () => {
  const raw = { answer_focus: "整体回答。", sections: [{ title: "RDB", points: [{}] }] };
  assert.throws(() => normalizeOutline(raw), error => {
    assert.ok(error instanceof AiOutputError);
    assert.match(error.message, /第 1 章第 1 个知识点缺少标题/);
    assert.strictEqual(error.rawOutput, raw);
    return true;
  });
});

test("generation validation preserves the exact model response text", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.AI_API_KEY;
  const originalModel = process.env.AI_MODEL;
  const raw = '{ "answer_focus": "整体回答。", "sections": [ { "title": "RDB", "points": [ {} ] } ] }';
  process.env.AI_API_KEY = "test-key";
  process.env.AI_MODEL = "test-model";
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: raw } }] }), { status: 200 });
  try {
    await assert.rejects(generateOutline("Redis"), error => {
      assert.ok(error instanceof AiOutputError);
      assert.equal(error.rawOutput, raw);
      return true;
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.AI_API_KEY; else process.env.AI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.AI_MODEL; else process.env.AI_MODEL = originalModel;
  }
});


test("appends additional instructions to both outline and section generation", async () => {
  const originalFetch = globalThis.fetch;
  const config = { apiKey: "test-key", model: "test-model", baseUrl: "https://example.test/v1" };
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    const messages = JSON.parse(options.body).messages;
    requests.push(messages);
    const data = requests.length === 1
      ? { summary: "摘要", answer_focus: "回答重点", sections: [{ title: "实践", points: ["场景"] }] }
      : { points: [{ title: "场景", recall_prompt: "如何应用？", content_md: "示例正文" }] };
    return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });
  };
  try {
    const outline = await generateOutline("Redis", [], config, "  侧重电商项目案例  ");
    await generateSection("Redis", outline.sections[0], config, "  侧重电商项目案例  ");
    for (const messages of requests) {
      assert.match(messages[0].content, /只输出一个 JSON 对象/);
      assert.ok(messages[0].content.endsWith("附加提示词（在保持 JSON 输出结构要求的前提下应用）：\n侧重电商项目案例"));
    }
    requests.length = 0;
    await generateOutline("Redis", [], config, "   ");
    assert.doesNotMatch(requests[0][0].content, /附加提示词/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
