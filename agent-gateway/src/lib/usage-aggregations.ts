import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

// =============================================================
// Phase 13 — per-model cost / token aggregation.
//
// `usage_logs.modelBreakdown` is a JSONB column populated by
// `logUsage` on every chat-completion request. Each row carries
// one (client, day) and the JSON maps model-name → { requests,
// tokensIn, tokensOut, totalTokens }.
//
// This module reads the column across rows in a date range and
// sums per model. The output is the source of truth for the
// "Per-model cost" dashboard widget.
//
// Cardinality bound: the model name on each row comes from
// `args.model` in `logUsage`. Hermes currently emits a small
// allowlist of model names (gpt-4o, gpt-4o-mini, hermes-3, etc.).
// If a row carries an unknown model, it's kept verbatim — but the
// dashboard query below takes a `topN` cap so a misconfigured
// container can't blow up the widget.
// =============================================================

export type ModelUsageRow = {
  model: string;
  requests: number;
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
};

export type ModelUsageSummary = {
  models: ModelUsageRow[];
  totals: {
    requests: number;
    tokensIn: number;
    tokensOut: number;
    totalTokens: number;
  };
  rangeDays: number;
};

/**
 * Aggregate per-model usage over the last `rangeDays` days (default 30).
 *
 * Implementation: read the lean projection of every row in the range,
 * then sum `modelBreakdown` in JS. The row count is bounded by
 * `clients × days` (max ~10K rows for the 30-day window at the
 * current scale) and the JSON column is small per row, so the
 * aggregation runs in well under 100 ms. If the table grows
 * 100×+, move the sum into a SQL `jsonb_each_text` aggregate.
 */
export async function getPerModelCostSummary(
  opts: { rangeDays?: number; topN?: number } = {},
): Promise<ModelUsageSummary> {
  const rangeDays = Math.min(Math.max(opts.rangeDays ?? 30, 1), 365);
  const topN = Math.min(Math.max(opts.topN ?? 5, 1), 50);
  const from = new Date();
  from.setUTCDate(from.getUTCDate() - rangeDays);
  from.setUTCHours(0, 0, 0, 0);

  const rows = await prisma.usageLog.findMany({
    where: { date: { gte: from } },
    select: { modelBreakdown: true, totalTokens: true, requestCount: true },
  });

  const perModel = new Map<
    string,
    { requests: number; tokensIn: number; tokensOut: number; totalTokens: number }
  >();

  let totalRequests = 0;
  let totalIn = 0;
  let totalOut = 0;
  let totalAll = 0;

  for (const row of rows) {
    // BigInt-safe conversion. `totalTokens` and `requestCount` are
    // BigInt per the schema; we cast to Number for the dashboard.
    totalRequests += Number(row.requestCount);
    totalAll += Number(row.totalTokens);

    const breakdown = (row.modelBreakdown ?? {}) as Record<
      string,
      { requests?: number; tokensIn?: number; tokensOut?: number; totalTokens?: number }
    >;
    for (const [model, entry] of Object.entries(breakdown)) {
      if (!entry) continue;
      const acc = perModel.get(model) ?? {
        requests: 0,
        tokensIn: 0,
        tokensOut: 0,
        totalTokens: 0,
      };
      acc.requests += Number(entry.requests ?? 0);
      acc.tokensIn += Number(entry.tokensIn ?? 0);
      acc.tokensOut += Number(entry.tokensOut ?? 0);
      acc.totalTokens += Number(entry.totalTokens ?? 0);
      perModel.set(model, acc);
    }
  }

  // For the "tokensIn/tokensOut" totals on the parent row, we
  // additionally sum from the model breakdown so the per-model and
  // all-model totals reconcile. (The parent row's `tokensIn` /
  // `tokensOut` columns are an alternative source; we use the sum
  // of the breakdown here for consistency.)
  for (const acc of perModel.values()) {
    totalIn += acc.tokensIn;
    totalOut += acc.tokensOut;
  }

  const models = [...perModel.entries()]
    .map(([model, v]) => ({ model, ...v }))
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, topN);

  return {
    models,
    totals: {
      requests: totalRequests,
      tokensIn: totalIn,
      tokensOut: totalOut,
      totalTokens: totalAll,
    },
    rangeDays,
  };
}

/**
 * Cheap daily breakdown for a single model, used by the per-model
 * detail drawer. Returns an array of (date, totalTokens) pairs in
 * ascending date order. Empty array if the model is unknown.
 */
export async function getModelDailyUsage(
  model: string,
  opts: { rangeDays?: number } = {},
): Promise<Array<{ date: string; totalTokens: number; requests: number }>> {
  const rangeDays = Math.min(Math.max(opts.rangeDays ?? 30, 1), 365);
  const from = new Date();
  from.setUTCDate(from.getUTCDate() - rangeDays);
  from.setUTCHours(0, 0, 0, 0);

  // The modelBreakdown column is JSONB; we can extract per-row with
  // `->model->>'totalTokens'`. The query returns one row per
  // (client, day) so we sum across clients in the date range.
  const rows = (await prisma.$queryRaw(
    Prisma.sql`
      SELECT
        date::text AS "date",
        SUM(
          COALESCE(
            (model_breakdown->${model}->>'totalTokens')::int,
            0
          )
        )::int AS "totalTokens",
        SUM(
          COALESCE(
            (model_breakdown->${model}->>'requests')::int,
            0
          )
        )::int AS "requests"
      FROM usage_logs
      WHERE date >= ${from}::date
        AND model_breakdown ? ${model}
      GROUP BY date
      ORDER BY date ASC
    `,
  )) as Array<{ date: string; totalTokens: number; requests: number }>;

  return rows;
}
