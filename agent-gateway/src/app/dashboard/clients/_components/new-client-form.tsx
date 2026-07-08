"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  createClientAction,
  DashboardActionError,
} from "@/lib/dashboard-actions";

// =============================================================
// Form for creating a Client (Phase 9 T9.3). Calls the
// server action and surfaces errors via Sonner toast. The
// Dialog parent closes the modal on success via `onSuccess`.
// =============================================================

export type NewClientFormProps = {
  onSuccess?: () => void;
};

const initialState = {
  slug: "",
  displayName: "",
  industry: "",
  contactEmail: "",
  contactPhone: "",
  tier: "basic" as "basic" | "pro" | "enterprise",
  notes: "",
};

export function NewClientForm({ onSuccess }: NewClientFormProps) {
  const [state, setState] = useState(initialState);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const payload = {
      slug: state.slug.trim(),
      displayName: state.displayName.trim(),
      industry: state.industry.trim() || null,
      contactEmail: state.contactEmail.trim() || null,
      contactPhone: state.contactPhone.trim() || null,
      tier: state.tier,
      notes: state.notes.trim() || null,
    };
    if (!payload.slug || !payload.displayName) {
      setError("Slug and display name are required.");
      return;
    }

    startTransition(async () => {
      try {
        await createClientAction(payload);
        toast.success(`Client "${payload.displayName}" created`);
        setState(initialState);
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
          id="client-slug"
          label="Slug"
          hint="lowercase-kebab-case, used in URLs + API key tags"
          required
          value={state.slug}
          onChange={(v) => setState((s) => ({ ...s, slug: v }))}
          pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
        />
        <Field
          id="client-display"
          label="Display name"
          required
          value={state.displayName}
          onChange={(v) => setState((s) => ({ ...s, displayName: v }))}
        />
        <Field
          id="client-industry"
          label="Industry"
          hint="e.g. real-estate, healthcare"
          value={state.industry}
          onChange={(v) => setState((s) => ({ ...s, industry: v }))}
        />
        <div>
          <label
            htmlFor="client-tier-input"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
          >
            Tier
          </label>
          <select
            id="client-tier-input"
            value={state.tier}
            onChange={(e) => setState((s) => ({ ...s, tier: e.target.value as typeof state.tier }))}
            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
          >
            <option value="basic">Basic</option>
            <option value="pro">Pro</option>
            <option value="enterprise">Enterprise</option>
          </select>
        </div>
        <Field
          id="client-email"
          label="Contact email"
          type="email"
          value={state.contactEmail}
          onChange={(v) => setState((s) => ({ ...s, contactEmail: v }))}
        />
        <Field
          id="client-phone"
          label="Contact phone"
          type="tel"
          value={state.contactPhone}
          onChange={(v) => setState((s) => ({ ...s, contactPhone: v }))}
        />
      </div>
      <div>
        <label
          htmlFor="client-notes"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Notes (optional)
        </label>
        <textarea
          id="client-notes"
          value={state.notes}
          onChange={(e) => setState((s) => ({ ...s, notes: e.target.value }))}
          rows={3}
          className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
        />
      </div>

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
          {pending ? "Creating…" : "Create client"}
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
  type?: string;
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
        type={props.type ?? "text"}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        pattern={props.pattern}
        className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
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
  return "Unknown error while creating the client.";
}
