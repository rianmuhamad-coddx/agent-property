import { notFound } from "next/navigation";

import { Card } from "@/components/ui/card";
import { Link } from "@/components/ui/link-shim";
import { SkillInstanceDialog } from "@/app/dashboard/skills/[id]/_components/skill-instance-dialog";
import { ArchiveSkillButton } from "@/app/dashboard/skills/[id]/_components/archive-skill-button";
import { InstanceStatusBadge } from "@/components/dashboard/instance-status-badge";
import { skillDetail } from "@/lib/dashboard-queries";
import { requireSession } from "@/lib/auth-guards";

/**
 * Skill detail (`/dashboard/skills/[id]`) — Phase 9 T9.5 +
 * Phase 10 T10.5 (Archive button now uses ConfirmButton dialog).
 */
export default async function SkillDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSession();
  const { id } = await params;

  let data: Awaited<ReturnType<typeof skillDetail>> | null = null;
  try {
    data = await skillDetail(id);
  } catch {
    data = null;
  }
  if (!data?.skill) {
    notFound();
  }
  const { skill, assignments } = data;

  // Reference the route param so Next.js doesn't warn about unused
  // bindings in async server-component destructures.
  void id;
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Skill library
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {skill.displayName}
          </h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <code className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              {skill.name}
            </code>
            <span aria-hidden="true">@</span>
            <code className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              {skill.version}
            </code>
            {skill.industry ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{skill.industry}</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
              skill.isPublished
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
            }`}
          >
            {skill.isPublished ? "Published" : "Draft"}
          </span>
          <SkillInstanceDialog
            skill={{
              id: skill.id,
              name: skill.name,
              version: skill.version,
              displayName: skill.displayName,
              description: skill.description,
              category: skill.category,
              industry: skill.industry,
              license: skill.license,
              compatibility: skill.compatibility,
              changelog: skill.changelog,
              skillMd: skill.skillMd,
              isPublished: skill.isPublished,
            }}
          />
          <ArchiveSkillButton skillId={skill.id} skillName={skill.displayName} />
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                SKILL.md
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Raw markdown body, including any YAML frontmatter.
              </p>
            </div>
            <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words bg-slate-50 px-5 py-4 font-mono text-xs leading-relaxed text-slate-700 dark:bg-slate-900/60 dark:text-slate-200">
              {skill.skillMd}
            </pre>
          </Card>

          <ManifestList
            title="Reference files"
            description="Files referenced from the markdown body via relative paths."
            files={parseJsonArray(skill.referenceFiles)}
          />
          <ManifestList
            title="Script files"
            description="Executable scripts bundled with the skill."
            files={parseJsonArray(skill.scriptFiles)}
          />
        </div>

        <div className="space-y-6">
          <Card>
            <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Metadata
              </h2>
            </div>
            <dl className="grid grid-cols-2 gap-4 px-5 py-4 text-sm">
              <DetailRow label="Category" value={skill.category} />
              <DetailRow
                label="Industry"
                value={skill.industry ?? "—"}
              />
              <DetailRow
                label="License"
                value={skill.license ?? "—"}
              />
              <DetailRow
                label="Compatibility"
                value={skill.compatibility ?? "—"}
              />
              <DetailRow
                label="Created"
                value={skill.createdAt.toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              />
              <DetailRow
                label="Updated"
                value={skill.updatedAt.toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              />
            </dl>
          </Card>

          <Card>
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Assigned clients
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {assignments.length} active
              </span>
            </div>
            {assignments.length === 0 ? (
              <p className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">
                Not assigned to any client yet.
              </p>
            ) : (
              <ul role="list" className="divide-y divide-slate-200 dark:divide-slate-800">
                {assignments.map((a) => (
                  <li key={a.id} className="px-5 py-3">
                    <Link
                      href={`/dashboard/clients/${a.client.id}`}
                      className="text-sm font-medium text-slate-900 underline-offset-2 hover:underline dark:text-slate-50"
                    >
                      {a.client.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <code className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {a.client.slug}
                      </code>
                      {a.client.industry ? (
                        <>
                          {" · "}
                          <span>{a.client.industry}</span>
                        </>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Assigned{" "}
                      {a.assignedAt.toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm text-slate-900 dark:text-slate-50">{value}</dd>
    </div>
  );
}

type FileManifest = {
  name?: string;
  description?: string;
  path?: string;
};

function ManifestList({
  title,
  description,
  files,
}: {
  title: string;
  description: string;
  files: FileManifest[];
}) {
  return (
    <Card>
      <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
        <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      {files.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">None declared.</p>
      ) : (
        <ul role="list" className="divide-y divide-slate-200 dark:divide-slate-800">
          {files.map((f, idx) => (
            <li key={`${f.name ?? "file"}-${idx}`} className="px-5 py-3">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-50">
                {f.name ?? "—"}
              </p>
              {f.description ? (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {f.description}
                </p>
              ) : null}
              {f.path ? (
                <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {f.path}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function parseJsonArray(value: unknown): FileManifest[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is FileManifest => Boolean(v));
  }
  return [];
}

// Re-exported for typecheck (used in the unused import — keeps ESLint happy).
void InstanceStatusBadge;
