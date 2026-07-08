import { notFound } from "next/navigation";
import Link from "next/link";

import { Card } from "@/components/ui/card";
import { ErrorCard } from "@/components/dashboard/error-card";
import { EmptyState } from "@/components/dashboard/empty-state";
import { requireSession } from "@/lib/auth-guards";
import { conversationThread } from "@/lib/dashboard-queries";

/**
 * Conversation detail (`/dashboard/conversations/[id]`) — Phase 9 T9.6.
 *
 * Renders a chat-style thread with role-aligned bubbles (user left,
 * assistant right, system/tool distinct), per-message token counts,
 * and inline tool-call expansions. Server component (zero JS) for
 * the chrome; tool-call JSON is rendered as a fenced <pre> so the
 * operator can inspect without expansion interactions.
 */
export default async function ConversationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSession();
  const { id } = await params;

  let conv: Awaited<ReturnType<typeof conversationThread>> | null = null;
  let loadError: string | null = null;
  try {
    conv = await conversationThread(id);
  } catch (err) {
    loadError =
      err instanceof Error ? err.message : "Failed to load conversation.";
  }
  if (loadError) {
    return (
      <ErrorCard
        title="Unable to load this conversation"
        message={loadError}
        retryHref="/dashboard/conversations"
      />
    );
  }
  if (!conv) {
    notFound();
  }

  const messages = conv.messages ?? [];

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs uppercase tracking-wide text-slate-500">
          Conversation
        </p>
        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {conv.client?.name ?? "Unknown client"}
          </h1>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold uppercase tracking-wide text-slate-600">
              {conv.channel}
            </span>
            <span
              className={`inline-flex rounded px-2 py-0.5 font-medium ${
                conv.status === "closed"
                  ? "bg-slate-100 text-slate-600"
                  : conv.status === "waiting"
                    ? "bg-amber-50 text-amber-700"
                    : "bg-emerald-50 text-emerald-700"
              }`}
            >
              {conv.status}
            </span>
            <span>{messages.length} messages</span>
          </div>
        </div>
        <p className="mt-1 flex items-center gap-2 text-sm text-slate-500">
          {conv.client ? (
            <Link
              href={`/dashboard/clients/${conv.client.id}`}
              className="text-slate-700 underline-offset-2 hover:underline"
            >
              See client →
            </Link>
          ) : null}
          <span aria-hidden="true">·</span>
          <span>
            {conv.messageCount} total · first{" "}
            {conv.firstMessageAt
              ? new Date(conv.firstMessageAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })
              : "—"}
            {conv.lastMessageAt ? (
              <>
                {" "}
                · last{" "}
                {new Date(conv.lastMessageAt).toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </>
            ) : null}
          </span>
        </p>
      </header>

      {messages.length === 0 ? (
        <EmptyState
          icon="💭"
          title="No messages logged"
          description="Webhooks from `/api/webhooks/hermes` will populate this thread once traffic arrives."
        />
      ) : (
        <Card className="overflow-hidden">
          <ol role="list" className="divide-y divide-slate-200">
            {messages.map((m) => (
              <li key={m.id} className="px-5 py-4">
                <MessageBubble message={m} />
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}

type ThreadMessage = {
  id: string;
  externalId: string | null;
  role: string;
  content: string;
  toolCalls: unknown;
  tokensIn: number | null;
  tokensOut: number | null;
  createdAt: Date;
};

function MessageBubble({ message: m }: { message: ThreadMessage }) {
  const tokens =
    m.tokensIn != null || m.tokensOut != null
      ? `${m.tokensIn ?? 0}→${m.tokensOut ?? 0}`
      : null;

  if (m.role === "system") {
    return (
      <div className="flex justify-center">
        <div className="max-w-2xl rounded-md border border-slate-200 bg-slate-50 px-4 py-2 text-center text-xs text-slate-500 italic">
          {m.content}
        </div>
      </div>
    );
  }

  if (m.role === "tool") {
    return (
      <div className="flex justify-start">
        <div className="max-w-2xl rounded-md border border-amber-200 bg-amber-50 px-4 py-3 font-mono text-xs text-amber-900">
          <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
            <span>tool output</span>
            <span>
              {new Date(m.createdAt).toLocaleString("en-US", {
                hour: "numeric",
                minute: "2-digit",
              })}
            </span>
          </div>
          <pre className="whitespace-pre-wrap">{m.content}</pre>
          {renderToolCalls(m.toolCalls)}
        </div>
      </div>
    );
  }

  const isUser = m.role === "user";
  return (
    <div className={isUser ? "flex justify-start" : "flex justify-end"}>
      <div
        className={`max-w-2xl rounded-md px-4 py-3 text-sm ${
          isUser
            ? "bg-slate-100 text-slate-900"
            : "bg-slate-900 text-slate-50"
        }`}
      >
        <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide">
          <span className={isUser ? "text-slate-500" : "text-slate-300"}>
            {m.role}
          </span>
          <span className={isUser ? "text-slate-400" : "text-slate-400"}>
            {new Date(m.createdAt).toLocaleString("en-US", {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
            {tokens ? (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono normal-case">{tokens} tok</span>
              </>
            ) : null}
          </span>
        </div>
        <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
        {renderToolCalls(m.toolCalls)}
      </div>
    </div>
  );
}

function renderToolCalls(toolCalls: unknown) {
  if (!toolCalls) return null;
  if (Array.isArray(toolCalls) && toolCalls.length === 0) return null;
  return (
    <pre className="mt-2 max-h-40 overflow-auto rounded bg-slate-50/80 px-2 py-1 font-mono text-[10px] text-slate-700">
      {JSON.stringify(toolCalls, null, 2)}
    </pre>
  );
}
