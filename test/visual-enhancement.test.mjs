import { compactMermaid, diagramGuidance } from "../lib/diagram-guidance.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { detectImageFormat, extractMermaid, imageBase64, imageGenerationBody, imageGenerationEndpoint, imagePayloadError, imageResponseDiagnostic, imageResultUrl, isDashscopeImageEndpoint, isPng, isWorthVisualizing, normalizeVisualSuggestions, resolveImageEndpoint, shouldSkipVisualScan, topicApprovals, visualPriority, withoutMermaid } from "../lib/visual-enhancement.ts";

test("topic approval spans pages and uses current edits without approving unrelated or unavailable visuals", () => {
  const base = { topic_id: "a", knowledge_point_id: "p", status: "pending", visual_type: "mermaid", generation_status: "idle", source_content: "original" };
  const rows = Array.from({ length: 12 }, (_, i) => ({ ...base, id: String(i) }));
  const excluded = [{ topic_id: "b" }, { status: "approved" }, { status: "rejected" },
    { knowledge_point_id: null }, { knowledge_point_id: "unknown" }, { visual_type: "image" },
    { source_content: " " }, { generation_status: "running" }, { generation_status: "failed" }];
  const visuals = [...rows, { ...base, id: "table", visual_type: "table" },
    ...excluded.map((fields, i) => ({ ...base, id: "skip" + i, ...fields }))];
  const items = topicApprovals("a", visuals, new Set(["p"]), { 0: " ", 11: " edited " });
  assert.deepEqual(items.map(item => item.id), [...rows.slice(1).map(row => row.id), "table"]);
  assert.equal(items.find(item => item.id === "11").source, "edited");
});

test("visual suggestions keep a single short decision or interaction", () => {
  const example = diagramGuidance.slice(diagramGuidance.lastIndexOf("flowchart TD"));
  assert.equal(compactMermaid(example), example);
  const sequence = "sequenceDiagram\nparticipant A as 客户端\nparticipant B as 服务端\nA->>B: 请求\nB-->>A: 结果";
  assert.equal(compactMermaid(sequence), sequence);
  assert.equal(compactMermaid("flowchart TD\nA[读取] --> B{命中？}\nB -->|是| C[返回]"),
    'flowchart TD\nA["读取"] --> B{"命中？"}\nB -->|是| C["返回"]');
});

test("reject cluttered generated diagrams without truncating or discarding other visuals", () => {
  const dense = [
    "flowchart TD\nA --> B\nB --> C\nC --> D\nD --> E\nE --> F\nF --> G",
    "flowchart TD\nA --> B\nA --> C\nB --> D\nB --> E",
    "flowchart TD\nA --> B\nB --> C\nC --> B",
    "flowchart TD\nA --> B\nC --> D",
    "flowchart TD\nA --> B\nB --> C\nstyle C fill:red",
    "sequenceDiagram\nA->>B: 请求\nB->>C: 读取\nC->>D: 查询",
    "sequenceDiagram\n" + "A->>B: 重复消息\n".repeat(6),
  ];
  const item = { point_id: "p", title: "查询", complexity: 4, relationships: 4, benefit: 5 };
  const suggestions = dense.map(prompt => ({ ...item, visual_type: "mermaid", prompt }));
  suggestions.push({ ...item, visual_type: "image", prompt: "用空间布局说明缓存位置" });
  const rows = normalizeVisualSuggestions({ suggestions }, new Set(["p"]));
  assert.deepEqual(rows.map(row => row.visual_type), ["image"]);
});

test("batch visual scans skip completed topics unless explicitly selected for rescan", () => {
  assert.equal(shouldSkipVisualScan("library", true, false), true);
  assert.equal(shouldSkipVisualScan("mermaid", true, false), true);
  assert.equal(shouldSkipVisualScan("library", true, true), false);
  assert.equal(shouldSkipVisualScan("topic", true, false), false);
  assert.equal(shouldSkipVisualScan("library", false, false), false);
});

test("a simple data transformation can justify an image without relaxing other suggestions", () => {
  const item = { visual_type: "image", complexity: 2, relationships: 4, benefit: 4 };
  assert.equal(isWorthVisualizing(item), true);
  assert.equal(isWorthVisualizing(item, true), false);
  assert.equal(isWorthVisualizing({ ...item, benefit: 3 }), false);
  assert.equal(isWorthVisualizing({ ...item, relationships: 3 }), false);
  for (const visual_type of ["mermaid", "table"]) {
    assert.equal(isWorthVisualizing({ ...item, visual_type }), false);
  }
});

test("visual priority favors diagrams that clarify complex relationships", () => {
  assert.equal(visualPriority(5, 4, 5), 4.7);
  assert.equal(visualPriority(1, 1, 1), 1);
});

test("visual suggestions reject unknown points and invalid scores", () => {
  const valid = { point_id: "point-1", visual_type: "image", title: "写入流程", prompt: "画出写入流程", complexity: 4, relationships: 4, benefit: 5 };
  const rows = normalizeVisualSuggestions({ suggestions: [valid, { ...valid, point_id: "unknown" }, { ...valid, benefit: 9 }] }, new Set(["point-1"]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].point_id, "point-1");
});

test("a visual needs a clear learning benefit even when its topic is complex", () => {
  const suggestion = { complexity: 5, relationships: 5, benefit: 3 };
  assert.equal(isWorthVisualizing(suggestion), false);
  assert.equal(isWorthVisualizing({ ...suggestion, benefit: 4 }), true);
});

test("an approved replacement can hide only the original Mermaid block", () => {
  const markdown = "机制说明\n\n```mermaid\nflowchart LR\n A-->B\n```\n\n记住刷盘时机。";
  assert.deepEqual(extractMermaid(markdown), ["flowchart LR\n A-->B"]);
  assert.equal(withoutMermaid(markdown), "机制说明\n\n\n\n记住刷盘时机。");
});

test("image endpoint uses the configured gateway host and rejects unsafe result URLs", () => {
  assert.equal(imageGenerationEndpoint("https://example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1"), "https://example.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation");
  assert.equal(imageGenerationEndpoint("https://gateway.example.com", "https://images.example.com/custom/generate"), "https://images.example.com/custom/generate");
  assert.equal(imageGenerationEndpoint("", "https://images.example.com/v1"), "https://images.example.com/v1/images/generations");
  assert.equal(resolveImageEndpoint("https://dashscope.aliyuncs.com"), "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation");
  assert.equal(resolveImageEndpoint("https://images.example.com/v1"), "https://images.example.com/v1/images/generations");
  assert.equal(resolveImageEndpoint("https://images.example.com/custom/generate"), "https://images.example.com/custom/generate");
  assert.throws(() => imageGenerationEndpoint("", "http://images.example.com/generate"), /HTTPS/);
  assert.throws(() => imageGenerationEndpoint("", "https://user:secret@images.example.com/generate"), /账号或密码/);
  const result = { output: { choices: [{ message: { content: [{ image: "https://dashscope-result-sz.oss-cn-shenzhen.aliyuncs.com/image.png" }] } }] } };
  assert.equal(imageResultUrl(result), result.output.choices[0].message.content[0].image);
  assert.equal(imageResultUrl({ data: [{ url: "https://images.example.com/generated.png" }] }), "https://images.example.com/generated.png");
  assert.throws(() => imageResultUrl({ data: [{ url: "http://images.example.com/generated.png" }] }), /非预期/);
  assert.throws(() => imageResultUrl({ data: [{ url: "https://127.0.0.1/generated.png" }] }), /非预期/);
});

test("image requests match the selected API protocol", () => {
  assert.equal(isDashscopeImageEndpoint("https://example.com/v1/images/generations"), false);
  assert.equal(isDashscopeImageEndpoint("https://example.com/api/v1/services/aigc/multimodal-generation/generation"), true);
  assert.deepEqual(imageGenerationBody("image-model", "画图", false), { model: "image-model", prompt: "画图", n: 1, size: "1536x1024" });
  assert.equal(imageBase64({ data: [{ b64_json: "aGVsbG8=" }] }), "aGVsbG8=");
  assert.equal(imageBase64({ output: { choices: [] } }), null);
});

test("downloaded visual must have a PNG signature before upload", () => {
  assert.equal(isPng(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0])), true);
  assert.equal(isPng(new Uint8Array([60, 104, 116, 109, 108, 62])), false);
});

test("simulated image payloads identify supported formats and preserve upstream errors", () => {
  assert.deepEqual(detectImageFormat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])), { extension: "png", contentType: "image/png" });
  assert.deepEqual(detectImageFormat(new Uint8Array([255, 216, 255, 0])), { extension: "jpg", contentType: "image/jpeg" });
  assert.deepEqual(detectImageFormat(new TextEncoder().encode("RIFFxxxxWEBPVP8 ")), { extension: "webp", contentType: "image/webp" });
  assert.deepEqual(detectImageFormat(new TextEncoder().encode("GIF89a")), { extension: "gif", contentType: "image/gif" });
  assert.deepEqual(detectImageFormat(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg">')), { extension: "svg", contentType: "image/svg+xml" });
  assert.equal(detectImageFormat(new TextEncoder().encode('{"error":{"message":"当前服务拥挤"}}')), null);
  assert.equal(imagePayloadError({ error: { type: "upstream_error", message: "当前服务拥挤" } }), "当前服务拥挤");
  assert.equal(imageBase64({ data: [{ b64_json: "data:image/jpeg;base64,/9j/2Q==" }] }), "/9j/2Q==");
  assert.equal(imageBase64({ output: { choices: [{ message: { content: [{ image: "data:image/png;base64,iVBORw0KGgo=" }] } }] } }), "iVBORw0KGgo=");
  assert.match(imageResponseDiagnostic(new TextEncoder().encode('{"error":{"message":"服务拥挤"}}')), /服务拥挤/);
  assert.match(imageResponseDiagnostic(new TextEncoder().encode("<html>gateway error</html>"), "text/html"), /HTML/);
  assert.match(imageResponseDiagnostic(new TextEncoder().encode("oops"), "text/plain"), /响应开头/);
});
