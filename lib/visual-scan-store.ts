type Result = { status: number; error: { message: string; code?: string } | null };

function transient(status: number) {
  return [0, 408, 429, 500, 502, 503, 504].includes(status);
}

// Only pass reads or idempotent writes. Supabase normally returns network
// failures as status 0, but a fetch implementation can also throw.
export async function retryScanStore<T extends Result>(
  request: () => PromiseLike<T>,
  wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await request();
      if (!result.error || !transient(result.status) || attempt >= 3) return result;
    } catch (error) {
      if (attempt >= 3 || !(error instanceof Error) || !/fetch failed|network error|timeout/i.test(error.message)) throw error;
    }
    await wait(600 * 2 ** attempt);
  }
}

export function saveScanRows<T, R extends Result>(rows: T[], write: (rows: (T & { id: string })[]) => PromiseLike<R>,
  wait?: (ms: number) => Promise<void>) {
  const batch = rows.map(row => ({ ...row, id: crypto.randomUUID() }));
  return retryScanStore(() => write(batch), wait);
}

export function scanStoreError(action: string, result: Result) {
  if (transient(result.status)) return new Error(`${action}失败，已重试 3 次仍无法确认 Supabase 请求结果，请检查网络并刷新后重试。`);
  return new Error(`${action}失败：${result.error?.message || result.status}`);
}
