import { cn } from "@/lib/utils";

// =============================================================
// Skeleton (Phase 10 T10.1). Pure presentational pulse div;
// rendered by loading.tsx files when the parent route segment
// is suspended. Combines Tailwind's animate-pulse with a soft
// grey base, dark-mode-aware.
// =============================================================

export type SkeletonProps = {
  className?: string;
};

export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-md bg-slate-200 dark:bg-slate-800",
        className,
      )}
    />
  );
}
