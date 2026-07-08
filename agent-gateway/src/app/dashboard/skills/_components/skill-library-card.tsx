import Link from "next/link";

// =============================================================
// One tile in the Skills library grid (Phase 9 T9.5). Server
// component variant — the parent page already filtered the list,
// so this card is a pure presentational element.
// =============================================================

export type SkillLibraryCardProps = {
  skill: {
    id: string;
    name: string;
    version: string;
    displayName: string;
    description: string;
    category: string;
    industry: string | null;
    isPublished: boolean;
    assignmentCount: number;
  };
};

export function SkillLibraryCard({ skill }: SkillLibraryCardProps) {
  return (
    <Link
      href={`/dashboard/skills/${skill.id}`}
      className="group flex h-full flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-card transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-slate-900">
            {skill.displayName}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            <code className="font-mono text-[11px]">{skill.name}</code>
            <span aria-hidden="true">@</span>
            <code className="font-mono text-[11px]">{skill.version}</code>
          </p>
        </div>
        {skill.isPublished ? (
          <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-700">
            Published
          </span>
        ) : (
          <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-700">
            Draft
          </span>
        )}
      </div>
      <p className="line-clamp-3 text-sm text-slate-600">{skill.description}</p>
      <div className="mt-auto flex items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Pill kind="category" value={skill.category} />
          {skill.industry ? <Pill kind="industry" value={skill.industry} /> : null}
        </div>
        <span className="font-medium text-slate-500 group-hover:text-slate-700">
          {skill.assignmentCount} assigned →
        </span>
      </div>
    </Link>
  );
}

function Pill({ kind, value }: { kind: "category" | "industry"; value: string }) {
  const cls =
    kind === "category"
      ? "bg-indigo-50 text-indigo-700"
      : "bg-slate-100 text-slate-700";
  return (
    <span
      className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium ${cls}`}
    >
      {value}
    </span>
  );
}
