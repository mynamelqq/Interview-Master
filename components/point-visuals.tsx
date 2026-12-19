"use client";

import { diagramPath } from "@/lib/diagram-path";

import { memo, useState } from "react";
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
    return <figure className={`point-visual point-visual--${visual.visual_type}`} key={visual.id}>
      <figcaption><strong>{visual.title}</strong>{visual.caption && <span>{visual.caption}</span>}</figcaption>
      {visual.visual_type === "image" && src && <ImageVisual src={src} alt={visual.caption || visual.title} title={visual.title} />}
      {visual.visual_type === "mermaid" && <MermaidDiagram source={visual.source_content} />}
      {visual.visual_type === "table" && <MarkdownContent content={visual.source_content} />}
    </figure>;
  })}</div>;
});

function ImageVisual({ src, alt, title }: { src: string; alt: string; title: string }) {
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  return <>
    <button
      type="button"
      className={`point-visual-image${loaded ? " is-loaded" : ""}`}
      onClick={() => setExpanded(true)}
      aria-label={`放大查看：${alt}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} loading="lazy" onLoad={() => setLoaded(true)} />
      {!loaded && <span className="point-visual-image-placeholder" aria-hidden="true">加载中…</span>}
      <span className="point-visual-image-hint" aria-hidden="true">点击放大 ↗</span>
    </button>
    {expanded && <ImageLightbox src={src} alt={alt} title={title} onClose={() => setExpanded(false)} />}
  </>;
}
