export const EFFECTIVE_READING_SECONDS = 30;

// A visit is not evidence of learning; retain brief visits in the learning pool.
export function hasEffectiveReading(activity?: { reading_seconds?: number } | null): boolean {
  return Number.isFinite(activity?.reading_seconds) && (activity?.reading_seconds || 0) >= EFFECTIVE_READING_SECONDS;
}
