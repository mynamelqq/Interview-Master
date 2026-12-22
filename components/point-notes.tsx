import { InlineText } from "@/components/markdown-content";
import type { KnowledgePoint } from "@/lib/types";

export function PointNotes({ point }: { point: Pick<KnowledgePoint, "common_mistakes" | "key_takeaways"> }) {
  return <>
    <PointNote kind="mistake" items={point.common_mistakes} />
    <PointNote kind="takeaway" items={point.key_takeaways} />
  </>;
}

function PointNote({ kind, items }: { kind: "mistake" | "takeaway"; items: string[] }) {
  if (!items?.length) return null;
  const warning = kind === "mistake";
  return <div className={`point-note point-note-${kind}`}>
    <strong className="point-note-title">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {warning
          ? <path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v4m0 4h.01" />
          : <path d="M9 16c0-3-4-3.5-4-8a7 7 0 0 1 14 0c0 4.5-4 5-4 8H9zm0 3h6m-5 3h4" />}
      </svg>
      {warning ? "易错点" : "补充要点"}
    </strong>
    <ul>{items.map((item, index) => <li key={index}><InlineText text={item} /></li>)}</ul>
  </div>;
}
