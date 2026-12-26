type Box = { row: number; x: number; y: number; w: number; h: number };
const palette = {
  neutral: ["#f1f2f4", "#64748b", "#38465a"],
  blue: ["#ebf2ff", "#397dfa", "#225ec1"],
  green: ["#e9f7ef", "#15a35a", "#08763d"],
  orange: ["#fff2e3", "#e68416", "#a95108"],
};

function escapeText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// Use conservative glyph widths so the same SVG works without browser font measurement.
function wrap(value: string, width: number, size: number) {
  const lines: string[] = [];
  let line = "";
  let used = 0;
  const measure = (token: string) => Array.from(token).reduce((sum, c) => sum + size *
    (/[ilI.,:;() ]/.test(c) ? 0.36 : /[MWmw]/.test(c) ? 0.95 : /[a-z0-9]/i.test(c) ? 0.64 : 1.02), 0);
  const words = value.trim().match(/\([^()]*\)|（[^（）]*）|[\w./+-]+|./gu) || [];
  for (const char of words.flatMap(word => measure(word) > width ? Array.from(word) : [word])) {
    const advance = measure(char);
    if (line && used + advance > width) {
      lines.push(line.trim());
      line = "";
      used = 0;
    }
    line += char;
    used += advance;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

function text(x: number, y: number, value: string, size: number, color: string) {
  return `<text x="${x}" y="${y}" text-anchor="middle" font-size="${size}" fill="${color}">${escapeText(value)}</text>`;
}

function canvas(width: number, height: number, parts: string[]) {
  const padding = Math.max(0, Math.ceil((width / 6 - height) / 2));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${-padding} ${width} ${height + 2 * padding}">\n${parts.join("\n")}\n</svg>`;
}

function sequenceSvg(participants: unknown[], messages: unknown[]) {
  if (!messages.length || participants.length < 2 || new Set(participants).size !== participants.length) return null;
  const width = Math.max(720, participants.length * 230);
  const step = (width - 220) / (participants.length - 1);
  const parts: string[] = [];
  let first = 0;
  for (const [i, name] of participants.entries()) {
    if (typeof name !== "string" || !name.trim()) return null;
    const lines = wrap(name, 190, 25);
    lines.forEach((line, j) => parts.push(text(110 + i * step, 42 + j * 32, line, 25, "#17191c")));
    first = Math.max(first, lines.length * 32 + 33);
  }
  let y = first;
  for (const message of messages) {
    if (!message || typeof message !== "object") return null;
    const { from, to, label } = message as Record<string, unknown>;
    const a = participants.indexOf(from);
    const b = participants.indexOf(to);
    if (a < 0 || b < 0 || a === b || typeof label !== "string") return null;
    const x = 110 + a * step;
    const end = 110 + b * step;
    const color = a < b ? "#506682" : "#088553";
    const direction = Math.sign(end - x);
    y += 14;
    for (const line of wrap(label, Math.abs(end - x) - 32, 22)) {
      y += 29;
      parts.push(text((x + end) / 2, y, line, 22, "#17191c"));
    }
    y += 19;
    parts.push(`<path d="M${x} ${y} H${end} m${-15 * direction} -9 l${15 * direction} 9 l${-15 * direction} 9" fill="none" stroke="${color}" stroke-width="2.8" stroke-linejoin="round"/>`);
    y += 30;
  }
  participants.forEach((_, i) => parts.unshift(`<path d="M${110 + i * step} ${first} V${y}" stroke="#b3bac4" stroke-width="2" stroke-dasharray="8 8"/>`));
  return canvas(width, y + 18, parts);
}

function segmentsSvg(segments: unknown[]) {
  const cell = Math.max(154, 672 / segments.length);
  const width = 48 + cell * segments.length;
  const parts: string[] = [];
  const columns = [];
  for (const segment of segments) {
    if (!segment || typeof segment !== "object") return null;
    const { label, detail } = segment as Record<string, unknown>;
    if (typeof label !== "string" || !label.trim()) return null;
    const title = wrap(label, cell - 20, 23);
    const note = detail == null ? [] : wrap(String(detail), cell - 20, 20);
    columns.push({ title, note, h: 30 * title.length + 27 * note.length });
  }
  const height = Math.max(96, ...columns.map(c => c.h + 38));
  const colors = [palette.blue, palette.green, palette.orange, palette.neutral];
  for (const [i, column] of columns.entries()) {
    const [fill, stroke, ink] = colors[i % colors.length];
    const x = 24 + cell * i;
    parts.push(`<rect x="${x}" y="24" width="${cell}" height="${height}" stroke="${stroke}" stroke-width="2" fill="${fill}"/>`);
    let y = 24 + (height - column.h) / 2 + 22;
    for (const line of column.title) {
      parts.push(text(x + cell / 2, y, line, 23, "#17191c"));
      y += 30;
    }
    for (const line of column.note) {
      parts.push(text(x + cell / 2, y, line, 20, ink));
      y += 27;
    }
  }
  return canvas(width, height + 48, parts);
}

// Structured alternatives for diagrams that benefit from automatic spacing.
export function structureSvg(graph: unknown): string | null {
  if (!graph || typeof graph !== "object") return null;
  const fields = graph as Record<string, unknown>;
  const nested = Object.values(fields).find(value => value && typeof value === "object" &&
    ("participants" in value || "segments" in value || "rows" in value));
  const layout = (fields.rows || fields.participants || fields.segments ? fields : nested ?? fields) as Record<string, unknown>;
  const { participants, messages, segments } = layout;
  if (Array.isArray(participants) && Array.isArray(messages) && messages.length) return sequenceSvg(participants, messages);
  if (Array.isArray(segments) && segments.length) return segmentsSvg(segments);
  const { rows: input, links: edges = [] } = layout;
  if (!Array.isArray(input) || !input.length || !Array.isArray(edges)) return null;
  const links: { from: string; to: string; kind: string; label?: string; reverseLabel?: string }[] = [];
  for (const edge of edges) {
    if (!edge?.from || !edge?.to) return null;
    const reverse = links.find(link => edge.kind === "arrow" && link.kind === "arrow" &&
      link.from === edge.to && link.to === edge.from);
    if (reverse) {
      reverse.kind = "both";
      reverse.reverseLabel = edge.label;
    } else links.push({ ...edge });
  }
  const rows = input.map(row => Array.isArray(row) ? row : row?.nodes ?? [row]);
  // Some models flatten the rows array. Recover levels from the incoming edges.
  if (input.every(node => node?.id) && links.length) {
    const pending = new Set(input);
    rows.length = 0;
    while (pending.size) {
      const ids = new Set(Array.from(pending, node => node.id));
      const children = new Set(links.filter(link => ids.has(link?.from)).map(link => link.to));
      const next = Array.from(pending).filter(node => !children.has(node.id));
      if (!next.length) {
        rows.push(...Array.from(pending, node => [node]));
        break;
      }
      rows.push(next);
      for (const node of next) pending.delete(node);
    }
  }
  if (rows.some(row => !Array.isArray(row) || !row.length)) return null;
  // When whole layers are out of order, move them together to reduce skipped levels.
  function distance() {
    const levels = new Map<string, number>();
    rows.forEach((row, i) => row.forEach((node: { id?: string }) => { if (node?.id) levels.set(node.id, i); }));
    return links.reduce((sum, link) => sum + Math.abs((levels.get(link.from) ?? 0) - (levels.get(link.to) ?? 0)), 0);
  }
  let cost = distance();
  for (let i = 0; i < rows.length && cost > links.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      [rows[i], rows[j]] = [rows[j], rows[i]];
      const next = distance();
      if (next < cost) cost = next;
      else [rows[i], rows[j]] = [rows[j], rows[i]];
    }
  }
  const boxes = new Map<string, Box>();
  const shapes: string[] = [];
  const paths: string[] = [];
  const labels: string[] = [];
  const gap = 36;
  const columns = rows.reduce((max, row) => Array.isArray(row) ? Math.max(max, row.length) : max, 0);
  const width = Math.max(720, 48 + columns * 184 + (columns - 1) * gap);
  let y = 24;
  for (const [index, row] of rows.entries()) {
    if (!Array.isArray(row) || !row.length) return null;
    const w = (width - 48 - gap * (row.length - 1)) / row.length;
    const items = [];
    for (const node of row) {
      if (!node || typeof node.id !== "string" || !node.id || typeof node.label !== "string" ||
        !node.label.trim() || node.label.length > 100 || (node.detail != null && (typeof node.detail !== "string" || node.detail.length > 180))) return null;
      const tone = Object.hasOwn(palette, node.tone) ? node.tone as keyof typeof palette : "neutral";
      const title = wrap(node.label, w - 28, 25);
      const detail = wrap(node.detail || "", w - 28, 21);
      items.push({ id: node.id, title, detail, colors: palette[tone], height: title.length * 32 + detail.length * 29 });
    }
    const h = Math.max(76, ...items.map(item => item.height + 32));
    for (const [col, item] of items.entries()) {
      if (boxes.has(item.id)) return null;
      const x = 24 + col * (w + gap);
      boxes.set(item.id, { x, y, w, h, row: index });
      const [fill, stroke, accent] = item.colors;
      shapes.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="11" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`);
      let baseline = y + (h - item.height) / 2 + 24;
      for (const line of item.title) {
        shapes.push(text(x + w / 2, baseline, line, 25, "#17191c"));
        baseline += 32;
      }
      for (const line of item.detail) {
        shapes.push(text(x + w / 2, baseline, line, 21, accent));
        baseline += 29;
      }
    }
    y += h + 86;
  }
  for (const link of links) {
    const from = boxes.get(link?.from);
    const to = boxes.get(link?.to);
    if (!from || !to || from === to) return null;
    const [top, bottom] = from.row < to.row ? [from, to] : [to, from];
    const upper = top.y + top.h;
    const lower = bottom.y;
    const middle = (upper + lower) / 2;
    const center = (box: Box) => box.x + box.w / 2;
    let x1 = center(top);
    let x2 = center(bottom);
    const arrow = link.kind === "arrow" || link.kind === "both";
    // On a shared wide endpoint, align arrows with their individual lanes.
    if (arrow && x2 > top.x + 32 && x2 < top.x + top.w - 32) x1 = x2;
    if (arrow && x1 > bottom.x + 32 && x1 < bottom.x + bottom.w - 32) x2 = x1;
    // Offset diagonal edges away from the vertical connections in the same column.
    if (arrow && x1 !== x2) {
      const direction = Math.sign(x2 - x1);
      x1 += direction * top.w / 4;
      x2 -= direction * bottom.w / 4;
    }
    const draw = (down: boolean, offset: number, label: unknown) => {
      const a = x1 + offset;
      const b = x2 + offset;
      if (bottom.row - top.row !== 1) {
        const source = down ? top : bottom;
        const target = down ? bottom : top;
        const start = source.y + (source.row === 0 ? source.h : 0);
        const end = target.y + (target.row === 0 ? target.h : 0);
        const sign = source.row === 0 ? 1 : -1;
        const endSign = target.row === 0 ? 1 : -1;
        const lane = start + sign * (36 + offset);
        const exit = end + endSign * (36 + offset);
        const sx = center(source) + offset;
        const tx = center(target) + offset;
        const route = lane === exit ? "" : ` H${offset > 0 ? width - 10 : 10} V${exit}`;
        paths.push(`<path d="M${sx} ${start} V${lane}${route} H${tx} V${end + endSign * 2}" fill="none" stroke="#333b45" stroke-width="2"${arrow ? ' marker-end="url(#head)"' : ""}/>`);
        if (typeof label === "string" && label) labels.push(text(lane === exit ? (sx + tx) / 2 : sx + 42, lane - 6, label, 18, "#333b45"));
        return;
      }
      const bend = middle - Math.sign(b - a) * offset * 0.65;
      const d = down ? `M${a} ${upper} V${bend} H${b} V${lower - 2}`
        : `M${b} ${lower} V${bend} H${a} V${upper + 2}`;
      paths.push(`<path d="${d}" fill="none" stroke="${arrow ? "#262c34" : "#858b92"}" stroke-width="2"${arrow ? ' marker-end="url(#head)"' : ""}/>`);
      if (typeof label === "string" && label.trim()) {
        const side = offset < 0 ? -1 : 1;
        const x = a === b ? a + side * 14 : (a + b) / 2;
        const anchor = a === b ? (side > 0 ? "start" : "end") : "middle";
        const baseline = a === b ? middle + 7 : bend + (bend > middle ? 22 : -10);
        labels.push(`<text x="${x}" y="${baseline}" text-anchor="${anchor}" font-size="20" fill="#333b45">${escapeText(label)}</text>`);
      }
    };
    const both = link.kind === "both";
    draw(from === top, both ? -16 : 0, link.label);
    if (both) draw(from !== top, 16, link.reverseLabel);
  }
  const height = y - 62 + (rows.length === 1 && links.length ? 80 : 0);
  const padding = Math.max(0, Math.ceil((width / 6 - height) / 2));
  return [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${-padding} ${width} ${height + 2 * padding}">`,
    '<defs><marker id="head" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="18" refX="13" refY="9" orient="auto"><path d="M3 2 L13 9 L3 16" stroke="#262c34" stroke-width="2" fill="none"/></marker></defs>',
    ...shapes, ...paths, ...labels, "</svg>"].join("\n");
}
