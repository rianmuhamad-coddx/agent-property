"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DashboardActionError,
  createSkillAction,
  updateSkillAction,
} from "@/lib/dashboard-actions";

// =============================================================
// Skill editor form (Phase 9 T9.5). Single client component
// lifted from the inline form so create + update share one
// implementation. `mode` determines which server action is
// invoked; `skill` (optional) provides the initial values for
// the update case.
// =============================================================

type SkillInit = {
  id?: string;
  name?: string;
  version?: string;
  displayName?: string;
  description?: string;
  industry?: string | null;
  category?: string;
  skillMd?: string;
  license?: string | null;
  compatibility?: string | null;
  changelog?: string | null;
  isPublished?: boolean;
};

export type SkillEditorFormProps = {
  mode: "create" | "update";
  skill?: SkillInit;
  onSuccess?: () => void;
};

const EMPTY_STATE: Required<
  Omit<SkillInit, "id">
> = {
  name: "",
  version: "1.0.0",
  displayName: "",
  description: "",
  industry: null,
  category: "",
  skillMd: "",
  license: null,
  compatibility: null,
  changelog: null,
  isPublished: false,
};

export function SkillEditorForm({
  mode,
  skill,
  onSuccess,
}: SkillEditorFormProps) {
  const initial: typeof EMPTY_STATE = {
    ...EMPTY_STATE,
    ...(skill ?? {}),
  };
  const [state, setState] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!state.name.trim() || !state.displayName.trim() || !state.category.trim()) {
      setError("Name, display name, and category are required.");
      return;
    }
    if (!state.skillMd.trim()) {
      setError("SKILL.md content cannot be empty.");
      return;
    }

    const base = {
      name: state.name.trim(),
      version: state.version.trim(),
      displayName: state.displayName.trim(),
      description: state.description.trim(),
      industry: state.industry,
      category: state.category.trim(),
      skillMd: state.skillMd,
      license: state.license,
      compatibility: state.compatibility,
      changelog: state.changelog,
      isPublished: state.isPublished,
    };

    startTransition(async () => {
      try {
        if (mode === "create") {
          await createSkillAction(base);
          toast.success(`Skill "${base.displayName}" created`);
        } else if (skill?.id) {
          // Phase 7 rule #34: PATCH must include version + ≥1 other field.
          // We force the bump by sending the current version again if the
          // operator didn't change it.
          await updateSkillAction(skill.id, {
            version: base.version,
            displayName: base.displayName,
            description: base.description,
            industry: base.industry,
            category: base.category,
            skillMd: base.skillMd,
            license: base.license,
            compatibility: base.compatibility,
            changelog: base.changelog,
            isPublished: base.isPublished,
          });
          toast.success(`Skill "${base.displayName}" updated`);
        }
        if (mode === "create") {
          setState(EMPTY_STATE);
        }
        onSuccess?.();
      } catch (err) {
        const message = describeError(err);
        setError(message);
        toast.error(message);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          id="skill-name"
          label="Name"
          hint="lowercase-kebab-case"
          required
          readOnly={mode === "update"}
          value={state.name}
          onChange={(v) => setState((s) => ({ ...s, name: v }))}
          pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
        />
        <Field
          id="skill-version"
          label="Version"
          hint="semver (e.g. 1.0.0)"
          required
          value={state.version}
          onChange={(v) => setState((s) => ({ ...s, version: v }))}
          pattern="^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.\-]+)?$"
        />
        <Field
          id="skill-display-name"
          label="Display name"
          required
          value={state.displayName}
          onChange={(v) => setState((s) => ({ ...s, displayName: v }))}
        />
        <Field
          id="skill-category"
          label="Category"
          required
          value={state.category}
          onChange={(v) => setState((s) => ({ ...s, category: v }))}
        />
        <Field
          id="skill-industry"
          label="Industry (optional)"
          hint="e.g. real-estate"
          value={state.industry ?? ""}
          onChange={(v) =>
            setState((s) => ({ ...s, industry: v.trim() || null }))
          }
        />
        <Field
          id="skill-license"
          label="License (optional)"
          value={state.license ?? ""}
          onChange={(v) =>
            setState((s) => ({ ...s, license: v.trim() || null }))
          }
        />
      </div>
      <div>
        <label
          htmlFor="skill-md"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          SKILL.md
          <span className="ml-0.5 text-rose-600">*</span>
        </label>
        <textarea
          id="skill-md"
          value={state.skillMd}
          onChange={(ev) =>
            setState((s) => ({ ...s, skillMd: ev.target.value }))
          }
          rows={14}
          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
          placeholder={`---\nname: my-skill\ndescription: ...\n---\n\n# My Skill\n...markdown body...`}
        />
        <p className="mt-1 text-[11px] text-slate-500">
          Raw YAML frontmatter + markdown body. Max 500 KB.
        </p>
      </div>
      <Field
        id="skill-compatibility"
        label="Compatibility (optional)"
        value={state.compatibility ?? ""}
        onChange={(v) =>
          setState((s) => ({ ...s, compatibility: v.trim() || null }))
        }
      />
      <Field
        id="skill-changelog"
        label="Changelog (optional)"
        value={state.changelog ?? ""}
        onChange={(v) =>
          setState((s) => ({ ...s, changelog: v.trim() || null }))
        }
      />

      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={state.isPublished}
          onChange={(ev) =>
            setState((s) => ({ ...s, isPublished: ev.target.checked }))
          }
          className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-300"
        />
        Publish this skill (visible to clients via assignments).
      </label>

      {error ? (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
        <Button
          type="button"
          variant="ghost"
          onClick={onSuccess}
          disabled={pending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending
            ? mode === "create"
              ? "Creating…"
              : "Updating…"
            : mode === "create"
              ? "Create skill"
              : "Update skill"}
        </Button>
      </div>
    </form>
  );
}

function Field(props: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  readOnly?: boolean;
  pattern?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label
        htmlFor={props.id}
        className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
      >
        {props.label}
        {props.required ? <span className="ml-0.5 text-rose-600">*</span> : null}
      </label>
      <input
        id={props.id}
        type="text"
        readOnly={props.readOnly}
        pattern={props.pattern}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 read-only:bg-slate-50 read-only:text-slate-500 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
      />
      {props.hint ? (
        <p className="mt-1 text-[11px] text-slate-500">{props.hint}</p>
      ) : null}
    </div>
  );
}

function describeError(err: unknown): string {
  if (err instanceof DashboardActionError) return err.message;
  if (err instanceof Error) return err.message;
  return "Unknown error";
}
