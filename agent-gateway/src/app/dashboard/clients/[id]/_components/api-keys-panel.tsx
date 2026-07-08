"use client";

// =============================================================
// Phase 12 T12.6 — `ApiKeysPanel` mounted on the client detail page.
//
// Renders the list of API keys for a client (prefix + metadata
// only — never the hash, never the plaintext) plus the
// "Generate API key" trigger. Each row exposes Edit / Revoke /
// Delete actions. Plaintext is shown ONLY in the
// `CreateApiKeyDialog` and only at create-time.
//
// The panel takes `apiKeys` already serialised (Date → ISO
// string) so the server component can pass the projection
// without a client-side JSON round-trip.
// =============================================================

import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/dashboard/empty-state";
import { CreateApiKeyDialog } from "@/app/dashboard/clients/[id]/_components/create-api-key-dialog";
import { EditApiKeyDialog } from "@/app/dashboard/clients/[id]/_components/edit-api-key-dialog";
import { RevokeApiKeyButton } from "@/app/dashboard/clients/[id]/_components/revoke-api-key-button";
import { DeleteApiKeyButton } from "@/app/dashboard/clients/[id]/_components/delete-api-key-button";

export type ApiKeyListItem = {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  rateLimitRpm: number;
  isActive: boolean;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
};

export type ApiKeysPanelProps = {
  clientId: string;
  apiKeys: ApiKeyListItem[];
};

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "—";
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "—";
  const diffMs = Date.now() - ts;
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function ApiKeysPanel({ clientId, apiKeys }: ApiKeysPanelProps) {
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            API keys
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Bearer tokens for{" "}
            <code className="font-mono text-[11px]">/api/gateway/*</code> ·
            the full plaintext is shown only at create-time.
          </p>
        </div>
        <CreateApiKeyDialog clientId={clientId} />
      </div>

      {apiKeys.length === 0 ? (
        <EmptyState
          title="No API keys yet"
          description="Generate one to start sending chat-completion requests to this client's Hermes instance."
          icon="🔑"
        />
      ) : (
        <ul
          role="list"
          className="divide-y divide-slate-200 dark:divide-slate-800"
        >
          {apiKeys.map((k) => (
            <li
              key={k.id}
              className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-[1fr_auto]"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-50">
                    {k.name}
                  </span>
                  <code
                    data-testid="api-key-prefix"
                    className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {k.keyPrefix}…
                  </code>
                  <span
                    className={
                      k.isActive
                        ? "inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : "inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                    }
                  >
                    {k.isActive ? "active" : "revoked"}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {k.scopes.join(", ")} · {k.rateLimitRpm} rpm · last used{" "}
                  {formatRelativeTime(k.lastUsedAt)} · expires{" "}
                  {formatDate(k.expiresAt)} · created{" "}
                  {formatDate(k.createdAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <EditApiKeyDialog
                  clientId={clientId}
                  apiKey={{
                    id: k.id,
                    name: k.name,
                    scopes: k.scopes,
                    rateLimitRpm: k.rateLimitRpm,
                    isActive: k.isActive,
                    expiresAt: k.expiresAt,
                  }}
                />
                {k.isActive ? (
                  <RevokeApiKeyButton
                    clientId={clientId}
                    keyId={k.id}
                    keyName={k.name}
                    keyPrefix={k.keyPrefix}
                  />
                ) : null}
                <DeleteApiKeyButton
                  clientId={clientId}
                  keyId={k.id}
                  keyName={k.name}
                  keyPrefix={k.keyPrefix}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
