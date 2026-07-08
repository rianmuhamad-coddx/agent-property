import { cn } from "@/lib/utils";

// =============================================================
// Error card (Phase 9 + T10.7 dark variants + Phase 14 onRetry).
// =============================================================

export type ErrorCardProps = {
  title: string;
  message: string;
  /**
   * Static retry link. If `onRetry` is also provided, `onRetry`
   * wins and the link is not rendered. Use `onRetry` for in-page
   * retry (calls `router.refresh()`); use `retryHref` when you
   * want to navigate to a different URL.
   */
  retryHref?: string;
  /**
   * In-page retry callback. Renders a button instead of a link.
   * The Phase 14 `RetryableErrorCard` client component uses this
   * to call `router.refresh()` from a dashboard page boundary.
   */
  onRetry?: () => void;
  /**
   * Label for the retry link/button. Default: "Try again".
   */
  retryLabel?: string;
  className?: string;
};

export function ErrorCard({
  title,
  message,
  retryHref,
  onRetry,
  retryLabel = "Try again",
  className,
}: ErrorCardProps) {
  return (
    <div
      role="alert"
      className={cn(
        "rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="text-xl leading-none">
          ⚠
        </span>
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-1 text-sm text-rose-700/90 dark:text-rose-300/90">
            {message}
          </p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex text-xs font-medium text-rose-700 underline-offset-2 hover:underline dark:text-rose-300"
            >
              {retryLabel} →
            </button>
          ) : retryHref ? (
            <a
              href={retryHref}
              className="mt-3 inline-flex text-xs font-medium text-rose-700 underline-offset-2 hover:underline dark:text-rose-300"
            >
              {retryLabel} →
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
