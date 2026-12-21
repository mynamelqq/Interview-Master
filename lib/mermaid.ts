const flowchartHeader = /^\s*(?:flowchart|graph)\s+(?:TD|TB|BT|LR|RL)\b/i;

export function isMermaidBlock(language: string | undefined, text: string): boolean {
  if (language?.toLowerCase() === "mermaid") return true;
  if (flowchartHeader.test(text) && /-->|==>|-\.->/.test(text)) return true;
  return /^\s*sequenceDiagram[ \t]*\r?\n\s*(?:participant|actor)\s+\S/.test(text);
}

export function prepareMermaidSource(source: string): string {
  const text = source.trim().replace(/^```(?:mermaid|less)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i, "$1");
  if (!flowchartHeader.test(text)) return repairSequenceNotes(text);

  // Parentheses in method calls are shape delimiters outside quoted labels.
  // Leave compound shapes such as [(database)] and [[subroutine]] intact.
  return text.replace(/([\w-]+)\[([^"\[\]\r\n]+)\]/g, (node, id, label: string) => {
    if (!/[()]/.test(label) || /^[(/\\]/.test(label)) return node;
    return `${id}["${label}"]`;
  });
}

export function repairSequenceNotes(source: string): string {
  if (!/^\s*sequenceDiagram\b/i.test(source)) return source;

  const lines: string[] = [];
  let inNote = false;
  for (const line of source.split(/\r?\n/)) {
    const text = line.trim();
    // A raw newline ends a Note. Only join Chinese prose, never a signal or directive.
    if (inNote && /^\p{Script=Han}[^<>:;()-]*$/u.test(text)) {
      lines[lines.length - 1] += "<br/>" + text;
      continue;
    }
    inNote = /^note\s+(?:over|(?:left|right)\s+of)\s+[^:;]+:[^;]*$/i.test(text);
    lines.push(line);
  }
  return lines.join("\n");
}
