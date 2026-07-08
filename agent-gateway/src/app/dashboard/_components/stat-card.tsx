import Link from "next/link";

import { cn } from "@/lib/utils";

// =============================================================
// Stat card for the Overview (Phase 9 T9.2). Server component.
// Concise number + helper + clickable deep-link to the relevant
// section. Color stays neutral to fit between 4 cards in a row.
// =============================================================

export type StatCardProps = {
  label: string;
  value: number;
  helper?: string;
  href?: string;
  icon?: string;
  className?: string;
};

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString("en-US");
}

export function StatCard({
  label,
  value,
  helper,
  href,
  icon,
  className,
}: StatCardProps) {
  const inner = (
    <div
      className={cn(
        "flex h-full flex-col gap-2 rounded-xl border border-slate-200 bg-white p-5 shadow-card transition-shadow",
        href && "hover:shadow-md",
        className,
      )}
    >
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span className="font-semibold uppercase tracking-wide">{label}</span>
        {icon ? (
          <span aria-hidden="true" className="text-base">
            {icon}
          </span>
        ) : null}
      </div>
      <p className="text-3xl font-semibold tracking-tight text-slate-900">
        {formatNumber(value)}
      </p>
      {helper ? <p className="text-xs text-slate-500">{helper}</p> : null}
    </div>
  );

  if (!href) return inner;
  return (
    <Link href={href} className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-50">
      {inner}
    </Link>
  );
}
