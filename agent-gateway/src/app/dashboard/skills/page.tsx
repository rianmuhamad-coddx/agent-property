import { Card } from "@/components/ui/card";
import { SkillLibraryCard } from "@/app/dashboard/skills/_components/skill-library-card";
import { SkillFilters } from "@/app/dashboard/skills/_components/skill-filters";
import { CreateSkillButton } from "@/app/dashboard/skills/_components/create-skill-button";
import { EmptyState } from "@/components/dashboard/empty-state";
import { requireSession } from "@/lib/auth-guards";
import { skillsList } from "@/lib/dashboard-queries";

/**
 * Skills library (`/dashboard/skills`) — Phase 9 T9.5.
 *
 * Card grid with category / industry / search filters sourced from the
 * URL query (server-rendered, no client fetch). Each card links to the
 * skill detail page. The `Create skill` button opens the editor
 * dialog in create mode.
 */
export default async function SkillsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();
  const params = await searchParams;
  const category =
    typeof params.category === "string" ? params.category : undefined;
  const industry =
    typeof params.industry === "string" ? params.industry : undefined;
  const search = typeof params.search === "string" ? params.search : undefined;

  const rows = await skillsList({ category, industry, search });
  const visible = rows.slice(0, 24);
  const hasMore = rows.length > 24;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Skills
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Reusable SKILL.md templates that can be assigned per-client.
            Click a card to view its full contents and assignment list.
          </p>
        </div>
        <CreateSkillButton />
      </header>

      <Card className="overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50/60 px-5 py-3">
          <SkillFilters
            initialSearch={search ?? ""}
            initialCategory={category ?? ""}
            initialIndustry={industry ?? ""}
          />
        </div>
        {visible.length === 0 ? (
          <EmptyState
            icon="🧠"
            title="No skills match the current filters"
            description="Try clearing the search, or create a new SKILL.md from scratch."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((skill) => (
              <SkillLibraryCard
                key={skill.id}
                skill={{
                  id: skill.id,
                  name: skill.name,
                  version: skill.version,
                  displayName: skill.displayName,
                  description: skill.description,
                  category: skill.category,
                  industry: skill.industry,
                  isPublished: skill.isPublished,
                  assignmentCount: skill._count.clientSkills,
                }}
              />
            ))}
          </div>
        )}
        {hasMore ? (
          <div className="border-t border-slate-200 bg-slate-50/60 px-5 py-2 text-center text-xs text-slate-500">
            Showing top {visible.length} — refine filters to narrow.
          </div>
        ) : null}
      </Card>
    </div>
  );
}
