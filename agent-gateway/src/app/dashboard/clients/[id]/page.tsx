import { notFound } from "next/navigation";

import { InstanceStatusBadge } from "@/components/dashboard/instance-status-badge";
import { RetryableErrorCard } from "@/components/dashboard/retryable-error-card";
import { AutoRefreshBanner } from "@/app/dashboard/_components/auto-refresh-banner";
import { ApiKeysPanel } from "@/app/dashboard/clients/[id]/_components/api-keys-panel";
import { ArchiveClientButton } from "@/app/dashboard/clients/[id]/_components/archive-client-button";
import { ClientCostCard } from "@/app/dashboard/_components/client-cost-card";
import { InstanceControlPanel } from "@/app/dashboard/clients/[id]/_components/instance-control-panel";
import { SkillsAssignedPanel } from "@/app/dashboard/clients/[id]/_components/skills-assigned-panel";
import { RecentConversationsPanel } from "@/app/dashboard/clients/[id]/_components/recent-conversations-panel";
import { UsageSummaryCard } from "@/app/dashboard/clients/[id]/_components/usage-summary-card";
import { ClientInfoCard } from "@/app/dashboard/clients/[id]/_components/client-info-card";
import { requireSession } from "@/lib/auth-guards";
import {
  clientCostSummaryForDashboard,
  clientDetail,
  listApiKeysByClient,
  tryQuery,
} from "@/lib/dashboard-queries";

/**
 * Client detail (`/dashboard/clients/[id]`) — Phase 9 T9.4.
 *
 * Renders the four required panels:
 *   1. Client info card (name, contact, tier, status, industry).
 *   2. Instance control panel (status badge + start/stop/restart/
 *      provision buttons depending on the current instance state).
 *   3. Assigned skills list (with add/remove).
 *   4. Recent conversations (trailing 10) + 30-day usage summary.
 *
 * Server component — interactive child widgets are client islands
 * that wrap server actions from `src/lib/dashboard-actions.ts`.
 */
export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSession();
  const { id } = await params;

  // Wrap the read so a single Prisma failure still renders the page
  // shell instead of a hard 500.
  let data: Awaited<ReturnType<typeof clientDetail>> | null = null;
  let loadError: string | null = null;
  try {
    data = await clientDetail(id);
  } catch (err) {
    loadError =
      err instanceof Error ? err.message : "Failed to load client.";
  }
  if (!loadError && data && !data.client) {
    notFound();
  }

  const { client, instance, assignments, conversations, usageLast30 } =
    data ?? {
      client: null,
      instance: null,
      assignments: [],
      conversations: [],
      usageLast30: { totalTokens: 0, requestCount: 0 },
    };

  // Phase 12: api keys panel. Wrapped in tryQuery so a transient DB
  // blip on the keys table doesn't crash the rest of the page —
  // the panel just renders an empty list with a console.error log.
  const apiKeys =
    client == null
      ? []
      : await tryQuery(() => listApiKeysByClient(client.id), []);

  // Phase 15: per-client cost summary. Reads STORED cost from
  // `usage_costs` (immutable billing baseline; never recompute
  // on read). Wrapped in tryQuery so a transient DB blip on the
  // cost table doesn't crash the rest of the page.
  const costSummary =
    client == null
      ? null
      : await tryQuery(
          () => clientCostSummaryForDashboard(client.id, { rangeDays: 30, topN: 5 }),
          null,
        );

  if (!client) {
    // `notFound()` was called above so this is unreachable, but TS
    // benefits from the explicit null narrowing.
    return null;
  }

  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {client.name}
          </h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-slate-500">
            <code className="font-mono text-[11px] text-slate-600">
              {client.slug}
            </code>
            <span aria-hidden="true">·</span>
            <span>
              created{" "}
              {client.createdAt.toLocaleDateString("en-US", {
                year: "numeric",
                month: "short",
                day: "numeric",
              })}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <AutoRefreshBanner
            current={{
              statuses: instance
                ? [
                    {
                      id: instance.id,
                      status: instance.status,
                      updatedAt:
                        instance.lastHealthCheck?.toISOString() ?? "",
                    },
                  ]
                : [],
            }}
            intervalMs={10_000}
          />
          <InstanceStatusBadge status={instance?.status ?? "stopped"} />
          <ArchiveClientButton
            clientId={client.id}
            clientName={client.name}
          />
        </div>
      </header>

      {loadError ? (
        <RetryableErrorCard
          title="Could not load this client"
          message={loadError}
        />
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <ClientInfoCard client={client} />
          <InstanceControlPanel
            clientId={client.id}
            instance={instance}
            clientSlug={client.slug}
          />
          <ApiKeysPanel clientId={client.id} apiKeys={apiKeys} />
          <SkillsAssignedPanel
            clientId={client.id}
            assignments={assignments}
          />
        </div>
        <div className="space-y-6">
          <UsageSummaryCard usage={usageLast30} />
          {costSummary ? (
            <ClientCostCard
              clientName={client.name}
              summary={costSummary}
              topN={5}
            />
          ) : null}
          <RecentConversationsPanel conversations={conversations} />
        </div>
      </div>
    </div>
  );
}
