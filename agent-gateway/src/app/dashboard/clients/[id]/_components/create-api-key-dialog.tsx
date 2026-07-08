"use client";

// =============================================================
// Phase 12 T12.6 — `CreateApiKeyDialog` for the client detail page.
//
// Two-step flow inside one Dialog:
//   1. Form: name + scopes (default ["chat"], read-only for now)
//      + rateLimitRpm (default 60) + optional expiresAt.
//   2. On success, the Dialog body switches to a ONE-TIME reveal:
//      the full plaintext key is shown in a monospace block with
//      a copy-to-clipboard button + a big warning that this is the
//      only time the plaintext will be visible.
//
// Security invariants:
//   - `plaintext` lives in local state only. The Dialog's onOpenChange
//     resets it to null on every close — the operator can't navigate
//     back to the reveal view once they dismiss.
//   - The full key NEVER appears in the URL, in any localStorage, in
//     any network log, or in any subsequent GET (the API route only
//     returns the keyPrefix after creation).
//   - Copy-to-clipboard uses the platform `navigator.clipboard.writeText`
//     API and falls back to a manual-selection prompt if unavailable.
// =============================================================

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { createApiKeyAction, DashboardActionError } from "@/lib/dashboard-actions";

export type CreateApiKeyDialogProps = {
  clientId: string;
};

type CreateSuccess = {
  id: string;
  name: string;
  keyPrefix: string;
  plaintext: string;
  scopes: string[];
  rateLimitRpm: number;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
  hashAlgo: string;
};

export function CreateApiKeyDialog({ clientId }: CreateApiKeyDialogProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [rateLimitRpm, setRateLimitRpm] = useState(60);
  const [expiresAt, setExpiresAt] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateSuccess | null>(null);

  function reset() {
    setName("");
    setRateLimitRpm(60);
    setExpiresAt("");
    setError(null);
    setCreated(null);
  }

  function handleOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) reset();
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await createApiKeyAction(clientId, {
          name: name.trim(),
          scopes: ["chat"],
          rateLimitRpm,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
        });
        setCreated(result);
        toast.success(`API key "${result.name}" created`);
      } catch (err) {
        const msg =
          err instanceof DashboardActionError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Failed to create API key.";
        setError(msg);
        toast.error(msg);
      }
    });
  }

  async function copyPlaintext() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.plaintext);
      toast.success("API key copied to clipboard");
    } catch {
      // Clipboard API unavailable (insecure context, etc.). Operator
      // has to copy by hand — that's fine; the plaintext is visible
      // in the dialog until they dismiss it.
      toast.warning("Clipboard unavailable — copy the key manually");
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" variant="default">
          Generate API key
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {created ? (
          // ---- One-time plaintext reveal ---------------------------
          <>
            <DialogHeader>
              <DialogTitle>Save your new API key</DialogTitle>
              <DialogDescription>
                This is the <strong>only time</strong> the full key will be
                shown. Store it in a secret manager before closing this
                dialog — we do not retain the plaintext server-side.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <Card className="border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                  Warning — single reveal
                </p>
                <p className="mt-1 text-xs text-amber-900/90 dark:text-amber-200/90">
                  Prefix:{" "}
                  <code className="font-mono">{created.keyPrefix}</code>
                </p>
              </Card>
              <Card className="p-3">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Full key
                </p>
                <p
                  data-testid="api-key-plaintext"
                  className="mt-1 break-all font-mono text-sm text-slate-900 dark:text-slate-100"
                >
                  {created.plaintext}
                </p>
              </Card>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Name:</span>
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {created.name}
                </span>
                <span aria-hidden>·</span>
                <span>{created.rateLimitRpm} rpm</span>
                <span aria-hidden>·</span>
                <span>scopes: {created.scopes.join(", ")}</span>
                {created.expiresAt ? (
                  <>
                    <span aria-hidden>·</span>
                    <span>
                      expires{" "}
                      {new Date(created.expiresAt).toLocaleDateString("en-US")}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={copyPlaintext}>
                Copy to clipboard
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setOpen(false);
                  reset();
                }}
              >
                I&apos;ve saved this
              </Button>
            </DialogFooter>
          </>
        ) : (
          // ---- Create form -----------------------------------------
          <>
            <DialogHeader>
              <DialogTitle>Generate new API key</DialogTitle>
              <DialogDescription>
                The full key is shown ONCE in the next step. After that, the
                prefix and metadata are the only retrievable fields.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="apikey-name"
                  className="text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Name
                </label>
                <input
                  id="apikey-name"
                  name="name"
                  required
                  maxLength={255}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Production worker, CI"
                  className="block w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-300 dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="apikey-rpm"
                  className="text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Rate limit (requests per minute)
                </label>
                <input
                  id="apikey-rpm"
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
                  htmlFor="apikey-expires"
                  className="text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Expires (optional)
                </label>
                <input
                  id="apikey-expires"
                  name="expiresAt"
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="block w-48 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-300 dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Scopes
                </p>
                <div className="flex flex-wrap gap-1">
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    chat
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    (only scope today; future scopes extend this list)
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
                  {pending ? "Generating…" : "Generate key"}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
