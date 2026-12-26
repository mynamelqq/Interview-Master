import { parseFragment, serializeOuter, type DefaultTreeAdapterMap } from "parse5";

const namespace = "http://www.w3.org/2000/svg";
const tags = new Set("svg title desc g defs marker rect circle ellipse line polyline polygon path text tspan".split(" "));
const attributes = new Set((
  "id role aria-label aria-labelledby viewBox width height x y x1 x2 y1 y2 dx dy cx cy r rx ry d points transform " +
  "fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-opacity opacity " +
  "font-size font-weight font-family text-anchor dominant-baseline alignment-baseline letter-spacing " +
  "marker-start marker-end markerWidth markerHeight markerUnits refX refY orient"
).split(" "));

// Re-serialize a static subset so preview, approval and downloaded files use the same markup.
export function visualSvg(source: string, layout = false): string | null {
  const raw = source.trim().replace(/^```(?:svg|xml)?\s*\n([\s\S]*?)\n```$/i, "$1").trim();
  if (raw.length > 24000 || !/^<svg\s/i.test(raw) || !/<\/svg>$/i.test(raw)) return null;
  let invalid = false;
  const fragment = parseFragment(raw, { sourceCodeLocationInfo: true, onParseError: () => { invalid = true; } });
  const root = fragment.childNodes[0];
  if (invalid || fragment.childNodes.length !== 1 || !root || !("tagName" in root) || root.tagName !== "svg") return null;
  const box = root.attrs.find(attr => attr.name === "viewBox")?.value.trim().split(/[\s,]+/).map(Number);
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

// Keep the original source editable. Only adjust geometry in the displayed copy.
function improveSpacing(root: SvgNode, left: number, width: number) {
  const elements = (parent: SvgNode) => parent.childNodes.filter((node): node is SvgNode => "tagName" in node);
  const nodes = elements(root);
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
