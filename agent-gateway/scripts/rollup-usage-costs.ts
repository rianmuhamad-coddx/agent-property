#!/usr/bin/env tsx
// =============================================================
// Phase 15 — CLI cron entry for the per-model cost rollup.
//
// Equivalent to running the rollup inline:
//   - reads `usage_logs.modelBreakdown` JSONB for each row in a
//     date range
//   - expands into per-(client, model, date) tuples
//   - upserts into `usage_costs` with the cost computed from
//     `MODEL_COSTS` (immutable billing baseline)
//
// Invoked by an external scheduler (systemd timer / kubectl
// CronJob / Vercel Cron). Examples:
//
//   # Hourly — overlapping window to catch in-flight "today" rows:
//   0 * * * * cd /srv/agent-gateway && npm run rollup:usage-costs
//
//   # One-off backfill:
//   npm run rollup:usage-costs -- --from=2026-06-01 --to=2026-07-01
//
//   # Default (no flags): yesterday + today overlap, idempotent
//   # upsert handles the in-flight "today" bucket.
//   npm run rollup:usage-costs
//
// Exit codes:
//   0 — completed (source rows read, even if zero).
//   1 — fatal error (DB unreachable, invalid args, etc).
// =============================================================

import { rollupUsageCosts } from "../src/lib/usage-cost-rollup";

interface CliArgs {
  fromDate?: Date;
  toDate?: Date;
  period: "daily" | "monthly";
}

function parseIsoDate(s: string, label: string): Date {
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`--${label} is not a valid date: ${s}`);
  }
  return d;
}

function parseArgs(argv: string[]): CliArgs {
  const out: CliArgs = { period: "daily" };
  for (const raw of argv) {
    if (!raw.startsWith("--")) continue;
    const [key, value] = raw.slice(2).split("=");
    if (key === "from" && value) {
      out.fromDate = parseIsoDate(value, "from");
    } else if (key === "to" && value) {
      out.toDate = parseIsoDate(value, "to");
    } else if (key === "period" && (value === "daily" || value === "monthly")) {
      out.period = value;
    }
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const summary = await rollupUsageCosts({
    ...(args.fromDate ? { fromDate: args.fromDate } : {}),
    ...(args.toDate ? { toDate: args.toDate } : {}),
    period: args.period,
  });
  // JSON on stdout so the scheduler's logs are grep-able and
  // machine-parseable for alerting (e.g. >N rows updated).
  process.stdout.write(JSON.stringify(summary) + "\n");
}

main().catch((err: unknown) => {
  console.error("[rollup-usage-costs] fatal:", err);
  process.exit(1);
});
