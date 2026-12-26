import { visualSvg } from "../lib/visual-svg.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { diagramContext, normalizeStructures, pointContext, isTopicOverview, overviewOrder, detectImageFormat, extractMermaid, imageBase64, imageGenerationBody, imageGenerationEndpoint, imagePayloadError, imageResponseDiagnostic, imageResultUrl, isDashscopeImageEndpoint, isPng, isWorthVisualizing, normalizeVisualSuggestions, resolveImageEndpoint, selectVisualSuggestions, shouldSkipVisualScan, topicApprovals, visualPriority, withoutMermaid } from "../lib/visual-enhancement.ts";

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

const svg = '<svg viewBox="0 0 640 320"><defs><marker id="tip"><path d="M0 0L4 2L0 4Z"/></marker></defs><line x2="80" marker-end="url(#tip)"/><text>输入 &amp; 输出</text></svg>';

test("SVG normalization preserves local markers and refuses unsafe or incomplete diagrams", () => {
  const normalized = visualSvg(svg);
  assert.match(normalized, /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.equal(visualSvg(normalized), normalized);
  for (const bad of ['<script/>', '<image href="https://example.org"/>', '<text onclick="alert(1)"/>',
    '<foreignObject/>', '<path fill="url(https://example.org)"/>', '<g>', '<path marker-end="url(#missing)"/>']) {
    assert.equal(visualSvg(svg.replace("</svg>", bad + "</svg>")), null, bad);
  }
  assert.equal(visualSvg(svg.replace("640", "0")), null);
  const base = { point_id: "p", title: "关系", complexity: 5, relationships: 4, benefit: 5 };
  const suggestions = [{ ...base, visual_type: "mermaid", prompt: "flowchart TD\nA-->B" },
    { ...base, visual_type: "table", prompt: "```mermaid\nflowchart TD\nA-->|yes|B\n```" },
    { ...base, visual_type: "svg", prompt: svg }, { ...base, visual_type: "svg", prompt: "<svg/>" }];
  const rows = normalizeVisualSuggestions({ suggestions }, new Set(["p"]));
  assert.deepEqual(rows.map(row => row.prompt), [normalized]);
  const pending = { topic_id: "t", knowledge_point_id: "p", status: "pending", visual_type: "svg", source_content: svg };
  assert.deepEqual(topicApprovals("t", [{ ...pending, id: "1" }, { ...pending, id: "2" }], new Set(["p"]), { 2: "<svg/>" }).map(row => row.id), ["1"]);
});

test("batch visual scans skip completed topics unless explicitly selected for rescan", () => {
  assert.equal(shouldSkipVisualScan("library", true, false), true);
  assert.equal(shouldSkipVisualScan("mermaid", true, false), true);
  assert.equal(shouldSkipVisualScan("library", true, true), false);
  assert.equal(shouldSkipVisualScan("topic", true, false), false);
  assert.equal(shouldSkipVisualScan("library", false, false), false);
});

test("rank suggestions by benefit, allow multiple illustrations and only convert old diagrams to SVG", () => {
  const item = { visual_type: "image", complexity: 2, relationships: 4, benefit: 4 };
  assert.equal(isWorthVisualizing(item), false);
  assert.equal(isWorthVisualizing({ ...item, complexity: 5 }), true);
  const candidates = ["image", "image", "svg", "table", "svg"].map((visual_type, i) => ({
    visual_type, point_id: String(i), title: String(i), complexity: 5, relationships: i === 1 ? 5 : 4, benefit: 5,
  }));
  assert.deepEqual(selectVisualSuggestions(candidates, false).map(row => row.title), ["1", "0", "2", "3", "4"]);
  assert.deepEqual(selectVisualSuggestions(candidates, true).map(row => row.title), ["2", "4"]);
  const many = Array.from({ length: 8 }, (_, i) => ({ ...candidates[2], title: String(i), point_id: String(i) }));
  assert.equal(selectVisualSuggestions(many, false).length, 5);
  assert.equal(selectVisualSuggestions(many.map(row => ({ ...row, visual_type: "image", point_id: "same" })), false).length, 5);
  assert.deepEqual(selectVisualSuggestions([item], false), []);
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
test("SVG preview limits stroke-scaled arrows and moves labels clear of vertical connectors", () => {
  const raw = svg.replace('id="tip"', 'id="tip" markerWidth="10" markerHeight="10"')
    .replace('x2="80"', 'x1="320" x2="320" y1="20" y2="100"')
    .replace("<text>", '<text x="320" y="60" text-anchor="middle" font-size="20">');
  const preview = visualSvg(raw, true);
  assert.match(preview, /markerWidth="11"/);
  assert.match(preview, /text x="334".*text-anchor="start"/);
  assert.match(visualSvg(raw), /markerWidth="10"/);
});

test("topic overview is independent of ordinary visuals on its anchor point", () => {
  const row = { visual_type: "svg", sort_order: overviewOrder };
  assert.equal(isTopicOverview(row), true);
  assert.equal(isTopicOverview({ ...row, sort_order: 0 }), false);
  assert.equal(isTopicOverview({ ...row, visual_type: "image" }), false);
});

test("scan uses descriptions without image data and keeps Mermaid beyond the prose limit", () => {
  const [image] = diagramContext([{ title: "流程", caption: "示意", visual_type: "image",
    source_content: "客户端发送请求", storage_path: "private.png", status: "approved" }]);
  assert.equal(image.image_description, "客户端发送请求");
  assert.equal(image.caption, "示意");
  assert.equal("storage_path" in image, false);
  const content = "前文".repeat(100) + "\n```mermaid\nA-->B\n```";
  assert.deepEqual(pointContext(content, 2), { content: "前文", mermaid: ["A-->B"] });
});

test("structure responses use a topic anchor and never promote point suggestions", () => {
  assert.throws(() => normalizeStructures({ suggestions: [] }, "p"), /structures/);
  const [result] = normalizeStructures({ structures: [{ title: "结构", prompt: svg,
    relationships: 5, complexity: 4, benefit: 5 }] }, "p");
  assert.equal(result.point_id, "p");
  assert.equal(result.visual_type, "svg");
});

test("deduplicate across stored visuals, formats and suggestions without conflating operators", () => {
  const item = { visual_type: "svg", point_id: "a", title: "HTTP 请求", caption: "请求与响应的对应关系", prompt: svg,
    complexity: 4, relationships: 5, benefit: 5 };
  const saved = [{ title: "http请求？", caption: "读图结论：请求与响应的对应关系。", visual_type: "image" }];
  assert.equal(selectVisualSuggestions([item, { ...item, title: "另一标题" }], false, saved).length, 0);
  assert.equal(selectVisualSuggestions([item, { ...item, title: "另一标题", prompt: "other" }], false).length, 1);
  assert.equal(selectVisualSuggestions([{ ...item, title: "i++" }], false, [{ title: "++i" }]).length, 1);
});
test("model context only includes explicitly approved diagrams", () => {
  const rows = ["approved", "pending", "rejected", undefined].map(status => ({
    title: String(status), caption: "说明", status, source_content: "A --> B", visual_type: "mermaid",
  }));
  assert.deepEqual(diagramContext(rows).map(item => item.title), ["approved"]);
  assert.deepEqual(diagramContext(rows.slice(1)), []);
});
test("overview context keeps brief prose without chapter headings or code", async () => {
  const { overviewContext } = await import("../lib/visual-enhancement.ts");
  const point = { content_md: "## 局部案例\n```mermaid\nA-->B\n```\n" + "说明".repeat(500) };
  assert.deepEqual(overviewContext([point, { content_md: null }]), ["说明".repeat(160)]);
  assert.equal(overviewContext(Array(30).fill(point)).join("").length, 6000);
});

test("a requested overall structure survives detail scoring while duplicates and invalid SVG do not", () => {
  const structure = { title: "整体关系", prompt: svg };
  const [overview] = normalizeStructures({ structures: [structure] }, "p");
  const details = Array.from({ length: 5 }, (_, i) => ({ title: String(i), prompt: String(i),
    visual_type: "table", complexity: 5, relationships: 5, benefit: 5 }));
  const rows = selectVisualSuggestions([...details, overview], false);
  assert.equal(rows.length, 5);
  assert.equal(rows[0], overview);
  assert.deepEqual(selectVisualSuggestions([overview], true, [structure]), []);
  assert.deepEqual(normalizeStructures({ structures: [] }, "p"), []);
  assert.throws(() => normalizeStructures({ structures: [{ ...structure, prompt: "<svg/>" }] }, "p"), /校验/);
});

test("structure layout supports wide rows, isolated labels, and XML escaping", () => {
  const row = Array.from({ length: 6 }, (_, i) => ({ id: String(i), label: "A & B " + i }));
  const [result] = normalizeStructures({ structures: [{ title: "多列", rows: [row] }] }, "a");
  assert.match(result.prompt, /A &amp; B 5/);
  assert.equal(result.prompt.match(/<rect /g).length, 6);
  assert.ok(visualSvg(result.prompt, true));
});

test("flat model output recovers levels and reciprocal arrows without another request", () => {
  const rows = ["a", "b", "c"].map(id => ({ id, label: id }));
  const links = [{ from: "a", to: "b", kind: "line" },
    { from: "b", to: "c", kind: "arrow", label: "发送" },
    { from: "c", to: "b", kind: "arrow", label: "接收" }];
  const [result] = normalizeStructures({ structures: [{ title: "关系", rows, links }] }, "a");
  assert.match(result.prompt, /发送/);
  assert.match(result.prompt, /接收/);
  assert.equal(result.prompt.match(/marker-end=/g).length, 2);
});

test("free composition takes precedence over rows and preserves positions and grouping", () => {
  const prompt = "<?xml version='1.0'?><svg width='720px' height='420'><g transform='translate(20 30)'>" +
    "<ellipse cx='140' cy='60' rx='90' ry='40'/><path d='M140 100 Q250 155 400 100'/></g></svg>";
  const rows = [[{ id: "a", label: "fallback" }]];
  const [free] = normalizeStructures({ structures: [{ title: "交互", rows, prompt }] }, "p");
  assert.match(free.prompt, /viewBox="0 0 720 420"/);
  assert.match(free.prompt, /translate\(20 30\)/);
  assert.match(free.prompt, /M140 100 Q250 155 400 100/);
  assert.doesNotMatch(free.prompt, /fallback/);
  const [fallback] = normalizeStructures({ structures: [{ title: "关系", rows, prompt: "<svg><script/></svg>" }] }, "p");
  assert.match(fallback.prompt, /fallback/);
  assert.doesNotMatch(fallback.prompt, /script/);
});

test("sequence layout preserves message order and safely draws bidirectional exchanges", () => {
  const [item] = normalizeStructures({ structures: [{ title: "时序", layout: {
    participants: ["甲", "乙"], messages: [
      { from: "甲", to: "乙", label: "A & B" },
      { from: "乙", to: "甲", label: "确认" },
    ],
  } }] }, "p");
  assert.match(item.prompt, /stroke-dasharray="8 8"/);
  assert.match(item.prompt, /A &amp; B[\s\S]*H610[\s\S]*确认[\s\S]*H110/);
  assert.doesNotMatch(item.prompt, /<rect/);
});

test("segment layout renders adjoining fields and escapes untrusted labels", () => {
  const [item] = normalizeStructures({ structures: [{ title: "字段", segments: [
    { label: "<甲>", detail: "起始" }, { label: "乙", detail: "结束" },
  ] }] }, "p");
  assert.match(item.prompt, /&lt;甲&gt;/);
  assert.match(item.prompt, /<rect x="24" y="24" width="336"/);
  assert.match(item.prompt, /<rect x="360" y="24" width="336"/);
  assert.doesNotMatch(item.prompt, /marker-end/);
});

test("a narrow field wraps within its own bounds without interpreting text as SVG", () => {
  const raw = '<svg viewBox="0 0 240 120"><rect x="60" y="10" width="80" height="100"/>' +
    '<text x="100" y="80" font-size="20" text-anchor="middle">名称&lt;abc&gt;</text></svg>';
  assert.match(visualSvg(raw, true), /<tspan/);
  assert.doesNotMatch(visualSvg(raw, true), /<abc>/);
  assert.doesNotMatch(visualSvg(raw), /<tspan/);
});

test("crowded connector captions separate and edge labels stay inside the canvas", () => {
  const source = `<svg viewBox="0 0 720 400">
    <rect x="24" y="24" width="672" height="100"/>
    <rect x="24" y="210" width="672" height="100"/>
    <path d="M120 124 V167 H360 V210" stroke="black"/>
    <text x="260" y="158" font-size="20" text-anchor="middle">第一条说明</text>
    <text x="260" y="158" font-size="20" text-anchor="middle">第二条说明</text>
    <text x="610" y="174" font-size="20" text-anchor="start">需要换行的文字</text>
  </svg>`;
  const preview = visualSvg(source, true);
  const positions = [...preview.matchAll(/<text x="([\d.]+)" y="([\d.]+)"/g)].map(match => match.slice(1).map(Number));
  const [[x, y], [x2, y2]] = positions;
  assert.ok(Math.abs(y2 - y) >= 24 || Math.abs(x2 - x) >= 100);
  assert.equal(preview.match(/<tspan /g)?.length, 2);
  assert.doesNotMatch(visualSvg(source), /tspan/);
});
test("reader keeps the subject overview and distributes legacy structure diagrams without changing ordinary visuals", async () => {
  const { placeReaderVisuals } = await import("../lib/visual-enhancement.ts");
  const points = [
    { id: "chapter", title: "索引", parent_id: null },
    { id: "a", title: "写入", parent_id: "chapter", content_md: "写入缓冲" },
    { id: "b", title: "读取", parent_id: "chapter", content_md: "索引定位" },
  ];
  const shared = { visual_type: "svg", sort_order: -1, knowledge_point_id: "a" };
  const index = { ...shared, title: "索引定位" };
  const main = { ...shared, title: "存储引擎全貌" };
  const write = { ...shared, title: "写入路径" };
  const ordinary = { ...index, sort_order: 0 };
  const { overview, byPoint } = placeReaderVisuals([index, main, write, ordinary], points, "存储引擎");
  assert.deepEqual(overview, [main]);
  assert.deepEqual(byPoint.get("a"), [ordinary, write]);
  assert.deepEqual(byPoint.get("b"), [index]);
  assert.deepEqual(placeReaderVisuals([index], points, "存储引擎").overview, [index]);
});
