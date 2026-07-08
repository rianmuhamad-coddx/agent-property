import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import type {
  ListWebhookEventsQuery,
  PruneOptions,
} from "@/lib/validation/webhook-events";

// =============================================================
// Phase 14 — Webhook event data layer.
//
// Two read/write surfaces:
//   1. `listWebhookEvents(query)` — paginated, filtered read for
//      GET /api/webhooks/events (admin only) and the dashboard
//      "Recent webhook events" widget. The projection NEVER
//      includes `payload` (raw webhook body) — operators inspect
//      payloads via a future GET /api/webhooks/events/[id].
//   2. `pruneOldWebhookEvents({ retentionDays, batchSize })` —
//      retention sweep. Deletes rows where `received_at < NOW() -
//      INTERVAL '${retentionDays} days'`, batched via `LIMIT` so a
//      large backlog doesn't lock the table. Loops until the batch
//      is empty. Returns `RetentionSweepResult` with the total
//      deleted count + per-batch breakdown.
//
// Both use the `prisma` singleton; the Prisma client handles
// connection pooling internally.
// =============================================================

/** Lean projection — never includes `payload`. */
const LIST_SELECT = {
  id: true,
  clientId: true,
  instanceId: true,
  eventType: true,
  signatureValid: true,
  processed: true,
  attempts: true,
  nextRetryAt: true,
  errorCode: true,
  receivedAt: true,
  createdAt: true,
} as const;

export type WebhookEventListRow = {
  id: string;
  clientId: string;
  instanceId: string | null;
  eventType: string;
  signatureValid: boolean | null;
  processed: boolean;
  attempts: number;
  nextRetryAt: Date | null;
  errorCode: string | null;
  receivedAt: Date;
  createdAt: Date;
};

export type ListWebhookEventsResult = {
  rows: WebhookEventListRow[];
  pagination: {
    limit: number;
    offset: number;
    hasMore: boolean;
  };
};

export async function listWebhookEvents(
  query: ListWebhookEventsQuery,
): Promise<ListWebhookEventsResult> {
  const limit = query.limit ?? 50;
  const offset = query.offset ?? 0;
  const where: Prisma.WebhookEventWhereInput = {
    ...(query.clientId ? { clientId: query.clientId } : {}),
    ...(query.eventType ? { eventType: query.eventType } : {}),
    ...(query.processed !== undefined ? { processed: query.processed } : {}),
    ...(query.errorCode ? { errorCode: query.errorCode } : {}),
    ...(query.from || query.to
      ? {
          receivedAt: {
            ...(query.from ? { gte: new Date(query.from) } : {}),
            ...(query.to ? { lte: new Date(query.to) } : {}),
          },
        }
      : {}),
  };

  // limit+1 / hasMore trick (AGENTS.md rule #27).
  const rawRows = await prisma.webhookEvent.findMany({
    where,
    orderBy: { receivedAt: "desc" },
    take: limit + 1,
    skip: offset,
    select: LIST_SELECT,
  });
  const hasMore = rawRows.length > limit;
  const rows = hasMore ? rawRows.slice(0, limit) : rawRows;

  return {
    rows,
    pagination: { limit, offset, hasMore },
  };
}

// =============================================================
// Retention sweep.
//
// DELETE FROM webhook_events WHERE received_at < NOW() - INTERVAL
// '${retentionDays} days' LIMIT ${batchSize} — the LIMIT keeps each
// pass small enough to not lock the table for long on a large
// backlog. We loop until a batch comes back empty (i.e. all
// expired rows are gone).
//
// Postgres MVCC note: each pass is a separate transaction; a row
// that's deleted by another concurrent sweep won't be visible to
// the next pass's WHERE clause. Two concurrent sweeps will
// effectively share the work (no double-deletion) thanks to row
// locks. A single sweep is preferred for predictability — operators
// should run only ONE scheduler entry for this.
// =============================================================

export type RetentionSweepResult = {
  retentionDays: number;
  totalDeleted: number;
  batches: number;
  durationMs: number;
  ranAt: string;
};

export async function pruneOldWebhookEvents(
  opts: PruneOptions,
): Promise<RetentionSweepResult> {
  const start = Date.now();
  const retentionDays = opts.retentionDays;
  const batchSize = opts.batchSize;
  const cutoff = new Date(
    Date.now() - retentionDays * 24 * 60 * 60 * 1000,
  );

  let totalDeleted = 0;
  let batches = 0;
  // Cap iterations at 10_000 to prevent an infinite loop on a
  // pathological clock skew. 10_000 batches × 1000 rows = 10M
  // rows deleted per call — far more than the project will ever
  // have.
  const MAX_ITERATIONS = 10_000;

  while (batches < MAX_ITERATIONS) {
    // Postgres does NOT support `DELETE ... LIMIT` in a portable
    // way. The standard portable pattern is `DELETE ... WHERE id
    // IN (SELECT id ... LIMIT N)`. The subquery uses the
    // `idx_webhooks_received` index for the ORDER BY.
    const result = await prisma.$executeRaw(Prisma.sql`
      DELETE FROM webhook_events
      WHERE id IN (
        SELECT id FROM webhook_events
        WHERE received_at < ${cutoff}::timestamptz
        ORDER BY received_at ASC
        LIMIT ${batchSize}
      )
    `);
    batches += 1;
    // `prisma.$executeRaw` returns the number of rows affected.
    // Cast to Number — Postgres returns a bigint in some drivers.
    const deletedThisBatch = Number(result);
    totalDeleted += deletedThisBatch;
    if (deletedThisBatch < batchSize) break;
  }

  return {
    retentionDays,
    totalDeleted,
    batches,
    durationMs: Date.now() - start,
    ranAt: new Date().toISOString(),
  };
}
