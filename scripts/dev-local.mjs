import { execSync, spawn } from "node:child_process";
import { parseEnv } from "node:util";

// Use the running CLI project. Never write local credentials to .env.local.
const local = parseEnv(execSync("supabase status -o env", { encoding: "utf8" }));
if (local.API_URL !== "http://127.0.0.1:54321" ||
    !local.PUBLISHABLE_KEY?.startsWith("sb_publishable_") ||
    !local.SECRET_KEY?.startsWith("sb_secret_") ||
    new URL(local.DB_URL).host !== "127.0.0.1:54322") {
  throw new Error("未找到当前项目的本地 Supabase，请检查 Docker 和 supabase status。");
}

const dev = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1"], {
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: local.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY: local.SECRET_KEY,
    DATABASE_URL: local.DB_URL,
    // Local edits must never delete or replace live Qiniu images.
    QINIU_ACCESS_KEY: "",
    QINIU_SECRET_KEY: "",
    QINIU_BUCKET: "",
    QINIU_DOMAIN: "",
  },
});
dev.on("exit", code => { process.exitCode = code ?? 1; });
