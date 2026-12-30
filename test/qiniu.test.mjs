import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { objectKey } from "../lib/qiniu.ts";
import { diagramPath } from "../lib/diagram-path.ts";
import { visualWebp } from "../lib/visual-webp.ts";

test("versioned diagram URLs support legacy mirrors and new Qiniu files", () => {
  const id = crypto.randomUUID();
  const base = id + "/" + id + "-" + id;
  assert.equal(objectKey(base + ".png"), "knowledge-visuals/" + base + ".png.webp");
  assert.equal(objectKey(base + ".q.webp"), "knowledge-visuals/" + base + ".q.webp");
  assert.equal(diagramPath(base + ".q.webp"), "/api/diagram/" + base + ".q.webp");
  for (const suffix of [".q.png", ".webp?x", "/../bad", ".webp#fragment"]) {
    assert.throws(() => objectKey(base + suffix));
  }
});

test("WebP conversion preserves pixel dimensions", async () => {
  const input = await sharp({ create: { width: 93, height: 65, channels: 3, background: "white" } }).png().toBuffer();
  const result = await sharp(await visualWebp(input)).metadata();
  assert.deepEqual([result.format, result.width, result.height], ["webp", 93, 65]);
});
