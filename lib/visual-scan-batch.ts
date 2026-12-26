type Target = { id: string; previousScan: string | null };
type Failure = Target & { reason: string };

export type ScanBatch = {
  mode: "library" | "mermaid" | "structure";
  jobId: string;
  total: number;
  phase: "scan" | "retry";
  queue: Target[];
  failures: Failure[];
};

export function readBatch(raw: string | null, mode: ScanBatch["mode"]): ScanBatch | null {
  if (!raw) return null;
  try {
    const batch = JSON.parse(raw);
    if (batch.mode !== mode || typeof batch.jobId !== "string" || !batch.jobId ||
        !["scan", "retry"].includes(batch.phase) || !Number.isInteger(batch.total) || batch.total < 1 ||
        !Array.isArray(batch.queue) || !Array.isArray(batch.failures)) return null;
    const targets = [...batch.queue, ...batch.failures];
    if (targets.length > batch.total || targets.some(t => typeof t.id !== "string" ||
        !(t.previousScan === null || typeof t.previousScan === "string")) ||
        new Set(targets.map(t => t.id)).size !== targets.length) return null;
    return batch;
  } catch { return null; }
}

export function retryFailures(batch: ScanBatch): ScanBatch {
  if (batch.queue.length || !batch.failures.length) return batch;
  return { ...batch, phase: "retry", queue: batch.failures.map(({ id, previousScan }) => ({ id, previousScan })), failures: [] };
}

export function advanceBatch(batch: ScanBatch, reason?: string): ScanBatch {
  const [target, ...queue] = batch.queue;
  if (!target) return batch;
  const failures = reason === undefined ? batch.failures : [...batch.failures, { ...target, reason: reason.slice(0, 300) }];
  const next = { ...batch, queue, failures };
  return batch.phase === "scan" ? retryFailures(next) : next;
}

export function completedCount(batch: ScanBatch) {
  return batch.total - batch.queue.length - batch.failures.length;
}

export function scanHistoryMode(mode: ScanBatch["mode"] | "topic" | null | undefined) {
  return mode === "mermaid" || mode === "structure" ? mode : "general";
}

export function batchKey(user: string, mode: ScanBatch["mode"], jobId?: string) {
  const prefix = `im:visual-scan:v1:${user}:${mode}`;
  return jobId ? `${prefix}:${jobId}` : prefix;
}

export function savedBatches(storage: Storage | null, user: string, modes: readonly ScanBatch["mode"][]) {
  const batches = new Map<string, ScanBatch>();
  if (!storage) return [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key) continue;
      for (const mode of modes) {
        const legacy = batchKey(user, mode);
        if (key !== legacy && !key.startsWith(legacy + ":")) continue;
        const batch = readBatch(storage.getItem(key), mode);
        if (batch && (key === batchKey(user, mode, batch.jobId) || (key === legacy && !batches.has(batch.jobId)))) {
          batches.set(batch.jobId, batch);
        }
      }
    }
  } catch { /* Browser storage may be unavailable. */ }
  return [...batches.values()];
}
