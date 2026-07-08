"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

// =============================================================
// Filter form for `/dashboard/conversations` (Phase 9 T9.6).
// "search" mode shows a single full-text input. "list" mode
// shows the four standard filters; both share the clientId box
// so a search can be scoped per-tenant.
// =============================================================

export type ConversationFiltersProps = {
  mode: "list" | "search";
  initialQuery: string;
  initialClientId: string;
  initialChannel: string;
  initialStatus: string;
};

export function ConversationFilters({
  mode,
  initialQuery,
  initialClientId,
  initialChannel,
  initialStatus,
}: ConversationFiltersProps) {
  const router = useRouter();
  const [q, setQ] = useState(initialQuery);
  const [clientId, setClientId] = useState(initialClientId);
  const [channel, setChannel] = useState(initialChannel);
  const [status, setStatus] = useState(initialStatus);
  const [pending, startTransition] = useTransition();

  function buildHref(nextQ: string) {
    const params = new URLSearchParams();
    if (nextQ.trim()) params.set("q", nextQ.trim());
    if (clientId.trim()) params.set("clientId", clientId.trim());
    if (mode === "list") {
      if (channel.trim()) params.set("channel", channel.trim());
      if (status.trim()) params.set("status", status.trim());
    }
    return `/dashboard/conversations${params.toString() ? `?${params}` : ""}`;
  }

  function handleSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(() => router.push(buildHref(q)));
  }

  function handleList(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(() => router.push(buildHref("")));
  }

  return (
    <form
      onSubmit={mode === "search" ? handleSearch : handleList}
      className="flex flex-wrap items-end gap-3"
      aria-label="Filter conversations"
    >
      {mode === "search" ? (
        <div className="flex-1 min-w-[280px]">
          <label
            htmlFor="conv-q"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            Query
          </label>
          <input
            id="conv-q"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="search message contents…"
            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
          />
        </div>
      ) : null}
      <div className={mode === "search" ? "min-w-[220px]" : "flex-1 min-w-[220px]"}>
        <label
          htmlFor="conv-client"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Client ID
        </label>
        <input
          id="conv-client"
          type="text"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          placeholder="UUID (optional)"
          pattern="^[0-9a-f-]{36}$"
          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
        />
      </div>
      {mode === "list" ? (
        <>
          <div className="min-w-[160px]">
            <label
              htmlFor="conv-channel"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              Channel
            </label>
            <input
              id="conv-channel"
              type="text"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              placeholder="any"
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
            />
          </div>
          <div className="min-w-[140px]">
            <label
              htmlFor="conv-status"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
            >
              Status
            </label>
            <select
              id="conv-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
            >
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="waiting">Waiting</option>
              <option value="closed">Closed</option>
            </select>
          </div>
        </>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex items-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "Searching…" : mode === "search" ? "Search" : "Filter"}
      </button>
      {q || clientId || channel || status ? (
        <button
          type="button"
          onClick={() => startTransition(() => router.push("/dashboard/conversations"))}
          disabled={pending}
          className="inline-flex items-center rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Reset
        </button>
      ) : null}
    </form>
  );
}
