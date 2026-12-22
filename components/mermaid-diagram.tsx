"use client";

import { sessionStorageSafe } from "@/lib/browser-storage";
import { prepareMermaidSource, splitMermaidCaption } from "@/lib/mermaid";
import { memo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const STYLE_VERSION = "classic-v2";
const SESSION_CACHE_PREFIX = `im:mermaid:${STYLE_VERSION}:`;
let configuredVersion = "";
let diagramNumber = 0;
const MAX_SVG_CACHE = 160;
const svgCache = new Map<string, string>();
let renderQueue: Promise<void> = Promise.resolve();
let lastScrollTime = 0;
let scrollTrackerBound = false;
let mermaidPreload: Promise<unknown> | null = null;

function hashSource(source: string): string {
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${source.length}:${(hash >>> 0).toString(36)}`;
}

function readCachedSvg(source: string): string {
  const mem = svgCache.get(source);
  if (mem) return mem;
  if (typeof window === "undefined") return "";
  try {
    const stored = sessionStorageSafe.getItem(SESSION_CACHE_PREFIX + hashSource(source));
    if (stored) {
      svgCache.set(source, stored);
      return stored;
    }
  } catch { /* Ignore storage access errors. */ }
  return "";
}

function ensureScrollTracker() {
  if (scrollTrackerBound || typeof window === "undefined") return;
  scrollTrackerBound = true;
  window.addEventListener("scroll", () => { lastScrollTime = performance.now(); }, { passive: true, capture: true });
  window.addEventListener("wheel", () => { lastScrollTime = performance.now(); }, { passive: true, capture: true });
  const preload = () => {
    void waitForScrollAndIdle(() => true).then(() => { mermaidPreload ||= import("mermaid").catch(() => null); });
  };
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(preload, { timeout: 2500 });
  else globalThis.setTimeout(preload, 800);
}

function waitForScrollAndIdle(isActive: () => boolean): Promise<void> {
  return new Promise(resolve => {
    const check = () => {
      if (!isActive()) { resolve(); return; }
      const elapsed = performance.now() - lastScrollTime;
      if (elapsed < 300) {
        globalThis.setTimeout(check, Math.ceil(300 - elapsed));
        return;
      }
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(() => {
          if (isActive() && performance.now() - lastScrollTime < 300) check();
          else resolve();
        }, { timeout: 500 });
      } else {
        globalThis.setTimeout(() => {
          if (isActive() && performance.now() - lastScrollTime < 300) check();
          else resolve();
        }, 16);
      }
    };
    check();
  });
}

function rememberSvg(source: string, renderedSvg: string) {
  if (svgCache.has(source)) svgCache.delete(source);
  svgCache.set(source, renderedSvg);
  if (svgCache.size > MAX_SVG_CACHE) {
    const oldest = svgCache.keys().next().value;
    if (oldest !== undefined) svgCache.delete(oldest);
  }
  if (typeof window !== "undefined" && renderedSvg.length < 120_000) {
    try {
      sessionStorageSafe.setItem(SESSION_CACHE_PREFIX + hashSource(source), renderedSvg);
    } catch { /* Session storage full; memory cache still holds it. */ }
  }
}

function enqueueMermaidRender(task: () => Promise<void>) {
  const next = renderQueue.then(task, task);
  renderQueue = next.catch(() => {});
}

export const MermaidDiagram = memo(function MermaidDiagram({ source }: { source: string }) {
  return <MermaidPreview key={source} source={source} caption={splitMermaidCaption(source).caption} />;
});

function MermaidPreview({ source, caption }: { source: string; caption: string }) {
  const figureRef = useRef<HTMLElement>(null);
  const [svg, setSvg] = useState(() => readCachedSvg(source));
  const [visible, setVisible] = useState(() => !!readCachedSvg(source));
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [actualSize, setActualSize] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const expandRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    ensureScrollTracker();
  }, []);

  useEffect(() => {
    if (!expanded) return;
    const expandButton = expandRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
      if (event.key === "Tab") {
        const buttons = document.querySelectorAll<HTMLButtonElement>(".mermaid-modal-toolbar button");
        if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1]?.focus(); }
        else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0]?.focus(); }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      expandButton?.focus();
    };
  }, [expanded]);

  useEffect(() => {
    if (svg) return;
    const cached = readCachedSvg(source);
    if (cached) {
      queueMicrotask(() => setSvg(cached));
      return;
    }
    const element = figureRef.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") { queueMicrotask(() => setVisible(true)); return; }
    const observer = new IntersectionObserver(entries => {
      setVisible(entries.some(entry => entry.isIntersecting));
    }, { rootMargin: "300px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [source, svg]);

  useEffect(() => {
    if (!visible || svg || !source || source.length > 12000) return;
    const cached = readCachedSvg(source);
    if (cached) {
      queueMicrotask(() => setSvg(cached));
      return;
    }
    let active = true;
    enqueueMermaidRender(async () => {
      await waitForScrollAndIdle(() => active);
      if (!active) return;
      const hit = readCachedSvg(source);
      if (hit) {
        setSvg(hit);
        return;
      }
      try {
        const { default: mermaid } = await import("mermaid");
        await waitForScrollAndIdle(() => active);
        if (!active) return;
        if (configuredVersion !== STYLE_VERSION) {
          mermaid.initialize({
            startOnLoad: false,
            suppressErrorRendering: true,
            securityLevel: "strict",
            theme: "base",
            look: "classic",
            sequence: { useMaxWidth: false },
            flowchart: {
              useMaxWidth: false,
              nodeSpacing: 26,
              rankSpacing: 34,
              padding: 12,
              wrappingWidth: 260,
              curve: "basis",
            },
            themeVariables: {
              background: "#ffffff",
              primaryColor: "#f3f7ff",
              primaryBorderColor: "#7a9cc6",
              primaryTextColor: "#1e293b",
              lineColor: "#6482a6",
              secondaryColor: "#f8fafc",
              secondaryBorderColor: "#94a3b8",
              tertiaryColor: "#eef6f2",
              tertiaryBorderColor: "#7fb09b",
              clusterBkg: "#f8fafc",
              clusterBorder: "#cbd5e1",
              actorBkg: "#f3f7ff",
              actorBorder: "#7a9cc6",
              actorTextColor: "#1e293b",
              signalColor: "#6482a6",
              signalTextColor: "#1e293b",
              edgeLabelBackground: "#ffffff",
              fontSize: "15px",
              fontFamily: 'Inter, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", Arial, sans-serif',
            },
            themeCSS: `
              .node rect, .node circle, .node ellipse, .node polygon, .node path { stroke-width: 1.25px; }
              .cluster rect { rx: 8px; ry: 8px; stroke-width: 1px; }
              .edgePath .path { stroke-width: 1.4px; }
              .nodeLabel { font-weight: 500; }
              .nodeLabel p { line-height: 1.55; }
              .edgeLabel { font-size: 13px; font-weight: 400; }
              .edgeLabel p { line-height: 1.45; }
              .cluster-label { font-weight: 600; }
            `,
          });
          configuredVersion = STYLE_VERSION;
        }
        const renderId = `knowledge-mermaid-${++diagramNumber}`;
        const result = await mermaid.render(renderId, prepareMermaidSource(source));
        rememberSvg(source, result.svg);
        if (active) setSvg(result.svg);
      } catch {
        if (active) setFailed(true);
      }
    });
    return () => { active = false; };
  }, [source, svg, visible]);

  if (!source || failed || source.length > 12000) return <div className="mermaid-fallback"><p>图表暂时无法显示，以下是原始内容：</p><pre><code>{source}</code></pre></div>;
  return <figure ref={figureRef} className="mermaid-diagram" aria-label="知识图表">
    <figcaption className="mermaid-heading">
      <span className="mermaid-heading-label">图解</span>
      {svg && <button ref={expandRef} type="button" className="mermaid-expand" onClick={() => { setActualSize(false); setExpanded(true); }}>放大查看<span aria-hidden="true">↗</span></button>}
    </figcaption>
    {svg ? <div className="mermaid-viewport">{!expanded && <div className="mermaid-svg" dangerouslySetInnerHTML={{ __html: svg }} />}</div> : <div className="mermaid-loading" role="status">正在绘制图表…</div>}
    {svg && caption && <div className="mermaid-caption">{caption}</div>}
    {svg && <details onToggle={event => setSourceOpen(event.currentTarget.open)}><summary>查看图表源码</summary>{sourceOpen && <pre><code>{source}</code></pre>}</details>}
    {expanded && createPortal(<div className="mermaid-modal" role="dialog" aria-modal="true" aria-label="放大查看知识图表">
      <div className="mermaid-modal-toolbar"><strong>图解</strong><span>拖动滚动区域查看完整图表</span><button type="button" onClick={() => setActualSize(value => !value)}>{actualSize ? "适应窗口" : "原始大小"}</button><button ref={closeRef} type="button" onClick={() => setExpanded(false)} aria-label="关闭图解">关闭 ×</button></div>
      <div className={`mermaid-modal-viewport${actualSize ? " is-actual-size" : ""}`}><div className="mermaid-modal-svg" dangerouslySetInnerHTML={{ __html: svg }} /></div>
    </div>, document.body)}
  </figure>;
}
