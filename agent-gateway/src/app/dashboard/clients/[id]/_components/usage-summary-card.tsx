import { Card } from "@/components/ui/card";

// =============================================================
// 30-day rolling usage card for the Client detail sidebar
// (Phase 9 T9.4). Server component — renders the token total
// and request count from `usageLast30`. BigInt was already
// converted to Number at the dashboard-queries boundary.
// =============================================================

export type UsageSummaryCardProps = {
  usage: {
    totalTokens: number;
    requestCount: number;
  };
};

export function UsageSummaryCard({ usage }: UsageSummaryCardProps) {
  return (
    <Card>
      <div className="border-b border-slate-200 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-700">
          30-day usage
        </h2>
        <p className="text-xs text-slate-500">
          Aggregated from{" "}
          <code className="font-mono text-[11px] text-slate-600">
            usage_logs
          </code>
          .
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-4 px-5 py-4">
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Total tokens
          </dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">
            {formatLargeNumber(usage.totalTokens)}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Requests
          </dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">
            {usage.requestCount.toLocaleString("en-US")}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

function formatLargeNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString("en-US");
}
