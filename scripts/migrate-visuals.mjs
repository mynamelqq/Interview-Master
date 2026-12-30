import { createClient } from "@supabase/supabase-js";
import { qiniu } from "../lib/qiniu.ts";
import { visualWebp } from "../lib/visual-webp.ts";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } });
const paths = [];
for (let start = 0; ; start += 500) {
  const { data, error } = await db.from("knowledge_point_visuals").select("storage_path")
    .not("storage_path", "is", null).order("id").range(start, start + 499);
  if (error) throw new Error(error.message.includes("exceed_storage_size_quota")
    ? "Supabase 超出存储额度，恢复下载权限后重试" : error.message);
  for (const row of data) if (!row.storage_path.endsWith(".q.webp")) paths.push(row.storage_path);
  if (data.length < 500) break;
}
const queue = [...new Set(paths)].slice(0, process.argv.includes("--all") ? undefined : 1);
const stats = { total: queue.length, skipped: 0, verified: 0, failed: 0, original: 0, compressed: 0 };
console.log("Available", paths.length);
async function copy(path) {
  const existing = await qiniu("GET", path);
  if (existing.ok) {
    const bytes = Buffer.from(await existing.arrayBuffer());
    if (existing.headers.get("content-type") !== "image/webp" || bytes.length < 12 ||
      bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length)
      throw new Error("Unexpected target");
    stats.skipped++;
    return;
  }
  await existing.body?.cancel();
  const { data, error } = await db.storage.from("knowledge-visuals").download(path);
  if (error) throw new Error(error.message);
  const bytes = await visualWebp(new Uint8Array(await data.arrayBuffer()));
  await qiniu("PUT", path, bytes);
  const result = await qiniu("GET", path);
  if (!result.ok || !bytes.equals(Buffer.from(await result.arrayBuffer()))) throw new Error("Verification failed");
  stats.verified++;
  stats.original += data.size;
  stats.compressed += bytes.length;
}
async function worker() {
  while (queue.length) {
    const path = queue.shift();
    try {
      await copy(path);
    } catch (error) {
      console.error(path, error.message);
      stats.failed++;
      process.exitCode = 1;
      if (stats.failed >= 10) { queue.length = 0; return; }
    }
    if ((stats.verified + stats.skipped) % 100 === 0) console.log(stats);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
console.log(stats);
