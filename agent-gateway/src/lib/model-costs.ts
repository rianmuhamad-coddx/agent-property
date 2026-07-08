// =============================================================
// Phase 15 — Model cost rates.
//
// Hardcoded model → per-token rate map. The cost is computed from
// this map at ROLLUP TIME only (see `src/lib/usage-cost-rollup.ts`)
// and stored in `usage_costs.estimatedCostCents`. The API routes
// and dashboard widgets MUST read the stored baseline — NEVER
// recompute on the fly. This preserves immutable billing history:
// when OpenAI drops prices next year, the hardcoded map updates
// but historical rows keep the rate-at-the-time.
//
// Rates are per 1,000,000 tokens (USD). `inputPer1M` × tokensIn/1e6
// + `outputPer1M` × tokensOut/1e6 = total USD. Multiply by 100
// for cents.
//
// Unknown models fall back to the `unknown` bucket — `costCents`
// is 0, so a misconfigured model never inflates the bill.
// =============================================================

export type ModelRate = {
  /** Display name shown in dashboard widgets. */
  displayName: string;
  /** USD per 1M input (prompt) tokens. */
  inputPer1M: number;
  /** USD per 1M output (completion) tokens. */
  outputPer1M: number;
};

const FALLBACK_RATE: ModelRate = {
  displayName: "Unknown model",
  inputPer1M: 0,
  outputPer1M: 0,
};

/**
 * Model rate map. Add new models here when Hermes or the gateway
 * starts supporting them. The rollup picks the rate at the time
 * of the rollup — past rows keep the rate-at-the-time.
 */
export const MODEL_COSTS: Record<string, ModelRate> = {
  "gpt-4o": {
    displayName: "GPT-4o",
    inputPer1M: 5.0,
    outputPer1M: 15.0,
  },
  "gpt-4o-mini": {
    displayName: "GPT-4o mini",
    inputPer1M: 0.15,
    outputPer1M: 0.6,
  },
  "gpt-4-turbo": {
    displayName: "GPT-4 Turbo",
    inputPer1M: 10.0,
    outputPer1M: 30.0,
  },
  "gpt-3.5-turbo": {
    displayName: "GPT-3.5 Turbo",
    inputPer1M: 0.5,
    outputPer1M: 1.5,
  },
  // DeepSeek-V3 (alias `deepseek-chat` per DeepSeek's OpenAI-compatible
  // API). Cache-hit input rate is $0.014/1M (90% discount) but the
  // rollup can't distinguish cache hit vs miss from the upstream
  // response, so we use the cache-miss rate as the conservative
  // baseline. The gateway never calls DeepSeek directly — it
  // forwards to the per-client Hermes container, which is
  // configured to use DeepSeek. The `model` field in the Hermes
  // response is what lands in `usage_logs.modelBreakdown` and gets
  // looked up here.
  "deepseek-chat": {
    displayName: "DeepSeek-V3",
    inputPer1M: 0.14,
    outputPer1M: 0.28,
  },
  "hermes-3": {
    displayName: "Hermes 3 (self-hosted)",
    inputPer1M: 0,
    outputPer1M: 0,
  },
};

/**
 * Look up the rate for a model name. Returns the FALLBACK_RATE
 * (zero cost) for unknown models so a misconfigured model never
 * inflates the bill. Operators see a $0.00 line item which is
 * the right signal — a model without a rate is either self-hosted
 * or misconfigured.
 */
export function getModelRate(model: string): ModelRate {
  return MODEL_COSTS[model] ?? FALLBACK_RATE;
}

/**
 * Compute the cost in CENTS for a (model, tokensIn, tokensOut)
 * tuple. Round to the nearest cent. Returns 0 for unknown models.
 *
 * This function is called from `rollupUsageCosts` only. The
 * result is stored in `usage_costs.estimatedCostCents`. Do NOT
 * call this from API routes or dashboard widgets — read the
 * stored baseline instead.
 */
export function computeCostCents(
  model: string,
  tokensIn: number,
  tokensOut: number,
): number {
  const rate = getModelRate(model);
  if (rate.inputPer1M === 0 && rate.outputPer1M === 0) return 0;
  const dollars =
    (tokensIn / 1_000_000) * rate.inputPer1M +
    (tokensOut / 1_000_000) * rate.outputPer1M;
  return Math.round(dollars * 100);
}

/**
 * Format a cent amount as USD with 2-decimal precision. Used by
 * the dashboard widgets when reading the stored `estimatedCostCents`
 * from `usage_costs`.
 */
export function formatUsd(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  return `${sign}$${dollars.toLocaleString("en-US")}.${remainder.toString().padStart(2, "0")}`;
}
