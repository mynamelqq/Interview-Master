import { visualAdmin } from "@/lib/visual-auth";
import { removeDiagram } from "@/lib/qiniu";

export async function POST(request: Request) {
  const access = await visualAdmin(request);
  if (access.error) return access.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.visualId !== "string") return Response.json({ error: "缺少图示 ID" }, { status: 400 });
  const { db } = access;
  const { data, error } = await db.from("knowledge_point_visuals").delete()
    .eq("id", body.visualId).select("storage_path").single();
  if (error) return Response.json({ error: error.message }, { status: 400 });
  if (data.storage_path) {
    try { await removeDiagram(db, data.storage_path); }
    catch { return Response.json({ warning: "图示已删除，存储文件清理失败" }); }
  }
  return Response.json({ deleted: true });
}
