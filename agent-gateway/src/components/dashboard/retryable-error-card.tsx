"use client";

import { useRouter } from "next/navigation";

import { ErrorCard } from "@/components/dashboard/error-card";

// =============================================================
// Phase 14 — RetryableErrorCard.
//
// A client component wrapper around `<ErrorCard>` that takes an
// `onRetry` callback (typically `() => router.refresh()`). The
// router refresh re-fetches the page's server-component data
// (Phase 9 + Phase 13 pattern) so the partial-degradation
// fallback (tryQuery) is re-evaluated with the latest data.
//
// Pair with `tryQueryWithRetry` from `src/lib/dashboard-queries.ts`
// — pages that need both partial fallback AND a retryable error
// card opt-in to the new helper for the FIRST query and keep
// using the existing `tryQuery` for the rest.
// =============================================================

export type RetryableErrorCardProps = {
  title: string;
  message: string;
  /** Optional additional classes for layout. */
  className?: string;
  /** Optional label for the retry button. Default: "Try again". */
  retryLabel?: string;
};

export function RetryableErrorCard({
  title,
  message,
  className,
  retryLabel = "Try again",
}: RetryableErrorCardProps) {
  const router = useRouter();
  return (
    <ErrorCard
      title={title}
      message={message}
      className={className}
      onRetry={() => router.refresh()}
      retryLabel={retryLabel}
    />
  );
}
