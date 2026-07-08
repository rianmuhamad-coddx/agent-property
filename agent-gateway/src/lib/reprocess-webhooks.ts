import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { MAX_WEBHOOK_ATTEMPTS, dispatchWebhookEvent } from "@/lib/webhook";

// =============================================================
// Phase 11 — webhook reprocessor.
//
// Polls `webhook_events` rows where:
//   - `processed = false`, AND
//   - (`next_retry_at IS NULL` OR `next_retry_at <= NOW()`)
//
// Calls `dispatchWebhookEvent(id)` on each (the dispatcher handles
// per-row attempts backoff / terminal errorCode). Stops at
// `batchSize` so a backlog doesn't monopolize a single tick.
//
// Trigger options:
//   - External scheduler hitting `POST /api/internal/webhooks/reprocess`
//     (Vercel Cron, kubectl CronJob, systemd timer, etc).
//   - CLI: `npm run reprocess:webhooks` (scripts/reprocess-webhooks.ts).
//
// Single-shot: this module does NOT install a setInterval. The
// project ships a separate admin route / CLI for callers — there is
// no in-process timer because Next.js 15 doesn't have a guaranteed
// long-lived process (Vercel serverless would never start it).
// =============================================================

export type ReprocessSummary = {
  pickedUp: number;
  processed: number;
  queuedForRetry: number;
  duplicates: number;
  terminalRejected: number;
  errors: Array<{ webhookEventId: string; reason: string }>;
  ranAt: string;
};

export type ReprocessOptions = {
  /** Max rows to pick up this tick. Defaults to 50. */
  batchSize?: number;
  /** Stop dispatching as soon as we see a row that is NOT due yet. Defaults to false (don't stop on first non-due — drain by attempt count). */
  stopOnFirstNotDue?: boolean;
};

export async function processPendingWebhooks(
  opts: ReprocessOptions = {},
): Promise<ReprocessSummary> {
  const batchSize = Math.min(Math.max(opts.batchSize ?? 50, 1), 500);
  const stopOnFirstNotDue = opts.stopOnFirstNotDue ?? true;

  const summary: ReprocessSummary = {
    pickedUp: 0,
    processed: 0,
    queuedForRetry: 0,
    duplicates: 0,
    terminalRejected: 0,
    errors: [],
    ranAt: new Date().toISOString(),
  };

  // Pick candidates ordered by oldest first so we drain the backlog
  // in arrival order. The partial index `idx_webhooks_retry_queue`
  // is created by `prisma/sql/retry-queue-index.sql` (Prisma can't
  // express `CONCURRENTLY` partials inline); the unfiltered
  // `idx_webhooks_processed` keeps the poll fast until an operator
  // runs the companion SQL.
  //
  // The `try`/`catch (P2009)` is defensive — Prisma 7 currently
  // accepts the OR-tree; the fallback is here for a future minor
  // release that narrows the predicate validator. The raw result is
  // typed with snake_case columns to match the SQL output, then
  // normalized to camelCase so the downstream loop has one shape.
  type RawRetryRow = { id: string; next_retry_at: Date | null };
  let rows: Array<{ id: string; nextRetryAt: Date | null }>;
  try {
    rows = await prisma.webhookEvent.findMany({
      where: {
        processed: false,
        // Cap at MAX_WEBHOOK_ATTEMPTS so attempts-over-cap rows that
        // somehow ended up processed=false (e.g. clock skew) don't
        // loop forever.
        attempts: { lt: MAX_WEBHOOK_ATTEMPTS },
        OR: [
          { nextRetryAt: null },
          { nextRetryAt: { lte: new Date() } },
        ],
      },
      orderBy: [{ nextRetryAt: "asc" }, { receivedAt: "asc" }],
      take: batchSize,
      select: { id: true, nextRetryAt: true },
    });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2009" // query validation error
    ) {
      console.error(
        "[reprocess-webhooks] Prisma query validation failed; falling back to raw",
        err.message,
      );
      const raw = await prisma.$queryRaw<RawRetryRow[]>(
        Prisma.sql`
          SELECT id, next_retry_at
          FROM webhook_events
          WHERE processed = false
            AND attempts < ${MAX_WEBHOOK_ATTEMPTS}
            AND (next_retry_at IS NULL OR next_retry_at <= NOW())
          ORDER BY next_retry_at ASC NULLS FIRST, received_at ASC
          LIMIT ${batchSize}
        `,
      );
      rows = raw.map((r) => ({ id: r.id, nextRetryAt: r.next_retry_at }));
    } else {
      throw err;
    }
  }

  summary.pickedUp = rows.length;
  for (const row of rows) {
    try {
      const outcome = await dispatchWebhookEvent(row.id);
      switch (outcome.status) {
        case "processed":
          summary.processed += 1;
          break;
        case "duplicate":
          summary.duplicates += 1;
          break;
        case "rejected":
          if (
            outcome.reason === "queued_for_retry" ||
            outcome.reason === "processor_failed"
          ) {
            summary.queuedForRetry += 1;
          } else {
            summary.terminalRejected += 1;
          }
          break;
      }
      if (stopOnFirstNotDue && row.nextRetryAt && row.nextRetryAt > new Date()) {
        break;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      summary.errors.push({ webhookEventId: row.id, reason: msg });
      console.error(
        `[reprocess-webhooks] unhandled error dispatching ${row.id}:`,
        msg,
      );
    }
  }

  return summary;
}

/**
 * Diagnostics helper: returns counts of pending / retry-queued /
 * max-retries terminal rows so the dashboard overview can surface
 * "X events stuck in retry" without enumerating the table.
 */
export async function webhookRetryStats(): Promise<{
  pending: number;
  retryScheduled: number;
  maxRetriesTerminal: number;
}> {
  const [pending, retryScheduled, maxRetriesTerminal] = await Promise.all([
    prisma.webhookEvent.count({
      where: {
        processed: false,
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: new Date() } }],
      },
    }),
    prisma.webhookEvent.count({
      where: { processed: false, nextRetryAt: { gt: new Date() } },
    }),
    prisma.webhookEvent.count({
      where: { processed: true, errorCode: "MAX_RETRIES_EXCEEDED" },
    }),
  ]);
  return { pending, retryScheduled, maxRetriesTerminal };
}

// =============================================================
// Phase 14 — Re-export the retention sweep helper so the
// /api/internal/webhooks/reprocess route can call it from this
// module without an extra import path. The implementation lives in
// `src/lib/webhook-events.ts` (single source of truth for the
// webhook_events table).
// =============================================================
export { pruneOldWebhookEvents } from "@/lib/webhook-events";
