import type { Paragraph, PhrasingContent, Root } from "mdast";

function lengthOf(node: PhrasingContent): number {
  if ("value" in node) return node.value.length;
  return "children" in node ? node.children.reduce((sum, child) => sum + lengthOf(child), 0) : 0;
}

// Work on parsed prose only. Never insert breaks inside code, links, math or lists.
function paragraphs(block: Paragraph, first: boolean): Paragraph[] {
  const nodes = [...block.children];
  const parts: Paragraph[] = [];
  const lead = nodes[0];
  if (first && lead?.type === "strong") {
    const last = lead.children.at(-1);
    const next = nodes[1];
    const inside = last?.type === "text" && /[。！？]$/.test(last.value);
    const outside = next?.type === "text" ? next.value.match(/^[。！？]/)?.[0] : undefined;
    if (inside || outside) {
      const children: PhrasingContent[] = [lead];
      nodes.shift();
      if (outside) children.push({ type: "text", value: outside });
      if (next?.type === "text") {
        const value = next.value.slice(outside ? 1 : 0).trimStart();
        if (value) nodes[0] = { ...next, value };
        else nodes.shift();
      }
      parts.push({ type: "paragraph", children, data: { hProperties: { className: ["reading-lead"] } } });
    }
  }
  let remaining = nodes.reduce((sum, node) => sum + lengthOf(node), 0);
  if (remaining < 140) {
    if (!parts.length) return [block];
    if (nodes.length) parts.push({ type: "paragraph", children: nodes });
    return parts;
  }
  let children: PhrasingContent[] = [];
  let size = 0;
  for (const node of nodes) {
    if (node.type !== "text") {
      children.push(node);
      size += lengthOf(node);
      continue;
    }
    let start = 0;
    for (const match of node.value.matchAll(/[。！？；]+[”’」』）]*/g)) {
      const end = match.index + match[0].length;
      const length = size + end - start;
      if (length < 65 || remaining - length < 38) continue;
      children.push({ ...node, value: node.value.slice(start, end) });
      parts.push({ type: "paragraph", children });
      remaining -= length;
      children = [];
      size = 0;
      start = end;
    }
    const tail = node.value.slice(start);
    if (tail) children.push({ ...node, value: tail });
    size += tail.length;
  }
  if (children.length) parts.push({ type: "paragraph", children });
  return parts;
}

export function readingParagraphs() {
  return (tree: Root) => {
    tree.children = tree.children.flatMap<Root["children"][number]>((node, index) =>
      node.type === "paragraph" ? paragraphs(node, index === 0) : [node]);
  };
}
