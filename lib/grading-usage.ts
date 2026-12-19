export function gradingUsage(model: string, usage?: { prompt_tokens?: number; completion_tokens?: number }) {
  const tokens = (n?: number) => (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null);
  const input_tokens = tokens(usage?.prompt_tokens),
    output_tokens = tokens(usage?.completion_tokens);
  const price = (s?: string) =>
    s?.trim() && Number.isFinite(Number(s)) && Number(s) >= 0 ? Number(s) : null;
  const i = price(process.env.GRADING_INPUT_PRICE),
    o = price(process.env.GRADING_OUTPUT_PRICE);
  const cost_cny =
    i === null || o === null || input_tokens === null || output_tokens === null
      ? null
      : (i * input_tokens + o * output_tokens) / 1e6;
  return { model, input_tokens, output_tokens, cost_cny };
}
