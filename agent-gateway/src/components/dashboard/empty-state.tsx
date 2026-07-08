import { cn } from "@/lib/utils";

// =============================================================
// Empty-state card (Phase 9 + T10.7 dark variants).
// =============================================================

export type EmptyStateProps = {
  title: string;
  description: string;
  icon?: string;
  actionHref?: string;
  actionLabel?: string;
  className?: string;
};

export function EmptyState({
  title,
  description,
  icon = "∅",
  actionHref,
  actionLabel,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-2xl text-slate-500 dark:bg-slate-800 dark:text-slate-400"
      >
        {icon}
      </div>
      <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-50">
        {title}
      </h3>
      <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
        {description}
      </p>
      {actionHref && actionLabel ? (
        <a
          href={actionHref}
          className="mt-5 inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
        >
          {actionLabel}
        </a>
      ) : null}
    </div>
  );
}
