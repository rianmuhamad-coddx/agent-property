"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

// =============================================================
// Phase 10 T10.6 — auto-refresh sentinel. Renders nothing visible;
// only flips `router.refresh()` on a `setInterval` so the parent
// server component re-runs and re-reads Prisma on the cadence
// chosen by the page.
//
// Two effects, deliberately:
//   1. Diff+onAfterRefresh — keyed on `[current, diff, onAfterRefresh]`
//      so a fresh `current` snapshot each refresh triggers the
//      diff callback without disturbing the polling timer.
//   2. Polling — keyed on `[intervalMs, router]` so the interval
//      is set up once on mount and survives snapshot churn. This
//      avoids wall-clock drift if the page re-renders mid-poll.
// =============================================================

export type AutoRefreshProps<T> = {
  /** Snapshot from the most recent server render. */
  current: T;
  /** Polling cadence in milliseconds. Default 10000 (10 s). */
  intervalMs?: number;
  /** Comparator returning the keys whose values changed. */
  diff?: (prev: T, next: T) => Array<{ key: string; from: unknown; to: unknown }>;
  /** Called after each refresh with the diff (empty array on no change). */
  onAfterRefresh?: (changes: Array<{ key: string; from: unknown; to: unknown }>) => void;
};

export function AutoRefresh<T>({
  current,
  intervalMs = 10_000,
  diff,
  onAfterRefresh,
}: AutoRefreshProps<T>) {
  const router = useRouter();
  const previous = useRef<T>(current);
  const firstRender = useRef(true);

  // Effect 1 — diff detection / toast surfacing.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      previous.current = current;
      return;
    }
    if (onAfterRefresh && diff) {
      const changes = diff(previous.current, current);
      if (changes.length > 0) {
        onAfterRefresh(changes);
      }
    }
    previous.current = current;
  }, [current, diff, onAfterRefresh]);

  // Effect 2 — polling timer. Independent of `current` so it does
  // NOT get torn down every refresh tick.
  useEffect(() => {
    const id = window.setInterval(() => {
      router.refresh();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, router]);

  return null;
}
