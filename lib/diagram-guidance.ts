import { prepareMermaidSource } from "./mermaid.ts";

export const diagramGuidance = `每张图只回答一个面试问题，读者在手机上应能一眼找到起点和结果。先选一条主路径，合并含义相同的步骤。例外、参数、原理说明留在正文或图注。删减会改变技术结论时，放弃 Mermaid。
流程或判断用 flowchart TD，自上而下，3–6 个节点，最多 6 条箭头。只设一个二选一判断，不画回路、交叉线、并行支线或子图。每行一条 --> 连线，分支用短标签。节点用字母 ID，中文短语尽量不超过 10 字，标签一律加英文双引号，方法名也要放在引号内。
只有“谁先向谁发消息”是重点时才用 sequenceDiagram。限定 2–3 个参与者、最多 5 条消息，使用 participant 和 ->> 或 -->>，不加 Note、循环、激活条或嵌套分支。
不用 HTML、样式指令、配色、图标、点击事件或图内大段说明。示例仅展示语法和信息密度：
flowchart TD
  A["读取缓存"] --> B{"命中？"}
  B -->|是| C["返回缓存值"]
  B -->|否| D["查询数据库"]`;

// Restrict new suggestions only. Existing diagrams and manual edits use the full renderer.
export function compactMermaid(source: string): string | null {
  if (source.length > 1500) return null;
  const prepared = prepareMermaidSource(source);
  const text = /^(?:flowchart|graph)\s/.test(prepared)
    ? prepared.replace(/(\w+)\[([^"\[\]<>\r\n]{1,20})\]/g, '$1["$2"]')
      .replace(/(\w+)\{([^"{}<>\r\n]{1,20})\}/g, '$1{"$2"}')
    : prepared;
  const [header, ...lines] = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const nodes = new Set<string>();
  if (header === "sequenceDiagram") {
    let messages = 0;
    for (const line of lines) {
      const participant = line.match(/^participant\s+(\w+)(?:\s+as\s+[^;<>]{1,20})?$/);
      if (participant) {
        nodes.add(participant[1]);
        continue;
      }
      const message = line.match(/^(\w+)\s*--?>>\s*(\w+)\s*:\s*[^;<>]{1,28}$/);
      if (!message) return null;
      nodes.add(message[1]);
      nodes.add(message[2]);
      messages++;
    }
    return nodes.size >= 2 && nodes.size <= 3 && messages >= 1 && messages <= 5 ? text : null;
  }
  if (!/^(?:flowchart|graph)\s+(?:TD|TB)$/.test(header) || lines.length > 6) return null;
  const outgoing = new Map<string, string[]>();
  for (const line of lines) {
    const edge = line.match(/^(.+?)\s*-->\s*(?:\|[^|;<>]{1,8}\|\s*)?(.+)$/);
    if (!edge) return null;
    const id = (part: string) => part.match(/^([A-Za-z]\w*)(?:\["[^"<>]{1,20}"\]|\{"[^"<>]{1,20}"\})?$/)?.[1];
    const from = id(edge[1]);
    const to = id(edge[2]);
    if (!from || !to) return null;
    nodes.add(from);
    nodes.add(to);
    const targets = outgoing.get(from) || [];
    if (targets.includes(to) || targets.length >= 2) return null;
    outgoing.set(from, [...targets, to]);
  }
  if (nodes.size < 3 || nodes.size > 6 || [...outgoing.values()].filter(list => list.length > 1).length > 1) return null;
  const targets = new Set([...outgoing.values()].flat());
  const roots = [...nodes].filter(node => !targets.has(node));
  if (roots.length !== 1) return null;
  const visited = new Set<string>();
  function walk(node: string, path: string[]): boolean {
    if (path.includes(node)) return false;
    visited.add(node);
    return (outgoing.get(node) || []).every(next => walk(next, [...path, node]));
  }
  return walk(roots[0], []) && visited.size === nodes.size ? text : null;
}
