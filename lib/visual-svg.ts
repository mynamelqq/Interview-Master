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
export function visualSvg(source: string): string | null {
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
  const result = serializeOuter(root).replaceAll("&nbsp;", "&#160;");
  return result.length <= 24000 ? result : null;
}
