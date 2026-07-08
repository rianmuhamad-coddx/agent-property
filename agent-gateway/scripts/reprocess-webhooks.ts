#!/usr/bin/env tsx
// =============================================================
// Phase 11 + Phase 14 — CLI cron entry for the webhook reprocessor.
//
// Equivalent to a single POST against /api/internal/webhooks/reprocess:
//   - picks up to BATCH rows whose `processed=false` and `next_retry_at`
//     has elapsed (or NULL).
//   - runs each through dispatchWebhookEvent (which itself writes
//     attempts / next_retry_at / errorCode as needed).
//
// Phase 14 --prune flag runs the retention sweep instead:
//   - DELETE FROM webhook_events WHERE received_at < NOW() - INTERVAL
//     '${retentionDays} days', batched via DELETE ... WHERE id IN
//     (SELECT id ... LIMIT N).
//
// Invoked by an external scheduler (systemd timer / kubectl CronJob
// / GitHub Actions schedule). Examples:
//
//   # Every minute — dispatcher:
//   * * * * * cd /srv/agent-gateway && npm run reprocess:webhooks
//
//   # Daily at 02:00 — retention sweep:
//   0 2 * * * cd /srv/agent-gateway && npm run reprocess:webhooks:prune
//
//   # One-off drain:
//   npm run reprocess:webhooks -- --batch=500 --no-stop
//
//   # One-off sweep with custom retention:
//   npm run reprocess:webhooks:prune -- --retention-days=30
//
// Exit codes:
//   0 — processed, queued, or no candidates (idempotent).
//   1 — fatal error before any work (DB unreachable, etc).
// =============================================================

import {
  processPendingWebhooks,
  pruneOldWebhookEvents,
  type ReprocessSummary,
} from "../src/lib/reprocess-webhooks";
import type { RetentionSweepResult } from "../src/lib/webhook-events";

interface CliArgs {
  mode: "dispatch" | "prune";
  batchSize: number;
  stopOnFirstNotDue: boolean;
  retentionDays: number;
}

function parseArgs(argv: string[]): CliArgs {
  const out: CliArgs = {
    mode: "dispatch",
    batchSize: 50,
    stopOnFirstNotDue: true,
    retentionDays: Number(process.env.WEBHOOK_EVENTS_RETENTION_DAYS ?? "90"),
  };
  for (const raw of argv) {
    if (!raw.startsWith("--")) continue;
    const [key, value] = raw.slice(2).split("=");
    if (key === "batch") {
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) out.batchSize = Math.min(n, 500);
    } else if (key === "no-stop") {
      out.stopOnFirstNotDue = false;
    } else if (key === "prune") {
      out.mode = "prune";
    } else if (key === "retention-days") {
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) out.retentionDays = Math.min(n, 3650);
    }
  }
  return out;
}

async function runDispatch(args: CliArgs): Promise<ReprocessSummary> {
  return processPendingWebhooks({
    batchSize: args.batchSize,
    stopOnFirstNotDue: args.stopOnFirstNotDue,
  });
}

async function runPrune(args: CliArgs): Promise<RetentionSweepResult> {
  return pruneOldWebhookEvents({
    retentionDays: args.retentionDays,
    batchSize: 1000,
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const result =
    args.mode === "prune"
      ? await runPrune(args)
      : await runDispatch(args);
  // Emit JSON on stdout so the scheduler's logs are grep-able and
  // machine-parseable for alerting thresholds (e.g. >100 stuck
  // rows, >0 rows pruned).
  process.stdout.write(JSON.stringify(result) + "\n");
}

main().catch((err: unknown) => {
  console.error("[reprocess-webhooks] fatal:", err);
  process.exit(1);
});
