export function isMermaidBlock(language: string | undefined, text: string): boolean {
  if (language?.toLowerCase() === "mermaid") return true;
  return /^\s*sequenceDiagram[ \t]*\r?\n\s*(?:participant|actor)\s+\S/.test(text);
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
