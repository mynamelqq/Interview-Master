"use client";

import { isValidElement, memo, useMemo, useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { normalizeMarkdown } from "@/lib/markdown";
import { readingParagraphs } from "@/lib/reading-paragraphs";
import { isMermaidBlock } from "@/lib/mermaid";
import { MermaidDiagram } from "@/components/mermaid-diagram";

function extractText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: React.ReactNode }>(node)) return extractText(node.props.children);
  return "";
}

function CodeBlock({ children }: { children?: React.ReactNode }) {
  const codeRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const language = isValidElement<{ className?: string }>(children) ? children.props.className?.match(/language-([\w+#-]+)/)?.[1] : undefined;
  const rawText = extractText(children);
  if (isMermaidBlock(language, rawText)) {
    const source = rawText.trim();
    return <MermaidDiagram key={source} source={source} />;
  }
  const foldable = rawText.split("\n").length > 12;
  async function copy() {
    const code = codeRef.current?.textContent || "";
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { setCopied(false); }
  }
  return <div className={`code-block ${foldable && !expanded ? "code-collapsed" : ""}`}>{language && <span className="code-language">{language}</span>}<button type="button" onClick={copy} aria-label="复制代码">{copied ? "已复制" : "复制"}</button><div ref={codeRef}><pre>{children}</pre></div>{foldable && <button className="code-expand" type="button" onClick={() => setExpanded(value => !value)}>{expanded ? "收起代码" : "展开代码"}</button>}</div>;
}

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const READING_PLUGINS = [...REMARK_PLUGINS, readingParagraphs];
const REHYPE_PLUGINS: NonNullable<React.ComponentProps<typeof ReactMarkdown>["rehypePlugins"]> = [rehypeKatex, [rehypeHighlight, { detect: false }]];
const MARKDOWN_COMPONENTS: Components = { pre: CodeBlock };

export function InlineText({ text }: { text: string }) {
  return <>{text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    return part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : <strong key={i}>{part.slice(2, -2)}</strong>;
  })}</>;
}

export const MarkdownContent = memo(function MarkdownContent({ content, className = "", prose = false, reading = false }: { content: string | null | undefined; className?: string; prose?: boolean; reading?: boolean }) {
  const normalized = useMemo(() => normalizeMarkdown(content, prose || reading), [content, prose, reading]);
  return <div className={`markdown ${reading ? "reading-copy" : ""} ${className}`}><ReactMarkdown remarkPlugins={reading ? READING_PLUGINS : REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={MARKDOWN_COMPONENTS}>{normalized}</ReactMarkdown></div>;
});
