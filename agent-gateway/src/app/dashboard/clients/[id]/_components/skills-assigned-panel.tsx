"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  assignSkillAction,
  DashboardActionError,
  unassignSkillAction,
} from "@/lib/dashboard-actions";

// =============================================================
// Assigned-skills panel for one client (Phase 9 T9.4).
// Client island — renders the active `client_skills` rows and
// exposes assign + unassign actions. Unassign hard-deletes the
// ClientSkill row (matching Phase 8's DELETE semantics).
// =============================================================

type Assignment = {
  id: string;
  assignedAt: Date;
  skill: {
    id: string;
    name: string;
    version: string;
    displayName: string;
    category: string;
    industry: string | null;
    isPublished: boolean;
  };
};

export type SkillsAssignedPanelProps = {
  clientId: string;
  assignments: Assignment[];
};

export function SkillsAssignedPanel({
  clientId,
  assignments,
}: SkillsAssignedPanelProps) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleUnassign(skillId: string, displayName: string) {
    setError(null);
    setPendingId(skillId);
    startTransition(async () => {
      try {
        await unassignSkillAction(clientId, skillId);
        toast.success(`Removed "${displayName}" from this client.`);
      } catch (err) {
        const message = describeError(err);
        setError(message);
        toast.error(message);
      } finally {
        setPendingId(null);
      }
    });
  }

  async function handleAssign(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const data = new FormData(event.currentTarget);
    const skillId = data.get("skillId");
    if (typeof skillId !== "string" || skillId.length === 0) {
      setError("Select a skill to assign.");
      return;
    }
    startTransition(async () => {
      try {
        await assignSkillAction(clientId, { skillId });
        toast.success("Skill assigned.");
        event.currentTarget.reset();
      } catch (err) {
        const message = describeError(err);
        setError(message);
        toast.error(message);
      }
    });
  }

  return (
    <Card>
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-700">
          Assigned skills
        </h2>
        <span className="text-xs text-slate-500">
          {assignments.length} active
        </span>
      </div>

      {assignments.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-500">
          No skills assigned yet.
        </p>
      ) : (
        <ul role="list" className="divide-y divide-slate-200">
          {assignments.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">
                  {a.skill.displayName}
                  {!a.skill.isPublished ? (
                    <span className="ml-2 inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-700">
                      unpublished
                    </span>
                  ) : null}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  <code className="font-mono text-[11px]">{a.skill.name}</code>
                  <span aria-hidden="true">@</span>
                  <code className="font-mono text-[11px]">{a.skill.version}</code>
                  {a.skill.industry ? (
                    <>
                      {" · "}
                      <span>{a.skill.industry}</span>
                    </>
                  ) : null}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => handleUnassign(a.skill.id, a.skill.displayName)}
                disabled={pendingId === a.skill.id}
              >
                {pendingId === a.skill.id ? "Removing…" : "Remove"}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={handleAssign}
        className="flex flex-wrap items-end gap-3 border-t border-slate-200 bg-slate-50/60 px-5 py-3"
      >
        <div className="flex-1 min-w-[220px]">
          <label
            htmlFor="skill-id-input"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            Add skill
          </label>
          <input
            id="skill-id-input"
            name="skillId"
            type="text"
            placeholder="skill UUID…"
            pattern="^[0-9a-f-]{36}$"
            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
          />
        </div>
        <Button type="submit">Assign by ID</Button>
      </form>

      {error ? (
        <p role="alert" className="border-t border-rose-200 bg-rose-50 px-5 py-2 text-xs text-rose-700">
          {error}
        </p>
      ) : null}
    </Card>
  );
}

function describeError(err: unknown): string {
  if (err instanceof DashboardActionError) return err.message;
  if (err instanceof Error) return err.message;
  return "Unknown error";
}
