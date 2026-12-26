import { defaultTreeAdapter, html, parseFragment, serializeOuter, type DefaultTreeAdapterMap } from "parse5";

const namespace = "http://www.w3.org/2000/svg";
const tags = new Set("svg title desc g defs marker rect circle ellipse line polyline polygon path text tspan".split(" "));
const attributes = new Set((
  "id role aria-label aria-labelledby viewBox width height x y x1 x2 y1 y2 dx dy cx cy r rx ry d points transform " +
  "fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-opacity opacity " +
  "font-size font-weight font-family font-style text-anchor dominant-baseline alignment-baseline letter-spacing " +
  "preserveAspectRatio stroke-dashoffset stroke-miterlimit paint-order vector-effect " +
  "marker-start marker-end markerWidth markerHeight markerUnits refX refY orient"
).split(" "));

// Re-serialize a static subset so preview, approval and downloaded files use the same markup.
export function visualSvg(source: string, layout = false): string | null {
  const raw = source.trim().replace(/^```(?:svg|xml)?\s*\n([\s\S]*?)\n```$/i, "$1")
    .trim().replace(/^<\?xml\s+[^<>]*\?>\s*/i, "");
  if (raw.length > 24000 || !/^<svg\s/i.test(raw) || !/<\/svg>$/i.test(raw)) return null;
  let invalid = false;
  const fragment = parseFragment(raw, { sourceCodeLocationInfo: true, onParseError: () => { invalid = true; } });
  const root = fragment.childNodes[0];
  if (invalid || fragment.childNodes.length !== 1 || !root || !("tagName" in root) || root.tagName !== "svg") return null;
  if (attr(root, "viewBox") === undefined) {
    const w = attr(root, "width")?.replace(/px$/, "");
    const h = attr(root, "height")?.replace(/px$/, "");
    if (!w || !h || !Number.isFinite(Number(w)) || !Number.isFinite(Number(h))) return null;
    set(root, "viewBox", `0 0 ${Number(w)} ${Number(h)}`);
  }
  const box = attr(root, "viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (box?.length !== 4 || box.some(n => !Number.isFinite(n) || Math.abs(n) > 4096)) return null;
  const [, , width, height] = box;
  if (width < 1 || height < 1 || width > height * 6 || height > width * 6) return null;

  let count = 0;
  let visible = false;
  const ids = new Set<string>();
  const markers = new Set<string>();
  const references = new Set<string>();
  function check(node: DefaultTreeAdapterMap["element"], depth: number, definition: boolean): boolean {
    const tag = node.tagName;
    if (++count > 240 || depth > 12 || !tags.has(tag) || node.namespaceURI !== namespace || (depth && tag === "svg")) return false;
    const loc = node.sourceCodeLocation;
    if (!loc?.startTag || (!loc.endTag && !raw.slice(loc.startOffset, loc.startTag.endOffset).endsWith("/>"))) return false;
    const hidden = definition || tag === "defs" || tag === "marker";
    if (!hidden && /^(rect|circle|ellipse|line|polyline|polygon|path|text)$/.test(tag)) visible = true;
    for (const { name, value, prefix } of node.attrs) {
      if (name === "xmlns" && !depth && value === namespace && !prefix) continue;
      if (prefix || !attributes.has(name) || /[\\<>]/.test(value)) return false;
      if (name === "id") {
        if (!/^[\w-]+$/.test(value) || ids.has(value)) return false;
        ids.add(value);
        if (tag === "marker") markers.add(value);
      }
      if (name === "fill" || name === "stroke") {
        if (!/^(?:#[\da-f]{3,8}|[a-z]+|rgba?\([\d.,%\s]+\))$/i.test(value)) return false;
      }
      if (name.startsWith("marker-")) {
        const ref = /^url\(#([\w-]+)\)$/.exec(value);
        if (!ref || hidden) return false;
        references.add(ref[1]);
      }
    }
    return node.childNodes.every(child => "tagName" in child ? check(child, depth + 1, hidden)
      : "value" in child ? !child.value.trim() || ["text", "tspan", "title", "desc"].includes(tag)
        : child.nodeName === "#comment" && !child.data.includes("--"));
  }
  if (!check(root, 0, false) || !visible || [...references].some(id => !markers.has(id))) return null;
  root.attrs = root.attrs.filter(attr => !["width", "height", "xmlns", "font-family"].includes(attr.name));
  root.attrs.push({ name: "xmlns", value: namespace }, { name: "width", value: String(width) },
    { name: "height", value: String(height) }, { name: "font-family", value: "system-ui, Microsoft YaHei, sans-serif" });
  if (layout) improveSpacing(root, box[0], width);
  const result = serializeOuter(root).replaceAll("&nbsp;", "&#160;");
  return result.length <= 24000 ? result : null;
}

type SvgNode = DefaultTreeAdapterMap["element"];

function attr(node: SvgNode, name: string) {
  return node.attrs.find(item => item.name === name)?.value;
}

function set(node: SvgNode, name: string, value: string) {
  const item = node.attrs.find(item => item.name === name);
  if (item) item.value = value;
  else node.attrs.push({ name, value });
}

type Bounds = { left: number; right: number; top: number; bottom: number };

function intersects(a: Bounds, b: Bounds, gap: number) {
  return a.left < b.right + gap && a.right > b.left - gap &&
    a.top < b.bottom + gap && a.bottom > b.top - gap;
}

function labelWidth(value: string, size: number) {
  return Array.from(value).reduce((sum, char) =>
    sum + size * (/[ ilI.,:]/.test(char) ? 0.36 : /[a-zA-Z0-9]/.test(char) ? 0.7 : 1.03), 0);
}

// Find free space near each connector without changing the node or arrow geometry.
function spaceConnectorLabels(nodes: SvgNode[], left: number, width: number) {
  const frames: Bounds[] = [];
  const wires: Bounds[] = [];
  for (const node of nodes) {
    if (attr(node, "transform")) continue;
    if (node.tagName === "rect") {
      const x = Number(attr(node, "x") ?? 0);
      const y = Number(attr(node, "y") ?? 0);
      const w = Number(attr(node, "width"));
      if (w < width) frames.push({ left: x, right: x + w, top: y, bottom: y + Number(attr(node, "height")) });
    }
    if (node.tagName !== "path") continue;
    const d = attr(node, "d") || "";
    if (!/^M[\d.]+ [\d.]+( [HV][\d.]+)+$/.test(d)) continue;
    const [start, first, ...turns] = d.split(" ");
    let x = Number(start.slice(1)), y = Number(first);
    for (const turn of turns) {
      const nextX = turn[0] === "H" ? Number(turn.slice(1)) : x;
      const nextY = turn[0] === "V" ? Number(turn.slice(1)) : y;
      if (x !== nextX || y !== nextY) wires.push({
        left: Math.min(x, nextX), right: Math.max(x, nextX),
        top: Math.min(y, nextY), bottom: Math.max(y, nextY),
      });
      x = nextX;
      y = nextY;
    }
  }
  if (!wires.length || !frames.length) return;
  const placed: Bounds[] = [];
  for (const node of nodes) {
    if (node.tagName !== "text" || attr(node, "transform") || node.childNodes.length !== 1) continue;
    const child = node.childNodes[0];
    if (!("value" in child)) continue;
    const x = Number(attr(node, "x")), y = Number(attr(node, "y"));
    const size = Number(attr(node, "font-size"));
    if (!Number.isFinite(x + y + size) || size <= 0) continue;
    if (frames.some(box => y >= box.top && y <= box.bottom && x >= box.left && x <= box.right)) continue;
    const above = Math.max(...frames.filter(box => box.bottom < y).map(box => box.bottom));
    const below = Math.min(...frames.filter(box => box.top > y).map(box => box.top));
    if (!Number.isFinite(above + below)) continue;
    const anchor = attr(node, "text-anchor");
    const remaining = left + width - x - 10;
    if (anchor === "start" && remaining > size * 3 && labelWidth(child.value, size) > remaining &&
        below - above > size * 3 && /^[\p{Script=Han}]+$/u.test(child.value)) {
      const chars = Array.from(child.value);
      const split = Math.ceil(chars.length / 2);
      const lines = [chars.slice(0, split).join(""), chars.slice(split).join("")];
      const box = { left: x, right: x + split * size, top: y - 1.6 * size, bottom: y + size };
      if (box.right < left + width - 8 && box.top > above && box.bottom < below &&
          !placed.some(other => intersects(box, other, 6)) && !wires.some(other => intersects(box, other, 4))) {
        defaultTreeAdapter.detachNode(child);
        lines.forEach((part, i) => {
          const span = defaultTreeAdapter.createElement("tspan", html.NS.SVG,
            [{ name: "x", value: String(x) }, { name: "y", value: String(y + (i - 0.5) * 1.25 * size) }]);
          defaultTreeAdapter.insertText(span, part);
          defaultTreeAdapter.appendChild(node, span);
        });
        placed.push(box);
        continue;
      }
    }
    const original = x + (anchor === "middle" ? 0 : anchor === "end" ? -1 : 1) * labelWidth(child.value, size) / 2;
    let best: { cost: number; bounds: Bounds; cx: number; baseline: number; font: number } | undefined;
    for (const font of [size, size * 0.9, size * 0.8]) {
      const half = labelWidth(child.value, font) / 2;
      for (let baseline = Math.max(above + font + 6, y - 56); baseline <= Math.min(below - 10, y + 56); baseline += 3) {
        for (let cx = Math.max(left + half + 12, original - 80); cx <= Math.min(left + width - half - 12, original + 80); cx += 4) {
          const cost = Math.abs(original - cx) + Math.abs(baseline - y) * 1.25 + (size - font) * 10;
          if (best && best.cost <= cost) continue;
          const bounds = { left: cx - half, right: cx + half, top: baseline - font, bottom: baseline + font * 0.22 };
          if (placed.some(box => intersects(bounds, box, 6)) || frames.some(box => intersects(bounds, box, 4))) continue;
          let total = cost;
          for (const wire of wires) {
            if (intersects(bounds, wire, 5)) total += 55;
            if (best && total >= best.cost) break;
          }
          if (!best || total < best.cost) best = { cost: total, bounds, cx, baseline, font };
        }
      }
    }
    if (!best) continue;
    placed.push(best.bounds);
    set(node, "x", String(best.cx));
    set(node, "y", String(best.baseline));
    set(node, "font-size", String(best.font));
    set(node, "text-anchor", "middle");
    set(node, "paint-order", "stroke");
    set(node, "stroke", "#fff");
    set(node, "stroke-width", "4");
    set(node, "stroke-linejoin", "round");
  }
}

// Balance consecutive Chinese lines inside a card, keeping the original text and line count.
function balanceCardLines(nodes: SvgNode[]) {
  let previous: SvgNode | undefined;
  for (const node of nodes) {
    const first = previous?.childNodes[0];
    const last = node.childNodes[0];
    const size = Number(attr(node, "font-size"));
    if (node.tagName === "text" && previous?.tagName === "text" &&
        node.childNodes.length === 1 && previous.childNodes.length === 1 &&
        first && "value" in first && last && "value" in last &&
        attr(node, "text-anchor") === "middle" && attr(previous, "text-anchor") === "middle" &&
        attr(node, "x") === attr(previous, "x") && attr(node, "fill") === attr(previous, "fill") &&
        Number(attr(previous, "font-size")) === size &&
        Math.abs(Number(attr(node, "y")) - Number(attr(previous, "y")) - size * 1.35) < size * 0.3 &&
        /^[\p{Script=Han}，、]{4,}$/u.test(first.value) && /^\p{Script=Han}$/u.test(last.value)) {
      const joined = Array.from(first.value + last.value);
      const comma = joined.lastIndexOf("，");
      const split = comma >= 2 && comma < joined.length - 2 ? comma + 1 : Math.ceil(joined.length / 2);
      first.value = joined.slice(0, split).join("");
      last.value = joined.slice(split).join("");
    }
    previous = node;
  }
}

// Keep the original source editable. Only adjust geometry in the displayed copy.
function improveSpacing(root: SvgNode, left: number, width: number) {
  const elements = (parent: SvgNode) => parent.childNodes.filter((node): node is SvgNode => "tagName" in node);
  const nodes = elements(root);
  balanceCardLines(nodes);
  spaceConnectorLabels(nodes, left, width);
  for (const marker of nodes.flatMap(node => node.tagName === "defs" ? elements(node) : [node])) {
    if (marker.tagName !== "marker" || attr(marker, "markerUnits") === "userSpaceOnUse") continue;
    const w = Number(attr(marker, "markerWidth"));
    const h = Number(attr(marker, "markerHeight"));
    if (!(w > 0 && h > 0 && Math.max(w, h) >= 6)) continue;
    // Convert simple right-facing triangle tips only. Preserve custom marker shapes.
    const [tip] = elements(marker);
    const points = attr(marker, "viewBox") || tip?.tagName !== "path" ? [] :
      attr(tip, "d")?.trim().split(/[MLZ,\s]+/).filter(Boolean).map(Number);
    if (points?.length === 6 && points.join() === [0, 0, w, h / 2, 0, h].join() &&
        attr(tip, "fill") && attr(tip, "fill") !== "none" && !attr(tip, "transform")) {
      set(tip, "stroke", attr(tip, "fill")!);
      set(tip, "fill", "none");
      set(tip, "stroke-width", String(w * 0.14));
      set(tip, "d", `M1 1 L${w - 1} ${h / 2} L1 ${h - 1}`);
      set(marker, "refX", String(w - 1));
    }
    if (!attr(marker, "viewBox")) set(marker, "viewBox", `0 0 ${w} ${h}`);
    const scale = 11 / Math.max(w, h);
    set(marker, "markerUnits", "userSpaceOnUse");
    set(marker, "markerWidth", String(w * scale));
    set(marker, "markerHeight", String(h * scale));
  }
  const labels = nodes.filter(node => node.tagName === "text");
  for (const label of labels) {
    if (attr(label, "transform") || attr(label, "text-anchor") !== "middle") continue;
    const x = Number(attr(label, "x"));
    const y = Number(attr(label, "y"));
    const size = Number(attr(label, "font-size"));
    if (!(size > 0)) continue;
    const spans = elements(label);
    if (spans.length) {
      const frame = nodes.find(node => {
        if (node.tagName !== "rect" || attr(node, "transform")) return false;
        const top = Number(attr(node, "y"));
        return Number(attr(node, "x")) + Number(attr(node, "width")) / 2 === x &&
          top < y && top + Number(attr(node, "height")) > y && Number(attr(node, "width")) < width / 2;
      });
      if (frame) {
        const available = Number(attr(frame, "width")) - 16;
        const longest = Math.max(...spans.map(span => span.childNodes.reduce((sum, child) =>
          sum + ("value" in child ? Array.from(child.value.trim()).reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 0.56 : 1), 0) : 0), 0)));
        if (longest * size > available && available > 0) {
          set(label, "font-size", String(Math.max(size * 0.85, Math.floor(available / longest))));
        }
      }
      continue;
    }
    // Wrap a centered label upward only if its entire rectangle has room above it.
    const value = label.childNodes[0];
    if (label.childNodes.length === 1 && value && "value" in value && !attr(label, "dy")) {
      const frame = nodes.filter(node => node.tagName === "rect" && !attr(node, "transform") &&
        Number(attr(node, "x")) + Number(attr(node, "width")) / 2 === x &&
        Number(attr(node, "y")) < y && Number(attr(node, "y")) + Number(attr(node, "height")) > y)
        .sort((a, b) => Number(attr(a, "width")) - Number(attr(b, "width")))[0];
      if (frame) {
        const available = Number(attr(frame, "width")) - 8;
        const lines: string[] = [];
        let line = "";
        let used = 0;
        for (const token of value.value.match(/[a-zA-Z0-9]+|./gu) || []) {
          const advance = size * (/^[a-zA-Z0-9]+$/.test(token) ? token.length * 0.7 : /[\s/]/.test(token) ? 0.4 : 1);
          if (line && (used + advance > available || (line.endsWith("/") && used > available * 0.6 && value.value.length * size > available))) {
            lines.push(line);
            line = "";
            used = 0;
          }
          used += advance;
          line += token;
        }
        lines.push(line);
        const spacing = size * 1.2;
        const first = y - (lines.length - 1) * spacing;
        if (lines.length > 1 && first - size > Number(attr(frame, "y")) &&
            !labels.some(other => other !== label && Number(attr(other, "x")) === x &&
              Number(attr(other, "y")) >= first - spacing && Number(attr(other, "y")) < y)) {
          defaultTreeAdapter.detachNode(value);
          lines.forEach((part, index) => {
            const span = defaultTreeAdapter.createElement("tspan", html.NS.SVG,
              [{ name: "x", value: String(x) }, { name: "y", value: String(first + spacing * index) }]);
            defaultTreeAdapter.insertText(span, part);
            defaultTreeAdapter.appendChild(label, span);
          });
          continue;
        }
      }
    }
    const vertical = nodes.some(node => node.tagName === "line" && !attr(node, "transform") &&
      attr(node, "marker-end") && Number(attr(node, "x1")) === x && Number(attr(node, "x2")) === x &&
      (y - Number(attr(node, "y1"))) * (y - Number(attr(node, "y2"))) < 0);
    if (!vertical || labels.some(other => other !== label && Math.abs(Number(attr(other, "y")) - y) < size * 1.2)) continue;
    const length = label.childNodes.reduce((sum, child) => sum + ("value" in child ? Array.from(child.value).length : 0), 0);
    const required = size * length + 32;
    const direction = left + width - x >= required ? 1 : x - left >= required ? -1 : 0;
    if (!direction) continue;
    set(label, "x", String(x + direction * 14));
    set(label, "text-anchor", direction > 0 ? "start" : "end");
  }
}
