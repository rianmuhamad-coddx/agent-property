"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

// =============================================================
// Search + filter form for the Clients list (Phase 9 T9.3).
// Client component because it intercepts the <form> submit and
// pushes a new URL search via `useRouter`. Server-side filtering
// happens in the page component (page.tsx).
//
// `defaultValue` is controlled so the URL stays the source of truth.
// =============================================================

export type ClientSearchFiltersProps = {
  initialSearch: string;
  industries: string[];
  tier: string;
};

export function ClientSearchFilters({
  initialSearch,
  industries,
  tier,
}: ClientSearchFiltersProps) {
  const router = useRouter();
  const [search, setSearch] = useState(initialSearch);
  const [industry, setIndustry] = useState("");
  const [tierValue, setTierValue] = useState(tier);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (industry) params.set("industry", industry);
    if (tierValue) params.set("tier", tierValue);
    startTransition(() => {
      router.push(`/dashboard/clients?${params.toString()}`);
    });
  }

  function handleReset() {
    setSearch("");
    setIndustry("");
    setTierValue("");
    startTransition(() => {
      router.push("/dashboard/clients");
    });
  }

  const hasFilter = Boolean(search || industry || tierValue);

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-wrap items-end gap-3"
      aria-label="Filter clients"
    >
      <div className="flex-1 min-w-[220px]">
        <label
          htmlFor="client-search"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Search
        </label>
        <input
          id="client-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="name, slug, email…"
          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
        />
      </div>
      <div className="min-w-[160px]">
        <label
          htmlFor="client-industry"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Industry
        </label>
        <select
          id="client-industry"
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
        >
          <option value="">All industries</option>
          {industries.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </div>
      <div className="min-w-[140px]">
        <label
          htmlFor="client-tier"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Tier
        </label>
        <select
          id="client-tier"
          value={tierValue}
          onChange={(e) => setTierValue(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
        >
          <option value="">All tiers</option>
          <option value="basic">Basic</option>
          <option value="pro">Pro</option>
          <option value="enterprise">Enterprise</option>
        </select>
      </div>
      <button
        type="submit"
        disabled={pending}
        className="inline-flex items-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "Filtering…" : "Filter"}
      </button>
      {hasFilter ? (
        <button
          type="button"
          onClick={handleReset}
          disabled={pending}
          className="inline-flex items-center rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Reset
        </button>
      ) : null}
    </form>
  );
}
