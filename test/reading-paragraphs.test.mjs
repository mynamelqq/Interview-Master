import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { readingParagraphs } from "../lib/reading-paragraphs.ts";
import { normalizeMarkdown } from "../lib/markdown.ts";

function render(text, reading = true) {
  return renderToStaticMarkup(React.createElement(ReactMarkdown, {
    remarkPlugins: reading ? [readingParagraphs] : [],
  }, normalizeMarkdown(text, true)));
}

test("a complete opening claim stands alone with its punctuation", () => {
  assert.match(render("**结论。**HashMap 原理"), /class="reading-lead"><strong>结论。<\/strong><\/p>\s*<p>HashMap 原理/);
  assert.match(render("**写入调用 `setParameter`**。读取时转换。"), /<code>setParameter<\/code><\/strong>。<\/p>/);
  assert.equal(render("**关键字**后面还有文字。"), render("**关键字**后面还有文字。", false));
});

test("split long explanations at sentence boundaries and preserve code and links", () => {
  const text = "原理。".repeat(30) + "`a。b`[文档。链接](https://example.com)" + "示例。".repeat(30);
  const html = render(text);
  assert.ok(html.split("<p>").length > 2);
  assert.equal(html.replaceAll("</p>\n<p>", ""), render(text, false));
  for (const source of ["- " + text, "> " + text, "```java\n" + text + "\n```"]) {
    assert.equal(render(source), render(source, false));
  }
});
