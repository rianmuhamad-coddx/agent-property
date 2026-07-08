"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

// =============================================================
// Skill library filter form (Phase 9 T9.5). Same URL-push
// pattern as the Clients page filters — controlled inputs
// interpolated into `?search=&category=&industry=` search params.
// =============================================================

export type SkillFiltersProps = {
  initialSearch: string;
  initialCategory: string;
  initialIndustry: string;
};

export function SkillFilters({
  initialSearch,
  initialCategory,
  initialIndustry,
}: SkillFiltersProps) {
  const router = useRouter();
  const [search, setSearch] = useState(initialSearch);
  const [category, setCategory] = useState(initialCategory);
  const [industry, setIndustry] = useState(initialIndustry);
  const [pending, startTransition] = useTransition();

  function applyParams() {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (category.trim()) params.set("category", category.trim());
    if (industry.trim()) params.set("industry", industry.trim());
    startTransition(() => {
      router.push(`/dashboard/skills${params.toString() ? `?${params}` : ""}`);
    });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyParams();
  }

  function handleReset() {
    setSearch("");
    setCategory("");
    setIndustry("");
    startTransition(() => {
      router.push("/dashboard/skills");
    });
  }

  const hasFilter = Boolean(search || category || industry);

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-wrap items-end gap-3"
      aria-label="Filter skills"
    >
      <div className="flex-1 min-w-[220px]">
        <label
          htmlFor="skill-search"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Search
        </label>
        <input
          id="skill-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="name, displayName…"
          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
        />
      </div>
      <div className="min-w-[160px]">
        <label
          htmlFor="skill-category"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Category
        </label>
        <input
          id="skill-category"
          type="text"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="any category"
          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
        />
      </div>
      <div className="min-w-[160px]">
        <label
          htmlFor="skill-industry"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Industry
        </label>
        <input
          id="skill-industry"
          type="text"
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          placeholder="any industry"
          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
        />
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
