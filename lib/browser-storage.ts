type StorageKind = "localStorage" | "sessionStorage";

// Accessing the property itself can throw, before any Storage method runs.
export function getBrowserStorage(kind: StorageKind = "localStorage"): Storage | null {
  try {
    return typeof window === "undefined" ? null : window[kind];
  } catch {
    return null;
  }
}

export function createSafeStorage(resolve: () => Storage | null): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  return {
    getItem(key) {
      try { return resolve()?.getItem(key) ?? null; } catch { return null; }
    },
    setItem(key, value) {
      try { resolve()?.setItem(key, value); } catch { /* Keep the current in-memory UI state. */ }
    },
    removeItem(key) {
      try { resolve()?.removeItem(key); } catch { /* Storage may be blocked. */ }
    },
  };
}

// Resolve on each operation: safe for SSR and changing browser permissions.
export const localStorageSafe = createSafeStorage(() => getBrowserStorage());
export const sessionStorageSafe = createSafeStorage(() => getBrowserStorage("sessionStorage"));
