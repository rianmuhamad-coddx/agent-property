import { prisma } from "@/lib/db";
import type { ClientCostsQuery } from "@/lib/validation/costs";

// =============================================================
// Phase 15 — Read-side cost aggregations.
//
// All read functions below read STORED `estimatedCostCents` from
// `usage_costs` (populated by the rollup cron). Do NOT recompute
// on read — historical rows must reflect the rate at the time of
// the rollup, not the current rate.
// =============================================================

/** Lean projection — never includes unrelated fields. */
const LIST_SELECT = {
  id: true,
  model: true,
  requestCount: true,
  tokensIn: true,
  tokensOut: true,
  totalTokens: true,
  estimatedCostCents: true,
  date: true,
} as const;

export type ClientCostRow = {
  id: string;
  model: string;
  requestCount: number;
  tokensIn: bigint;
  tokensOut: bigint;
  totalTokens: bigint;
  estimatedCostCents: number;
  date: Date;
};

export type ListClientCostsResult = {
  rows: ClientCostRow[];
  pagination: {
    limit: number;
    offset: number;
    hasMore: boolean;
  };
};

/**
 * Paginated per-model cost breakdown for a single client. The
 * caller can filter by `from`/`to`/`model` via the query schema.
 * Returns metadata-only rows from `usage_costs`; the cost is the
 * STORED baseline from the rollup (immutable billing).
 */
export async function listClientCosts(
  clientId: string,
  query: ClientCostsQuery,
): Promise<ListClientCostsResult> {
  const limit = query.limit ?? 50;
  const offset = query.offset ?? 0;
  const raw = await prisma.usageCost.findMany({
    where: {
      clientId,
      ...(query.model ? { model: query.model } : {}),
      ...(query.from || query.to
        ? {
            date: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ date: "desc" }, { model: "asc" }],
    take: limit + 1,
    skip: offset,
    select: LIST_SELECT,
  });
  const hasMore = raw.length > limit;
  const rows = hasMore ? raw.slice(0, limit) : raw;
  return {
    rows,
    pagination: { limit, offset, hasMore },
  };
}

// =============================================================
// Per-client cost summary for the client detail page widget.
// Aggregates by model across the last 30 days. Reads STORED
// `estimatedCostCents` (sum) — no on-read recompute.
// =============================================================

export type ClientCostSummary = {
  models: Array<{
    model: string;
    requestCount: number;
    tokensIn: number;
    tokensOut: number;
    totalTokens: number;
    estimatedCostCents: number;
  }>;
  totals: {
    requestCount: number;
    tokensIn: number;
    tokensOut: number;
    totalTokens: number;
    estimatedCostCents: number;
  };
  rangeDays: number;
};

export type ClientCostSummaryOptions = {
  rangeDays?: number;
  topN?: number;
};

export async function getClientCostSummary(
  clientId: string,
  opts: ClientCostSummaryOptions = {},
): Promise<ClientCostSummary> {
  const rangeDays = Math.min(Math.max(opts.rangeDays ?? 30, 1), 365);
  const topN = Math.min(Math.max(opts.topN ?? 5, 1), 50);
  const from = new Date();
  from.setUTCDate(from.getUTCDate() - rangeDays);
  from.setUTCHours(0, 0, 0, 0);

  const rows = await prisma.usageCost.findMany({
    where: { clientId, date: { gte: from } },
    select: {
      model: true,
      requestCount: true,
      tokensIn: true,
      tokensOut: true,
      totalTokens: true,
      estimatedCostCents: true,
    },
  });

  const perModel = new Map<
    string,
    {
      requestCount: number;
      tokensIn: number;
      tokensOut: number;
      totalTokens: number;
      estimatedCostCents: number;
    }
  >();

  let totalRequestCount = 0;
  let totalIn = 0;
  let totalOut = 0;
  let totalAll = 0;
  let totalCostCents = 0;

  for (const r of rows) {
    totalRequestCount += r.requestCount;
    totalIn += Number(r.tokensIn);
    totalOut += Number(r.tokensOut);
    totalAll += Number(r.totalTokens);
    totalCostCents += r.estimatedCostCents;

    const acc = perModel.get(r.model) ?? {
      requestCount: 0,
      tokensIn: 0,
      tokensOut: 0,
      totalTokens: 0,
      estimatedCostCents: 0,
    };
    acc.requestCount += r.requestCount;
    acc.tokensIn += Number(r.tokensIn);
    acc.tokensOut += Number(r.tokensOut);
    acc.totalTokens += Number(r.totalTokens);
    acc.estimatedCostCents += r.estimatedCostCents;
    perModel.set(r.model, acc);
  }

  const models = [...perModel.entries()]
    .map(([model, v]) => ({ model, ...v }))
    .sort((a, b) => b.estimatedCostCents - a.estimatedCostCents)
    .slice(0, topN);

  return {
    models,
    totals: {
      requestCount: totalRequestCount,
      tokensIn: totalIn,
      tokensOut: totalOut,
      totalTokens: totalAll,
      estimatedCostCents: totalCostCents,
    },
    rangeDays,
  };
}

/**
 * System-wide cost summary (all clients summed). Used by the
 * Overview's "Usage cost" card.
 */
export async function getSystemCostSummary(
  opts: { rangeDays?: number; topN?: number } = {},
): Promise<ClientCostSummary> {
  const rangeDays = Math.min(Math.max(opts.rangeDays ?? 30, 1), 365);
  const topN = Math.min(Math.max(opts.topN ?? 5, 1), 50);
  const from = new Date();
  from.setUTCDate(from.getUTCDate() - rangeDays);
  from.setUTCHours(0, 0, 0, 0);

  const rows = await prisma.usageCost.findMany({
    where: { date: { gte: from } },
    select: {
      model: true,
      requestCount: true,
      tokensIn: true,
      tokensOut: true,
      totalTokens: true,
      estimatedCostCents: true,
    },
  });

  const perModel = new Map<
    string,
    {
      requestCount: number;
      tokensIn: number;
      tokensOut: number;
      totalTokens: number;
      estimatedCostCents: number;
    }
  >();
  let totalRequestCount = 0;
  let totalIn = 0;
  let totalOut = 0;
  let totalAll = 0;
  let totalCostCents = 0;

  for (const r of rows) {
    totalRequestCount += r.requestCount;
    totalIn += Number(r.tokensIn);
    totalOut += Number(r.tokensOut);
    totalAll += Number(r.totalTokens);
    totalCostCents += r.estimatedCostCents;
    const acc = perModel.get(r.model) ?? {
      requestCount: 0,
      tokensIn: 0,
      tokensOut: 0,
      totalTokens: 0,
      estimatedCostCents: 0,
    };
    acc.requestCount += r.requestCount;
    acc.tokensIn += Number(r.tokensIn);
    acc.tokensOut += Number(r.tokensOut);
    acc.totalTokens += Number(r.totalTokens);
    acc.estimatedCostCents += r.estimatedCostCents;
    perModel.set(r.model, acc);
  }

  const models = [...perModel.entries()]
    .map(([model, v]) => ({ model, ...v }))
    .sort((a, b) => b.estimatedCostCents - a.estimatedCostCents)
    .slice(0, topN);

  return {
    models,
    totals: {
      requestCount: totalRequestCount,
      tokensIn: totalIn,
      tokensOut: totalOut,
      totalTokens: totalAll,
      estimatedCostCents: totalCostCents,
    },
    rangeDays,
  };
}
