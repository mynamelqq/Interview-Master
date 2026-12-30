import { createHash, createHmac } from "node:crypto";
import { diagramPath } from "./diagram-path.ts";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function removeDiagram(db: SupabaseClient, path: string) {
  if (qiniuEnabled() && diagramPath(path)) await qiniu("DELETE", path);
  if (path.endsWith(".q.webp")) {
    if (!qiniuEnabled()) throw new Error("未配置七牛存储");
    return;
  }
  const { error } = await db.storage.from("knowledge-visuals").remove([path]);
  if (error) throw error;
}

const region = "cn-east-1";
export function qiniuEnabled() {
  return Boolean(process.env.QINIU_BUCKET || process.env.QINIU_ACCESS_KEY);
}

export function objectKey(path: string) {
  if (!diagramPath(path)) throw new Error("无效的图片路径");
  return "knowledge-visuals/" + path + (path.endsWith(".q.webp") ? "" : ".webp");
}

const sign = (key: string | Buffer, value: string) => createHmac("sha256", key).update(value).digest();
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

// Kodo S3 over HTTPS. Only immutable diagram keys, no query parameters.
export async function qiniu(method: "GET" | "HEAD" | "PUT" | "DELETE", path: string, data?: Buffer) {
  const { QINIU_ACCESS_KEY: ak, QINIU_SECRET_KEY: sk, QINIU_BUCKET: bucket, QINIU_REGION } = process.env;
  if (!ak || !sk || !bucket || !/^[a-z0-9-]+$/.test(bucket) || QINIU_REGION !== "z0")
    throw new Error("请检查七牛华东 z0 配置");
  const host = "s3.cn-east-1.qiniucs.com";
  const uri = "/" + bucket + "/" + objectKey(path);
  const time = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = time.slice(0, 8);
  const scope = day + "/" + region + "/s3/aws4_request";
  const digest = hash(data ?? "");
  const names = "host;x-amz-content-sha256;x-amz-date";
  const headers = "host:" + host + "\nx-amz-content-sha256:" + digest + "\nx-amz-date:" + time + "\n";
  const canonical = [method, uri, "", headers, names, digest].join("\n");
  const key = sign(sign(sign(sign("AWS4" + sk, day), region), "s3"), "aws4_request");
  const signature = sign(key, ["AWS4-HMAC-SHA256", time, scope, hash(canonical)].join("\n")).toString("hex");
  const response = await fetch("https://" + host + uri, {
    method, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30000),
    headers: {
      "x-amz-content-sha256": digest, "x-amz-date": time,
      Authorization: "AWS4-HMAC-SHA256 Credential=" + ak + "/" + scope + ", SignedHeaders=" + names + ", Signature=" + signature,
      ...(data ? { "Content-Type": "image/webp" } : {}),
    },
    body: data ? new Uint8Array(data) : undefined,
  });
  if (!response.ok && !(response.status === 404 && method !== "PUT")) {
    await response.body?.cancel();
    throw new Error("七牛 " + method + " 失败 (" + response.status + ")");
  }
  return response;
}
