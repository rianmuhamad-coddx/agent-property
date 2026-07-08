import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import type { ModelCostSummaryForDashboard } from "@/lib/dashboard-queries";

// =============================================================
// Phase 13 — Per-model cost card.
//
// Surfaces the top-N models (default 5) by total tokens for the
// last 30 days. Reads from `usage_logs.model_breakdown` (JSONB
// populated by `logUsage` on every chat-completion request).
//
// The "share" column is a tiny horizontal bar showing the model's
// share of total tokens. Color is muted (slate) so the bar doesn't
// dominate the card; the operator reads the numbers.
//
// Self-contained server component. Refreshes on the page's
// 10-second AutoRefreshBanner poll.
// =============================================================

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString("en-US");
}

function formatPercent(n: number): string {
  if (n <= 0) return "0%";
  if (n >= 0.1) return `${(n * 100).toFixed(0)}%`;
  return `${(n * 100).toFixed(1)}%`;
}

export function PerModelCostCard({
  summary,
  topN = 5,
}: {
  summary: ModelCostSummaryForDashboard;
  topN?: number;
}) {
  const models = summary.models.slice(0, topN);
  const total = summary.totals.totalTokens;
  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Per-model usage
        </CardTitle>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          last {summary.rangeDays} days · top {topN}
        </span>
      </CardHeader>
      <CardContent>
        {models.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No usage recorded yet. Per-model breakdown populates as
            chat-completion requests flow through the gateway.
          </p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 dark:text-slate-400">
                <th className="pb-1.5 font-medium">Model</th>
                <th className="pb-1.5 text-right font-medium">Requests</th>
                <th className="pb-1.5 text-right font-medium">In</th>
                <th className="pb-1.5 text-right font-medium">Out</th>
                <th className="pb-1.5 text-right font-medium">Total</th>
                <th className="pb-1.5 pl-3 font-medium">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {models.map((m) => {
                const share = total > 0 ? m.totalTokens / total : 0;
                return (
                  <tr
                    key={m.model}
                    className="text-slate-700 dark:text-slate-200"
                  >
                    <td className="py-1.5 font-mono text-[11px]">
                      {m.model}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">
                      {m.requests.toLocaleString("en-US")}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">
                      {formatTokens(m.tokensIn)}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">
                      {formatTokens(m.tokensOut)}
                    </td>
                    <td className="py-1.5 text-right tabular-nums font-medium">
                      {formatTokens(m.totalTokens)}
                    </td>
                    <td className="py-1.5 pl-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full bg-slate-500 dark:bg-slate-400"
                            style={{
                              width: `${Math.min(100, share * 100).toFixed(1)}%`,
                            }}
                          />
                        </div>
                        <span className="w-10 text-right tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                          {formatPercent(share)}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
