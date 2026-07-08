import Link from "next/link";

import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/dashboard/empty-state";
import { ConversationFilters } from "@/app/dashboard/conversations/_components/conversation-filters";
import { requireSession } from "@/lib/auth-guards";
import {
  conversationsList,
  searchConversations,
} from "@/lib/dashboard-queries";

/**
 * Conversations list (`/dashboard/conversations`) — Phase 9 T9.6.
 *
 * Two read paths:
 *   1. If `?q=` is set → Postgres FTS via `to_tsvector`/`plainto_tsquery`,
 *      rendered as a snippet list with the matched message + thread
 *      summary. Each click-through opens the matching conversation.
 *   2. Otherwise → standard paginated conversations list (Phase 7
 *      contract) with client/channel/status/date filters.
 */
export default async function ConversationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const clientId =
    typeof params.clientId === "string" ? params.clientId : undefined;
  const channel =
    typeof params.channel === "string" ? params.channel : undefined;
  const statusParam =
    typeof params.status === "string" ? params.status : undefined;
  const status =
    statusParam === "active" ||
    statusParam === "waiting" ||
    statusParam === "closed"
      ? statusParam
      : undefined;

  if (q.length > 0) {
    return (
      <SearchView
        q={q}
        clientId={clientId}
      />
    );
  }

  const rows = await conversationsList({
    clientId,
    channel,
    status,
  });
  const visible = rows.slice(0, 50);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Conversations
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Search messages via full-text, or browse recent threads by client,
            channel, status.
          </p>
        </div>
      </header>
      <Card className="overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50/60 px-5 py-3">
          <ConversationFilters
            mode="list"
            initialQuery=""
            initialClientId={clientId ?? ""}
            initialChannel={channel ?? ""}
            initialStatus={status ?? ""}
          />
        </div>
        {visible.length === 0 ? (
          <EmptyState
            icon="💬"
            title="No conversations match the current filters"
            description="Adjust filters above, or run a full-text search across message contents."
          />
        ) : (
          <ul role="list" className="divide-y divide-slate-200">
            {visible.map((conv) => (
              <li key={conv.id}>
                <Link
                  href={`/dashboard/conversations/${conv.id}`}
                  className="flex items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {conv.client?.name ?? "Unknown client"}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      <span className="font-mono text-[11px]">
                        {conv.externalId ?? conv.id}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                      {conv.channel}
                    </span>
                    <span
                      className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium ${conv.status === "closed" ? "bg-slate-100 text-slate-600" : conv.status === "waiting" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}
                    >
                      {conv.status}
                    </span>
                    <span className="text-slate-500">{conv.messageCount} msg</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

async function SearchView({
  q,
  clientId,
}: {
  q: string;
  clientId: string | undefined;
}) {
  let results: Awaited<ReturnType<typeof searchConversations>> = [];
  let searchError: string | null = null;
  try {
    results = await searchConversations({ q, clientId, limit: 50 });
  } catch (err) {
    searchError =
      err instanceof Error ? err.message : "Full-text search failed.";
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs uppercase tracking-wide text-slate-500">
          Search results
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Conversations matching{" "}
          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-base text-slate-700">
            {q}
          </span>
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {results.length} match{results.length === 1 ? "" : "es"} found
          via Postgres <code className="font-mono text-[11px]">to_tsvector</code>/
          <code className="font-mono text-[11px]">plainto_tsquery</code>.
        </p>
      </header>
      <Card className="overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50/60 px-5 py-3">
          <ConversationFilters
            mode="search"
            initialQuery={q}
            initialClientId={clientId ?? ""}
            initialChannel=""
            initialStatus=""
          />
        </div>
        {searchError ? (
          <div className="border-b border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-700">
            {searchError}
          </div>
        ) : null}
        {results.length === 0 ? (
          <EmptyState
            icon="🔍"
            title="No matches in message contents"
            description="Try a more specific search term or clear filters."
          />
        ) : (
          <ul role="list" className="divide-y divide-slate-200">
            {results.map((r) => (
              <li key={`${r.messageId}-${r.createdAt.toString()}`}>
                <Link
                  href={`/dashboard/conversations/${r.conversationId}`}
                  className="block px-5 py-4 transition-colors hover:bg-slate-50"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">
                      {r.clientName}
                      <span aria-hidden="true"> · </span>
                      <span className="text-[10px] uppercase tracking-wide">
                        {r.role}
                      </span>
                    </span>
                    <span>
                      {new Date(r.createdAt).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700">
                    {r.snippet}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
