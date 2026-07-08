import Link from "next/link";

import { Card } from "@/components/ui/card";

// =============================================================
// Trailing-10 conversations card for the Client detail sidebar
// (Phase 9 T9.4). Server component — pulls the 10 most recent
// conversations (already earger-loaded by `clientDetail`) and
// renders a compact click-through to each chat viewer.
// =============================================================

type Conversation = {
  id: string;
  externalId: string | null;
  channel: string;
  status: string;
  lastMessageAt: Date | null;
  messageCount: number;
};

export type RecentConversationsPanelProps = {
  conversations: Conversation[];
};

export function RecentConversationsPanel({
  conversations,
}: RecentConversationsPanelProps) {
  return (
    <Card>
      <div className="border-b border-slate-200 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-700">
          Recent conversations
        </h2>
        <p className="text-xs text-slate-500">Most recent 10 by last message.</p>
      </div>
      {conversations.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-500">
          No conversations yet. New traffic arrives via{" "}
          <code className="font-mono text-[11px] text-slate-600">
            /api/webhooks/hermes
          </code>
          .
        </p>
      ) : (
        <ul role="list" className="divide-y divide-slate-200">
          {conversations.map((conv) => (
            <li key={conv.id}>
              <Link
                href={`/dashboard/conversations/${conv.id}`}
                className="block px-4 py-3 transition-colors hover:bg-slate-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-slate-900">
                    {conv.externalId ?? conv.id}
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
      )}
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
