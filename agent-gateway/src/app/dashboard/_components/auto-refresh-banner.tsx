"use client";

import { AutoRefresh } from "@/components/dashboard/auto-refresh";
import { useEffect, useState } from "react";
import { toast } from "sonner";

// =============================================================
// Container-status polling — Phase 10 T10.6.
//
// Layout: pulsing green dot + "Auto-refresh · refreshed Ns ago"
// label + invisible `<AutoRefresh>` sentinel that calls
// `router.refresh()` every 10 s. When a status transition fires
// the diff comparator, we surface a Sonner `toast.warning` so
// the operator is alerted without watching the page.
//
// Render notes:
//   - `setSecondsAgo(0)` and the 1 s tick both run inside
//     `useEffect`; that is intentional (deferred reset so the
//     SSR'd label is replaced only after hydration completes).
//     The `react-hooks/set-state-in-effect` rule is suppressed
//     inline for those two lines.
//   - Snapshot type matches `AutoRefresh.current` shape;
//     reference equality is fine because the page is a server
//     component that snapshots fresh data on every render.
// =============================================================

export type AutoRefreshSnapshot = {
  statuses: Array<{ id: string; status: string; updatedAt: string }>;
};

export type AutoRefreshBannerProps = {
  current: AutoRefreshSnapshot;
  /** Polling cadence in ms. Default 10_000 (10 s per TASKS T10.6). */
  intervalMs?: number;
};

const TOASTED_STATUSES = new Set([
  "running",
  "provisioning",
  "stopped",
  "error",
]);

export function AutoRefreshBanner({
  current,
  intervalMs = 10_000,
}: AutoRefreshBannerProps) {
  const [secondsAgo, setSecondsAgo] = useState(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSecondsAgo(0);
    const tick = window.setInterval(
      () => setSecondsAgo((n) => n + 1),
      1000,
    );
    const reset = window.setInterval(
      () => setSecondsAgo(0),
      intervalMs,
    );
    return () => {
      window.clearInterval(tick);
      window.clearInterval(reset);
    };
  }, [intervalMs]);

  return (
    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
      <span
        aria-hidden="true"
        className="relative flex h-2 w-2"
        title="Auto-refreshing every 10 seconds"
      >
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/60" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
      </span>
      <span>Auto-refresh · refreshed {secondsAgo}s ago</span>
      <AutoRefresh
        current={current}
        intervalMs={intervalMs}
        diff={(prev, next) => detectStatusChanges(prev, next)}
        onAfterRefresh={(changes) => {
          for (const c of changes) {
            const fromStr = String(c.from ?? "unknown");
            const toStr = String(c.to ?? "unknown");
            // Only toast on transitions that touch terminal or
            // operator-relevant states (running, provisioning,
            // stopped, error). Skips transient heartbeats.
            if (
              TOASTED_STATUSES.has(fromStr) ||
              TOASTED_STATUSES.has(toStr)
            ) {
              toast.warning(
                `Instance ${c.key.slice(0, 8)}: ${fromStr} → ${toStr}`,
              );
            }
          }
        }}
      />
    </div>
  );
}

function detectStatusChanges(
  prev: AutoRefreshSnapshot,
  next: AutoRefreshSnapshot,
): Array<{ key: string; from: unknown; to: unknown }> {
  const prevBy = new Map(prev.statuses.map((s) => [s.id, s.status]));
  const changes: Array<{ key: string; from: unknown; to: unknown }> = [];
  for (const nextRow of next.statuses) {
    const prevStatus = prevBy.get(nextRow.id);
    if (prevStatus !== undefined && prevStatus !== nextRow.status) {
      changes.push({
        key: nextRow.id,
        from: prevStatus,
        to: nextRow.status,
      });
    }
  }
  return changes;
}
