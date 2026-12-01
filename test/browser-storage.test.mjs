import test from "node:test";
import assert from "node:assert/strict";
import { createSafeStorage, getBrowserStorage } from "../lib/browser-storage.ts";
import { saveLibraryScope, writeLibraryCache, readLibraryCacheSync, clearLibraryCache } from "../lib/library-cache.ts";

test("storage access is safe during SSR and when the property getter throws", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  try {
    delete globalThis.window;
    assert.equal(getBrowserStorage(), null);
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
      get localStorage() { throw new DOMException("blocked", "SecurityError"); },
      get sessionStorage() { throw new DOMException("blocked", "SecurityError"); },
    } });
    assert.equal(getBrowserStorage(), null);
    assert.equal(getBrowserStorage("sessionStorage"), null);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else delete globalThis.window;
  }
});

test("blocked reads, quota failures and removals never interrupt UI operations", () => {
  const storage = createSafeStorage(() => ({
    getItem() { throw new Error("blocked"); },
    setItem() { throw new DOMException("full", "QuotaExceededError"); },
    removeItem() { throw new Error("blocked"); },
  }));
  assert.equal(storage.getItem("position"), null);
  assert.doesNotThrow(() => storage.setItem("position", "point"));
  assert.doesNotThrow(() => storage.removeItem("position"));
  assert.doesNotThrow(() => saveLibraryScope("reader", ["topic"], {
    get length() { throw new Error("blocked"); },
    getItem() { throw new Error("blocked"); },
  }));
});

test("safe storage preserves values, account-specific keys and deletion", () => {
  const values = new Map();
  const storage = createSafeStorage(() => ({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }));
  storage.setItem("im:last-topic:alice", "topic-a");
  storage.setItem("im:last-topic:bob", "topic-b");
  assert.equal(storage.getItem("im:last-topic:alice"), "topic-a");
  storage.removeItem("im:last-topic:alice");
  assert.equal(storage.getItem("im:last-topic:alice"), null);
  assert.equal(storage.getItem("im:last-topic:bob"), "topic-b");
});

test("library cache retains its memory fallback when persistence fails without leaking across accounts", () => {
  const blocked = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("quota"); },
    removeItem() { throw new Error("blocked"); },
    get length() { throw new Error("blocked"); },
  };
  const userId = "storage-regression-reader";
  try {
    const entry = writeLibraryCache({
      userId, savedAt: Date.now(), topics: [], categories: [], insights: {},
      searchPoints: [], activity: {}, insightsReady: true,
    }, blocked);
    assert.equal(readLibraryCacheSync(userId, blocked), entry);
    assert.equal(readLibraryCacheSync("another-reader", blocked), null);
    clearLibraryCache(userId, blocked);
    assert.equal(readLibraryCacheSync(userId, blocked), null);
  } finally {
    clearLibraryCache(userId, null);
  }
});
