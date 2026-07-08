import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { formatUsd } from "@/lib/model-costs";
import type { ClientCostSummaryForDashboard } from "@/lib/dashboard-queries";

// =============================================================
// Phase 15 — Per-client cost card.
//
// Shows the top-N models for a single client over the last N
// days. Reads STORED `estimatedCostCents` from `usage_costs`
// (immutable billing baseline). Do NOT recompute on read.
// =============================================================

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString("en-US");
}

export function ClientCostCard({
  clientName,
  summary,
  topN = 5,
}: {
  clientName: string;
  summary: ClientCostSummaryForDashboard;
  topN?: number;
}) {
  const models = summary.models.slice(0, topN);
  const { totals } = summary;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Cost breakdown — {clientName}
        </CardTitle>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          last {summary.rangeDays} days
        </span>
      </CardHeader>
      <CardContent>
        <div className="mb-3 flex items-baseline justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Total estimated
          </span>
          <span className="text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatUsd(totals.estimatedCostCents)}
          </span>
        </div>
        {models.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No cost data recorded for this client. The rollup cron
            populates this after the first call lands.
          </p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 dark:text-slate-400">
                <th className="pb-1.5 font-medium">Model</th>
                <th className="pb-1.5 text-right font-medium">Requests</th>
                <th className="pb-1.5 text-right font-medium">Tokens</th>
                <th className="pb-1.5 text-right font-medium">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {models.map((m) => (
                <tr
                  key={m.model}
                  className="text-slate-700 dark:text-slate-200"
                >
                  <td className="py-1.5 font-mono text-[11px]">{m.model}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {m.requestCount.toLocaleString("en-US")}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">
                    {formatTokens(m.totalTokens)}
                  </td>
                  <td className="py-1.5 text-right tabular-nums font-medium">
                    {formatUsd(m.estimatedCostCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
