import Link from "next/link";

import { AutoRefreshBanner } from "@/app/dashboard/_components/auto-refresh-banner";
import { ContainerHealthFeed } from "@/app/dashboard/_components/container-health-feed";
import { PerModelCostCard } from "@/app/dashboard/_components/per-model-cost-card";
import { RecentActivityList } from "@/app/dashboard/_components/recent-activity-list";
import { RecentWebhookEventsTable } from "@/app/dashboard/_components/recent-webhook-events-table";
import { StatCard } from "@/app/dashboard/_components/stat-card";
import { UsageCostCard } from "@/app/dashboard/_components/usage-cost-card";
import { UsageForecastChart } from "@/app/dashboard/_components/usage-forecast-chart";
import { WebhookRetryCard } from "@/app/dashboard/_components/webhook-retry-card";
import { RetryableErrorCard } from "@/components/dashboard/retryable-error-card";
import { requireSession } from "@/lib/auth-guards";
import {
  containerHealthFeed,
  overviewStats,
  perModelCostForDashboard,
  recentConversations,
  recentWebhookEventsForDashboard,
  systemCostSummaryForDashboard,
  tokenTotalLast30Days,
  tryQuery,
  tryQueryWithRetry,
  usageForecastForDashboard,
  webhookRetryStatsForDashboard,
} from "@/lib/dashboard-queries";

type InstanceRow = Awaited<ReturnType<typeof containerHealthFeed>>[number];

/**
 * Dashboard overview (`/dashboard`) — Phase 9 T9.2.
 *
 * Sections (matches WIREFRAMES.md §3):
 *   1. Four top-of-page metric cards: clients, active instances,
 *      today's conversations, and 30-day token total.
 *   2. Container-health panel showing every running/provisioning/error
 *      instance with client name + port so the operator can triage.
 *   3. Recent-conversations feed (top 8 by `lastMessageAt`).
 *
 * Each Prisma read is wrapped in `tryQuery` from `@/lib/dashboard-queries`
 * so a single failure renders zeros + empty lists rather than a 500.
 */
export default async function OverviewPage() {
  await requireSession();

  // Phase 14 — the FIRST query is the most-critical (it powers the
  // 4 top-line stat cards). Wrap it in `tryQueryWithRetry` so a
  // failure surfaces a `<RetryableErrorCard>` with an in-page
  // retry button (router.refresh()) instead of a silent zero
  // fallback. The remaining queries keep using `tryQuery` for
  // partial-degradation per Phase 9 conventions.
  const overviewResult = await tryQueryWithRetry(() => overviewStats());

  const [
    statsOrNull,
    instancesOrNull,
    conversationsOrNull,
    tokensOrNull,
    webhookRetryOrNull,
    perModelCostOrNull,
    recentWebhookEventsOrNull,
    systemCostOrNull,
    usageForecastOrNull,
  ] = await Promise.all([
    overviewResult.ok
      ? Promise.resolve(overviewResult.data)
      : Promise.resolve(null),
    tryQuery(containerHealthFeed, []),
    tryQuery(() => recentConversations(8), []),
    tryQuery(tokenTotalLast30Days, 0),
    tryQuery(webhookRetryStatsForDashboard, {
      pending: 0,
      retryScheduled: 0,
      maxRetriesTerminal: 0,
    }),
    tryQuery(perModelCostForDashboard, {
      models: [],
      totals: { requests: 0, tokensIn: 0, tokensOut: 0, totalTokens: 0 },
      rangeDays: 30,
    }),
    tryQuery(() => recentWebhookEventsForDashboard(8), []),
    tryQuery(() => systemCostSummaryForDashboard(), {
      models: [],
      totals: {
        requestCount: 0,
        tokensIn: 0,
        tokensOut: 0,
        totalTokens: 0,
        estimatedCostCents: 0,
      },
      rangeDays: 30,
    }),
    tryQuery(() => usageForecastForDashboard(), {
      points: [],
      slope: 0,
      intercept: 0,
      rSquared: 0,
      rangeDays: 30,
      projectDays: 7,
    }),
  ]);

  // Phase 14 — render the retryable error card if the most-critical
  // query failed. The card's onRetry triggers router.refresh() to
  // re-evaluate the page boundary. `overviewResult.error` is a
  // string (see `TryQueryWithRetryResult` in dashboard-queries.ts).
  if (!overviewResult.ok) {
    return (
      <RetryableErrorCard
        title="Could not load Overview"
        message={
          overviewResult.error ||
          "An unexpected error occurred while loading the top-line metrics. Try again to re-fetch the page data."
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Overview
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Health, throughput, and the most recent operator activity.
          </p>
        </div>
        <div className="hidden md:block">
          <AutoRefreshBanner
            current={{
              statuses: (instancesOrNull ?? []).map(
                (i: InstanceRow) => ({
                  id: i.id,
                  status: i.status,
                  updatedAt: i.lastHealthCheck?.toISOString() ?? "",
                }),
              ),
            }}
          />
        </div>
      </header>

      <section
        aria-label="Top-line metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCard
          label="Active clients"
          value={statsOrNull?.clientCount ?? 0}
          helper="Excludes archived"
          href="/dashboard/clients"
          icon="👥"
        />
        <StatCard
          label="Running instances"
          value={statsOrNull?.instanceCount ?? 0}
          helper="Running + provisioning"
          href="/dashboard/clients"
          icon="🐳"
        />
        <StatCard
          label="Conversations today"
          value={statsOrNull?.conversationTodayCount ?? 0}
          helper="lastMessageAt ≥ today UTC"
          href="/dashboard/conversations"
          icon="💬"
        />
        <StatCard
          label="Tokens (30 days)"
          value={tokensOrNull ?? 0}
          helper="Across all clients"
          href="/dashboard/conversations"
          icon="⚡"
        />
      </section>

      <section
        aria-label="Phase 13 monitoring"
        className="grid grid-cols-1 gap-6 lg:grid-cols-3"
      >
        <WebhookRetryCard stats={webhookRetryOrNull ?? { pending: 0, retryScheduled: 0, maxRetriesTerminal: 0 }} />
        <div className="lg:col-span-2">
          <PerModelCostCard
            summary={
              perModelCostOrNull ?? {
                models: [],
                totals: { requests: 0, tokensIn: 0, tokensOut: 0, totalTokens: 0 },
                rangeDays: 30,
              }
            }
            topN={5}
          />
        </div>
      </section>

      <section
        aria-label="Phase 14 monitoring"
        className="grid grid-cols-1 gap-6 lg:grid-cols-3"
      >
        <div className="lg:col-span-2">
          <RecentWebhookEventsTable
            events={recentWebhookEventsOrNull ?? []}
          />
        </div>
        <div>
          <h2 className="mb-3 text-sm font-semibold text-slate-700">
            Recent activity
          </h2>
          <RecentActivityList conversations={conversationsOrNull ?? []} />
        </div>
      </section>

      <section
        aria-label="Phase 15 cost tracking"
        className="grid grid-cols-1 gap-6 lg:grid-cols-3"
      >
        <div className="lg:col-span-2">
          <UsageForecastChart
            forecast={
              usageForecastOrNull ?? {
                points: [],
                slope: 0,
                intercept: 0,
                rSquared: 0,
                rangeDays: 30,
                projectDays: 7,
              }
            }
          />
        </div>
        <UsageCostCard
          summary={
            systemCostOrNull ?? {
              models: [],
              totals: {
                requestCount: 0,
                tokensIn: 0,
                tokensOut: 0,
                totalTokens: 0,
                estimatedCostCents: 0,
              },
              rangeDays: 30,
            }
          }
          topN={5}
        />
      </section>

      <section
        aria-label="Container health"
        className="grid grid-cols-1 gap-6 lg:grid-cols-3"
      >
        <div className="lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">
            Container health
          </h2>
          <ContainerHealthFeed instances={instancesOrNull ?? []} />
        </div>
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">
              Recent activity
            </h2>
            <Link
              href="/dashboard/conversations"
              className="text-xs font-medium text-slate-500 hover:text-slate-700"
            >
              All →
            </Link>
          </div>
          <RecentActivityList conversations={conversationsOrNull ?? []} />
        </div>
      </section>
    </div>
  );
}
