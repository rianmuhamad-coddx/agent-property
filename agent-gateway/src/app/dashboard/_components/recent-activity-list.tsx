import Link from "next/link";

import { Card } from "@/components/ui/card";

// =============================================================
// Recent activity list shown on the Overview (Phase 9 T9.2).
// Server component — renders the trailing conversations with
// click-throughs to the chat viewer. If empty, surfaces an empty
// state pointing to the skill/conversation routes.
// =============================================================

type ConversationRow = {
  id: string;
  externalId: string | null;
  channel: string;
  status: string;
  lastMessageAt: Date | null;
  messageCount: number;
  client: { id: string; slug: string; name: string } | null;
};

export type RecentActivityListProps = {
  conversations: ConversationRow[];
};

export function RecentActivityList({ conversations }: RecentActivityListProps) {
  if (conversations.length === 0) {
    return (
      <Card className="p-6 text-sm text-slate-500">
        No conversations logged yet. Webhooks from{" "}
        <code className="font-mono text-[11px] text-slate-600">
          /api/webhooks/hermes
        </code>{" "}
        will populate this list once Hermes starts receiving traffic.
      </Card>
    );
  }

  return (
    <Card>
      <ul role="list" className="divide-y divide-slate-200">
        {conversations.map((conv) => (
          <li key={conv.id}>
            <Link
              href={`/dashboard/conversations/${conv.id}`}
              className="block px-4 py-3 transition-colors hover:bg-slate-50"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-slate-900">
                  {conv.client?.name ?? "Unknown client"}
                </span>
                <span className="text-xs text-slate-500">
                  {conv.messageCount} msg
                </span>
              </div>
              <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                <ChannelBadge channel={conv.channel} />
                <StatusBadge status={conv.status} />
                <span className="ml-auto">
                  {conv.lastMessageAt
                    ? formatRelative(conv.lastMessageAt)
                    : "—"}
                </span>
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ChannelBadge({ channel }: { channel: string }) {
  return (
    <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
      {channel}
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === "closed"
      ? "bg-slate-100 text-slate-600"
      : status === "waiting"
        ? "bg-amber-50 text-amber-700"
        : "bg-emerald-50 text-emerald-700";
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${cls}`}
    >
      {status}
    </span>
  );
}

function formatRelative(d: Date): string {
  const ms = Date.now() - d.getTime();
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  return `${day}d`;
}
