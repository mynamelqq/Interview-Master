import { diagramPath } from "@/lib/diagram-path";
import { qiniu, qiniuEnabled } from "@/lib/qiniu";

// Only public, versioned objects. Never forward cookies or authorization.
export async function GET(
  request: Request,
  context: { params: Promise<{ point: string; file: string }> },
) {
  const { point, file } = await context.params;
  const path = point + "/" + file;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base || !diagramPath(path) || new URL(request.url).search)
    return new Response(null, { status: 404 });
  const url = new URL(
    "/storage/v1/object/public/knowledge-visuals/" + path,
    base,
  );
  const mirror = qiniuEnabled() ? await qiniu("GET", path).catch(() => null) : null;
  if (mirror && !mirror.ok) await mirror.body?.cancel();
  if (!mirror?.ok && path.endsWith(".q.webp"))
    return new Response(null, { status: mirror?.status === 404 ? 404 : 502 });
  const upstream = mirror?.ok ? mirror : await fetch(url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  });
  const type = upstream.headers.get("content-type")?.split(";")[0];
  if (!upstream.ok || !type || !/^image\/(png|webp|jpeg)$/i.test(type)) {
    await upstream.body?.cancel();
    return new Response(null, {
      status: upstream.status === 404 || upstream.status === 400 ? 404 : 502,
    });
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400",
      "Vercel-CDN-Cache-Control": "public, s-maxage=604800",
    },
  });
}
