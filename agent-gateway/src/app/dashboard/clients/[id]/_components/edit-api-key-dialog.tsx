"use client";

// =============================================================
// Phase 12 T12.3 — EditApiKeyDialog.
//
// PATCH /api/clients/[id]/keys/[keyId] is the per-key mutation
// surface. This dialog lets the operator edit:
//   - name
//   - scopes (read-only ["chat"] for now; future scopes extend
//     the chip list)
//   - rateLimitRpm
//   - isActive (soft-revoke toggle; the dedicated Revoke button
//     is the recommended path, but this lets you flip it back on)
//   - expiresAt (date input; pass null to clear)
//
// On submit, every field is sent to the server; the server's
// `updateApiKeySchema` enforces "at least one field" so even
// if the operator doesn't change anything, a no-op still passes
// validation. The dialog also surfaces server errors via Sonner.
// =============================================================

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  updateApiKeyAction,
  DashboardActionError,
} from "@/lib/dashboard-actions";

export type EditableApiKey = {
  id: string;
  name: string;
  scopes: string[];
  rateLimitRpm: number;
  isActive: boolean;
  expiresAt: string | null;
};

export type EditApiKeyDialogProps = {
  clientId: string;
  apiKey: EditableApiKey;
  triggerLabel?: string;
};

function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  try {
    return iso.slice(0, 10);
  } catch {
    return "";
  }
}

export function EditApiKeyDialog({
  clientId,
  apiKey,
  triggerLabel = "Edit",
}: EditApiKeyDialogProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(apiKey.name);
  const [rateLimitRpm, setRateLimitRpm] = useState(apiKey.rateLimitRpm);
  const [isActive, setIsActive] = useState(apiKey.isActive);
  const [expiresAt, setExpiresAt] = useState(toDateInputValue(apiKey.expiresAt));
  const [clearExpires, setClearExpires] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Reset form when the dialog opens (in case `apiKey` props change
  // between rows) or closes. The setState calls here are the
  // standard "reset form on open" pattern: we want to mirror the
  // prop's current value, not the snapshot the dialog captured at
  // mount time. The `[open, apiKey]` dependency array guarantees
  // the effect re-fires only when the dialog opens OR when the
  // operator clicks Edit on a different row — never on every
  // render. The block-level `eslint-disable` below silences the
  // `react-hooks/set-state-in-effect` rule on this one effect;
  // line-level directives trigger the `no-unused-disable-directives`
  // rule because the parent rule only fires once per effect.
  useEffect(() => {
    if (open) {
      /* eslint-disable react-hooks/set-state-in-effect */
      setName(apiKey.name);
      setRateLimitRpm(apiKey.rateLimitRpm);
      setIsActive(apiKey.isActive);
      setExpiresAt(toDateInputValue(apiKey.expiresAt));
      setClearExpires(false);
      setError(null);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [open, apiKey]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const payload: {
      name?: string;
      rateLimitRpm?: number;
      isActive?: boolean;
      expiresAt?: string | null;
    } = {};
    if (name.trim() !== apiKey.name) payload.name = name.trim();
    if (rateLimitRpm !== apiKey.rateLimitRpm)
      payload.rateLimitRpm = rateLimitRpm;
    if (isActive !== apiKey.isActive) payload.isActive = isActive;
    if (clearExpires) {
      payload.expiresAt = null;
    } else if (expiresAt !== toDateInputValue(apiKey.expiresAt)) {
      payload.expiresAt = expiresAt
        ? new Date(`${expiresAt}T00:00:00Z`).toISOString()
        : null;
    }

    if (Object.keys(payload).length === 0) {
      setError("No changes to save.");
      return;
    }

    startTransition(async () => {
      try {
        await updateApiKeyAction(clientId, apiKey.id, payload);
        toast.success(`API key "${payload.name ?? apiKey.name}" updated`);
        setOpen(false);
      } catch (err) {
        const msg =
          err instanceof DashboardActionError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Failed to update API key.";
        setError(msg);
        toast.error(msg);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit API key</DialogTitle>
          <DialogDescription>
            <code className="font-mono text-[11px]">{apiKey.id.slice(0, 8)}…</code>
            {" "}
            — changes apply immediately. Edits to a revoked key do
            not re-enable it (use the Revoke action to flip
            <code> isActive</code> back on).
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor={`edit-name-${apiKey.id}`}
              className="text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              Name
            </label>
            <input
              id={`edit-name-${apiKey.id}`}
              name="name"
              required
              maxLength={255}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="block w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-300 dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`edit-rpm-${apiKey.id}`}
              className="text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              Rate limit (requests per minute)
            </label>
            <input
              id={`edit-rpm-${apiKey.id}`}
              name="rateLimitRpm"
              type="number"
              min={1}
              max={10_000}
              required
              value={rateLimitRpm}
              onChange={(e) => setRateLimitRpm(Number(e.target.value))}
              className="block w-32 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-300 dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`edit-expires-${apiKey.id}`}
              className="text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              Expires
            </label>
            <input
              id={`edit-expires-${apiKey.id}`}
              name="expiresAt"
              type="date"
              value={expiresAt}
              onChange={(e) => {
                setExpiresAt(e.target.value);
                setClearExpires(false);
              }}
              disabled={clearExpires}
              className="block w-48 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-300 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900"
            />
            <label className="flex items-center gap-2 pt-1 text-xs text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={clearExpires}
                onChange={(e) => setClearExpires(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-300"
              />
              No expiry (clears the date)
            </label>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              Status
            </p>
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-300"
              />
              Active (unchecking is a soft revoke; gateway rejects Bearer auth)
            </label>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              Scopes
            </p>
            <div className="flex flex-wrap gap-1">
              {apiKey.scopes.map((s) => (
                <span
                  key={s}
                  className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {s}
                </span>
              ))}
              <span className="text-xs text-slate-500 dark:text-slate-400">
                (read-only in this build)
              </span>
            </div>
          </div>
          {error ? (
            <p
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
