import assert from "node:assert/strict";
import { test } from "node:test";
import { readLibraryPreferences, saveLibraryPreferences } from "../lib/library-topics.ts";

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
}

test("library filters and sort survive remounts without leaking between users", () => {
  const storage = new MemoryStorage();
  const selected = { categoryFilter: "category-1", readingFilter: "started", sort: "least_read", layout: "grid" };
  saveLibraryPreferences("user-1", selected, storage);

  assert.deepEqual(readLibraryPreferences("user-1", storage), selected);
  assert.deepEqual(readLibraryPreferences("user-2", storage), { categoryFilter: "all", readingFilter: "all", sort: "created", layout: "list" });

  for (const sort of ["least_read", "stale", "random", "created", "oldest", "recent", "title"]) {
    saveLibraryPreferences("user-1", { ...selected, sort }, storage);
    assert.equal(readLibraryPreferences("user-1", storage).sort, sort);
  }
});

test("invalid saved library selections fall back to defaults", () => {
  const storage = new MemoryStorage();
  storage.setItem("im:library-preferences:v1:user-1", JSON.stringify({ categoryFilter: 4, readingFilter: "bad", sort: "bad", layout: "bad" }));
  assert.deepEqual(readLibraryPreferences("user-1", storage), { categoryFilter: "all", readingFilter: "all", sort: "created", layout: "list" });
  storage.setItem("im:library-preferences:v1:user-1", "{broken");
  assert.equal(readLibraryPreferences("user-1", storage).sort, "created");
});
