import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import type { WebhookRetryStatsForDashboard } from "@/lib/dashboard-queries";

// =============================================================
// Phase 13 — Webhook retry queue card.
//
// Surfaces the webhook reprocessor queue on the Overview page so
// the operator can see pending / retry-scheduled / max-retries
// terminal counts without running the CLI. Color coding:
//   - pending > 10  → red (immediate triage)
//   - maxRetries > 0 → amber (audit-only — events that gave up)
//   - retryScheduled > 0 → blue
//   - all zero      → green
//
// Self-contained server component. The whole Overview page is
// already wrapped in `<AutoRefreshBanner>` (10 s polling), so this
// card refreshes on the same schedule without needing its own
// sentinel.
// =============================================================

type ColorTone = "red" | "amber" | "blue" | "green" | "slate";

/**
 * Threshold for the "pending" stat to flip the card into the red
 * triage tone. Above 10 pending events the operator should look
 * at the reprocessor logs immediately. Below that, amber (max
 * retries) takes precedence because it's a hard-failure signal.
 */
const PENDING_ALERT_THRESHOLD = 10;

function toneFor(stats: WebhookRetryStatsForDashboard): ColorTone {
  if (stats.pending > PENDING_ALERT_THRESHOLD) return "red";
  if (stats.maxRetriesTerminal > 0) return "amber";
  if (stats.retryScheduled > 0) return "blue";
  if (stats.pending + stats.retryScheduled + stats.maxRetriesTerminal === 0)
    return "green";
  return "slate";
}

const TONE_CLASS: Record<ColorTone, string> = {
  red: "text-rose-700 dark:text-rose-300",
  amber: "text-amber-700 dark:text-amber-300",
  blue: "text-sky-700 dark:text-sky-300",
  green: "text-emerald-700 dark:text-emerald-300",
  slate: "text-slate-700 dark:text-slate-300",
};

const TONE_DOT: Record<ColorTone, string> = {
  red: "bg-rose-500",
  amber: "bg-amber-500",
  blue: "bg-sky-500",
  green: "bg-emerald-500",
  slate: "bg-slate-400",
};

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString("en-US");
}

export function WebhookRetryCard({
  stats,
}: {
  stats: WebhookRetryStatsForDashboard;
}) {
  const tone = toneFor(stats);
  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Webhook retry queue
        </CardTitle>
        <span
          aria-hidden="true"
          className={`inline-block h-2.5 w-2.5 rounded-full ${TONE_DOT[tone]}`}
          title={`status: ${tone}`}
        />
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-3 gap-3">
          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Pending
            </dt>
            <dd
              className={`text-2xl font-semibold tabular-nums ${TONE_CLASS[tone]}`}
            >
              {formatNumber(stats.pending)}
            </dd>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              due now
            </p>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Scheduled
            </dt>
            <dd
              className={`text-2xl font-semibold tabular-nums ${stats.retryScheduled > 0 ? "text-sky-700 dark:text-sky-300" : "text-slate-400 dark:text-slate-500"}`}
            >
              {formatNumber(stats.retryScheduled)}
            </dd>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              next_retry_at &gt; now
            </p>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Terminal
            </dt>
            <dd
              className={`text-2xl font-semibold tabular-nums ${stats.maxRetriesTerminal > 0 ? "text-amber-700 dark:text-amber-300" : "text-slate-400 dark:text-slate-500"}`}
            >
              {formatNumber(stats.maxRetriesTerminal)}
            </dd>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              max retries
            </p>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}
