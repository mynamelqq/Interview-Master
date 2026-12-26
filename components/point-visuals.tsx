"use client";

import { visualSvg } from "@/lib/visual-svg";
import { diagramPath } from "@/lib/diagram-path";

import { memo, useMemo, useState } from "react";
import { ImageLightbox } from "@/components/image-lightbox";
import { MarkdownContent } from "@/components/markdown-content";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { getBrowserClient } from "@/lib/supabase";
import type { Visual } from "@/lib/visual-enhancement";

export const PointVisuals = memo(function PointVisuals({ visuals }: { visuals: Visual[] }) {
  const db = getBrowserClient();
  const approved = visuals.filter(visual => visual.status === "approved");
  if (!approved.length) return null;
  return <div className="point-visuals">{approved.map(visual => {
    const src = visual.storage_path ? diagramPath(visual.storage_path) ?? db?.storage.from("knowledge-visuals").getPublicUrl(visual.storage_path).data.publicUrl : null;
    if (visual.visual_type === "svg") return <figure className="point-visual point-visual--svg" key={visual.id}>
      <strong>{visual.title}</strong>
      <SvgDiagram source={visual.source_content} title={visual.title} />
      {visual.caption && <figcaption>{visual.caption}</figcaption>}
    </figure>;
    return <figure className={`point-visual point-visual--${visual.visual_type}`} key={visual.id}>
      <figcaption><strong>{visual.title}</strong>{visual.caption && <span>{visual.caption}</span>}</figcaption>
      {visual.visual_type === "image" && src && <ImageVisual src={src} alt={visual.caption || visual.title} title={visual.title} />}
      {visual.visual_type === "mermaid" && <MermaidDiagram source={visual.source_content} />}
      {visual.visual_type === "table" && <MarkdownContent content={visual.source_content} />}
    </figure>;
  })}</div>;
});

export function SvgDiagram({ source, title }: { source: string; title: string }) {
  const svg = useMemo(() => visualSvg(source, true), [source]);
  if (!svg) return <p className="visual-error-inline" role="status">无法预览 SVG，请检查 viewBox、标签闭合和图内引用，仅支持静态图形与文字。</p>;
  const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  return <div className="visual-svg">
    <ImageVisual key={src} src={src} alt={title} title={title} />
  </div>;
}

function ImageVisual({ src, alt, title }: { src: string; alt: string; title: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  if (failed) return <p className="visual-error-inline">图示加载失败</p>;
  return <>
    <button
      type="button"
      className={`point-visual-image${loaded ? " is-loaded" : ""}`}
      onClick={() => setExpanded(true)}
      aria-label={`放大查看：${alt}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} loading="lazy" onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
      {!loaded && <span className="point-visual-image-placeholder" aria-hidden="true">加载中…</span>}
      <span className="point-visual-image-hint" aria-hidden="true">点击放大 ↗</span>
    </button>
    {expanded && <ImageLightbox src={src} alt={alt} title={title} onClose={() => setExpanded(false)} />}
  </>;
}
