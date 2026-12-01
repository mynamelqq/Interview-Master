import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

function worker(fetchImpl) {
  const listeners = new Map();
  const cache = { match: async () => new Response("offline shell"), put: async () => {} };
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    self: { location: { origin: "https://im.example" }, addEventListener: (type, callback) => listeners.set(type, callback) },
    caches: { open: async () => cache },
    fetch: fetchImpl,
    URL,
  });
  return listeners;
}

test("service worker leaves authentication and API responses outside its caches", () => {
  const listeners = worker(async () => new Response("network"));
  for (const url of ["https://im.example/api/topics/generate", "https://project.supabase.co/auth/v1/user"]) {
    let intercepted = false;
    listeners.get("fetch")({ request: { method: "GET", url, mode: "cors" }, respondWith: () => { intercepted = true; } });
    assert.equal(intercepted, false);
  }
});

test("offline navigation falls back to the cached app shell", async () => {
  const listeners = worker(async () => { throw new Error("offline"); });
  let result;
  listeners.get("fetch")({ request: { method: "GET", url: "https://im.example/knowledge/topic-id", mode: "navigate" }, respondWith: response => { result = response; } });
  assert.equal(await (await result).text(), "offline shell");
});

test("static assets use the latest network response and retain an offline fallback", async () => {
  const url = "https://im.example/_next/static/chunks/app.js";
  const request = { method: "GET", url, mode: "cors" };
  const online = worker(async () => new Response("latest script"));
  let onlineResult;
  online.get("fetch")({ request, respondWith: response => { onlineResult = response; } });
  assert.equal(await (await onlineResult).text(), "latest script");

  const offline = worker(async () => { throw new Error("offline"); });
  let offlineResult;
  offline.get("fetch")({ request, respondWith: response => { offlineResult = response; } });
  assert.equal(await (await offlineResult).text(), "offline shell");
});
