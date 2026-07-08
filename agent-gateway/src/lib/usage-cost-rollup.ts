import { computeCostCents } from "@/lib/model-costs";
import { prisma } from "@/lib/db";

// =============================================================
// Phase 15 — Per-model cost rollup.
//
// Reads `usage_logs.modelBreakdown` JSONB for each row in a
// date range, expands it into per-(clientId, model, date) tuples,
// and upserts them into `usage_costs`. The cost is computed at
// ROLLUP TIME using `MODEL_COSTS` and stored in
// `usage_costs.estimatedCostCents` (immutable billing baseline).
//
// Idempotency:
//   - Unique key `(clientId, model, date, period)` on `usage_costs`
//   - Upsert: re-running over the same window with the same
//     source data is a no-op (writes the same values).
//   - For the in-flight "today" bucket, the upsert overwrites with
//     the latest totals — safe because the source is `usage_logs`,
//     which is the canonical aggregator (Phase 13 jsonb_set).
//
// Concurrency: two concurrent rollups MAY both read the same
// `usage_logs` snapshot. The first to upsert wins; the second's
// upsert is a no-op (same data). No data loss, no double-count.
// Schedule only ONE rollup cron entry per environment to avoid
// noisy logs.
// =============================================================

export type RollupSummary = {
  sourceRowsRead: number;
  /**
   * Number of (client, model, date) tuples written to
   * `usage_costs`. Equal to `acc.size` after the upsert loop —
   * we don't split created vs. updated (see rollupUsageCosts
   * for the reasoning).
   */
  costRowsWritten: number;
  /** Date range processed. */
  from: string;
  to: string;
  ranAt: string;
};

export type RollupOptions = {
  /** Inclusive start. Defaults to 1 day before toDate (i.e. just `toDate`). */
  fromDate?: Date;
  /** Inclusive end. Defaults to today UTC. */
  toDate?: Date;
  /** Usage period to rollup. Defaults to "daily". */
  period?: "daily" | "monthly";
};

function dayOnly(d: Date): Date {
  // Strip time-of-day to midnight UTC. Matches `usage_logs.date`
  // which is `@db.Date` (no time component).
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

function dayBefore(d: Date): Date {
  const out = new Date(d);
  out.setUTCDate(out.getUTCDate() - 1);
  return out;
}

export async function rollupUsageCosts(
  opts: RollupOptions = {},
): Promise<RollupSummary> {
  const period = opts.period ?? "daily";
  const toDate = dayOnly(opts.toDate ?? new Date());
  const fromDate = dayOnly(opts.fromDate ?? dayBefore(toDate));
  if (fromDate > toDate) {
    throw new Error(
      `rollupUsageCosts: fromDate (${fromDate.toISOString()}) is after toDate (${toDate.toISOString()})`,
    );
  }

  // Phase 13 already populated `modelBreakdown` on every
  // `usage_logs` row via atomic `jsonb_set`. We read the JSONB
  // shape and expand it into per-(clientId, model, date) tuples.
  const sourceRows = await prisma.usageLog.findMany({
    where: {
      date: { gte: fromDate, lte: toDate },
      period,
    },
    select: {
      clientId: true,
      date: true,
      period: true,
      modelBreakdown: true,
    },
  });

  // Aggregate in JS: { `${clientId}|${model}|${isoDate}` → counts }.
  type AccKey = string;
  type AccVal = {
    clientId: string;
    model: string;
    period: "daily" | "monthly";
    date: Date;
    requestCount: number;
    tokensIn: bigint;
    tokensOut: bigint;
    totalTokens: bigint;
  };
  const acc = new Map<AccKey, AccVal>();

  for (const row of sourceRows) {
    const breakdown = (row.modelBreakdown ?? {}) as Record<
      string,
      { requests?: number; tokensIn?: number; tokensOut?: number; totalTokens?: number }
    >;
    for (const [model, entry] of Object.entries(breakdown)) {
      if (!entry) continue;
      // Use the modelBreakdown row's date — for daily, that's the
      // exact date. For monthly, the caller would pre-aggregate
      // the date (we don't do monthly rollups in Phase 15).
      const key: AccKey = `${row.clientId}|${model}|${row.date.toISOString()}|${row.period}`;
      const existing = acc.get(key);
      const reqs = Number(entry.requests ?? 0);
      const tin = BigInt(entry.tokensIn ?? 0);
      const tout = BigInt(entry.tokensOut ?? 0);
      const ttot = BigInt(entry.totalTokens ?? 0);
      if (existing) {
        existing.requestCount += reqs;
        existing.tokensIn += tin;
        existing.tokensOut += tout;
        existing.totalTokens += ttot;
      } else {
        acc.set(key, {
          clientId: row.clientId,
          model,
          // The outer where-clause filters on `period: "daily" | "monthly"`,
          // so `row.period` is guaranteed to be one of those values even
          // though its DB type is the full `UsagePeriod` enum (which also
          // includes "hourly"). Cast for the accumulator.
          period: row.period as "daily" | "monthly",
          date: row.date,
          requestCount: reqs,
          tokensIn: tin,
          tokensOut: tout,
          totalTokens: ttot,
        });
      }
    }
  }

  // Upsert each accumulated tuple. Idempotency is enforced at the
  // DB level: `usage_costs` has a unique key on
  // (clientId, model, date, period) and `upsert` is a no-op when
  // the values match. We deliberately do NOT short-circuit when
  // the source data matches a previous run — the cost is
  // recomputed at rollup time using the CURRENT `MODEL_COSTS`
  // rate, so when a provider drops a model's price tomorrow, the
  // next rollup overwrites the row with the cheaper cost.
  //
  // We don't try to split "created" vs "updated" counts because
  // there's no reliable signal from the upsert return: a freshly
  // inserted row has `createdAt === updatedAt` (same `now()`
  // instant), and a row that's re-upserted within the same
  // millisecond would also have matching timestamps. Operators
  // care about coverage ("did the sweep cover the window?") not
  // the create/update split, so we just report
  // `costRowsWritten = acc.size`.
  for (const tuple of acc.values()) {
    const costCents = computeCostCents(
      tuple.model,
      Number(tuple.tokensIn),
      Number(tuple.tokensOut),
    );
    // Postgres BigInt arithmetic: convert totals to Number for
    // the cost math (Number is safe to ~9e15 tokens/30d per the
    // Phase 9 conversion comment).
    await prisma.usageCost.upsert({
      where: {
        // Prisma 7 uses the camelCase concatenation of the unique field
        // names as the TypeScript where-key for composite uniques
        // (NOT the SQL index `map` name). The actual SQL constraint
        // is `idx_usage_costs_unique` per the schema.
        clientId_model_date_period: {
          clientId: tuple.clientId,
          model: tuple.model,
          date: tuple.date,
          period: tuple.period,
        },
      },
      create: {
        clientId: tuple.clientId,
        model: tuple.model,
        period: tuple.period,
        date: tuple.date,
        requestCount: tuple.requestCount,
        tokensIn: tuple.tokensIn,
        tokensOut: tuple.tokensOut,
        totalTokens: tuple.totalTokens,
        estimatedCostCents: costCents,
      },
      update: {
        requestCount: tuple.requestCount,
        tokensIn: tuple.tokensIn,
        tokensOut: tuple.tokensOut,
        totalTokens: tuple.totalTokens,
        estimatedCostCents: costCents,
      },
    });
  }

  return {
    sourceRowsRead: sourceRows.length,
    costRowsWritten: acc.size,
    from: fromDate.toISOString().slice(0, 10),
    to: toDate.toISOString().slice(0, 10),
    ranAt: new Date().toISOString(),
  };
}
