import { cn } from "@/lib/utils";

// =============================================================
// HermesInstanceStatus → colored badge (Phase 9 + T10.7 dark variants).
// =============================================================

const STATUS_STYLES: Record<
  string,
  { dot: string; bg: string; text: string; label: string }
> = {
  running: {
    dot: "bg-emerald-500",
    bg: "bg-emerald-50 dark:bg-emerald-950/60",
    text: "text-emerald-700 dark:text-emerald-300",
    label: "Running",
  },
  provisioning: {
    dot: "bg-indigo-500",
    bg: "bg-indigo-50 dark:bg-indigo-950/60",
    text: "text-indigo-700 dark:text-indigo-300",
    label: "Provisioning",
  },
  stopped: {
    dot: "bg-slate-400",
    bg: "bg-slate-100 dark:bg-slate-800",
    text: "text-slate-700 dark:text-slate-300",
    label: "Stopped",
  },
  error: {
    dot: "bg-rose-500",
    bg: "bg-rose-50 dark:bg-rose-950/60",
    text: "text-rose-700 dark:text-rose-300",
    label: "Error",
  },
  destroyed: {
    dot: "bg-slate-300",
    bg: "bg-slate-100 dark:bg-slate-800",
    text: "text-slate-500 dark:text-slate-400",
    label: "Destroyed",
  },
};

export type InstanceStatusBadgeProps = {
  status: string;
  size?: "sm" | "md";
  className?: string;
};

export function InstanceStatusBadge({
  status,
  size = "sm",
  className,
}: InstanceStatusBadgeProps) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.stopped;
  return (
    <span
      role="status"
      aria-label={`Instance status: ${style.label}`}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full font-medium",
        style.bg,
        style.text,
        size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-sm",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("h-1.5 w-1.5 rounded-full", style.dot)}
      />
      {style.label}
    </span>
  );
}
