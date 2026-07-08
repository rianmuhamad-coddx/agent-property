import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// =============================================================
// Phase 14 — Recent webhook events table.
//
// Compact list of the most recent webhook events for the Overview
// page. Shows eventType, clientId (truncated), receivedAt (relative),
// processed status + errorCode. The full listing is at
// /api/webhooks/events (admin only) — this widget is the
// at-a-glance triage view.
// =============================================================

export type RecentWebhookEvent = {
  id: string;
  clientId: string;
  eventType: string;
  processed: boolean;
  errorCode: string | null;
  receivedAt: string;
};

const ERROR_BADGE: Record<string, string> = {
  INVALID_SIGNATURE: "bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
  INVALID_ENVELOPE: "bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
  MAX_RETRIES_EXCEEDED: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
};

function shortId(id: string): string {
  return id.slice(0, 8);
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  const now = Date.now();
  const diffSec = Math.max(0, Math.round((now - then) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay}d ago`;
}

export function RecentWebhookEventsTable({
  events,
}: {
  events: RecentWebhookEvent[];
}) {
  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Recent webhook events
        </CardTitle>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          last {events.length}
        </span>
      </CardHeader>
      <CardContent>
        {events.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No webhook events recorded yet.
          </p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 dark:text-slate-400">
                <th className="pb-1.5 font-medium">Type</th>
                <th className="pb-1.5 font-medium">Client</th>
                <th className="pb-1.5 font-medium">Status</th>
                <th className="pb-1.5 text-right font-medium">Received</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {events.map((e) => (
                <tr
                  key={e.id}
                  className="text-slate-700 dark:text-slate-200"
                >
                  <td className="py-1.5 font-mono text-[11px]">
                    {e.eventType}
                  </td>
                  <td className="py-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {shortId(e.clientId)}
                  </td>
                  <td className="py-1.5">
                    {e.processed ? (
                      e.errorCode ? (
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-medium ${ERROR_BADGE[e.errorCode] ?? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"}`}
                        >
                          {e.errorCode}
                        </span>
                      ) : (
                        <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                          processed
                        </span>
                      )
                    ) : (
                      <span className="inline-block rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
                        pending
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 text-right tabular-nums text-slate-500 dark:text-slate-400">
                    {relativeTime(e.receivedAt)}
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
