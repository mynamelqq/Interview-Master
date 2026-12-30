const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const generated = new RegExp(
  "^" + uuid + "/" + uuid + "-" + uuid + "\\.(png|(?:q\\.)?webp|jpe?g)$",
  "i",
);

export function diagramPath(path: string) {
  return generated.test(path) ? "/api/diagram/" + path : null;
}
