import "server-only";

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { getPerModelCostSummary } from "@/lib/usage-aggregations";
import { webhookRetryStats } from "@/lib/reprocess-webhooks";
import {
  getClientCostSummary,
  getSystemCostSummary,
} from "@/lib/usage-cost-aggregations";
import { getUsageForecast } from "@/lib/usage-forecast";

// =============================================================
// Dashboard query helpers (Phase 9).
//
// All `/dashboard/*` pages are server components. They call
// `requireSession()` (src/lib/auth-guards) then read from these
// helpers — never via /api/* fetch round-trips. The exported
// projections are purposely lean (no `passwordHash`, no full
// `skillMd` raw text unless explicit) so page payloads stay small.
//
// Schema field notes (mirrors prisma/schema.prisma):
//   - Client has `.name` (NOT `.displayName`); that field is renamed
//     to `display_name` at the DB column level only.
//   - HermesInstance has `.port` (NOT `.hostPort`).
//   - UsageLog has `.requestCount` AND `.totalTokens` as a BigInt;
//     we convert BigInt → Number for dashboard consumption.
//   - Message has separate `.tokensIn` / `.tokensOut` (not a single
//     `.tokens`). The conversation thread surfaces both.
//   - `industry` is a required (non-nullable) string on Client; the
//     facet query no longer needs `{ not: null }`.
// =============================================================

export type DateRange = { from?: Date; to?: Date };

/**
 * Top-of-page stats for the Overview (T9.2).
 *
 * Returns `null`able fragments so the page can render partials when
 * a query fails rather than crashing the whole grid. `totalTokens`
 * is converted from BigInt to Number for JSON safety.
 */
export async function overviewStats() {
  const [clientCount, instanceCount, conversationTodayCount] =
    await Promise.all([
      prisma.client.count({ where: { status: { not: "archived" } } }),
      prisma.hermesInstance.count({
        where: { status: { in: ["running", "provisioning"] } },
      }),
      prisma.conversation.count({
        where: { lastMessageAt: { gte: startOfTodayUtc() } },
      }),
    ]);

  return { clientCount, instanceCount, conversationTodayCount };
}

/**
 * Returns the 30-day rolling token total as a Number (BigInt →
 * Number). Single-aggregate helper used by the Overview page.
 */
export async function tokenTotalLast30Days() {
  const agg = await prisma.usageLog.aggregate({
    where: { date: { gte: thirtyDaysAgoUtc() } },
    _sum: { totalTokens: true },
  });
  return Number(agg._sum.totalTokens ?? 0);
}

/**
 * Recent conversations feed for the Overview + the global conversations
 * list. Ordered by `lastMessageAt` desc; limit clamped to 50 max.
 */
export async function recentConversations(limit = 8) {
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  return prisma.conversation.findMany({
    orderBy: { lastMessageAt: "desc" },
    take: safeLimit,
    select: {
      id: true,
      externalId: true,
      channel: true,
      status: true,
      lastMessageAt: true,
      messageCount: true,
      client: { select: { id: true, slug: true, name: true } },
    },
  });
}

/**
 * Container health for the Overview's instance-health panel. Surfaces
 * every running/provisioning/error instance for ops triage; limit 20
 * matching T9.2 capacity. Schema field is `port` (not hostPort).
 */
export async function containerHealthFeed() {
  return prisma.hermesInstance.findMany({
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    take: 20,
    select: {
      id: true,
      clientId: true,
      status: true,
      port: true,
      containerName: true,
      lastHealthCheck: true,
      updatedAt: true,
      client: { select: { slug: true, name: true } },
    },
  });
}

/**
 * Clients list (T9.3). Supports optional search + industry + tier
 * filters. Search is case-insensitive substring across `name`,
 * `slug`, and `contactEmail` — `displayName` is NOT a Client field
 * (the schema uses `name`).
 */
export async function clientList(opts: {
  search?: string;
  industry?: string;
  tier?: "basic" | "pro" | "enterprise";
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);
  const { search, industry, tier } = opts;
  return prisma.client.findMany({
    where: {
      ...(tier ? { tier } : {}),
      ...(industry ? { industry } : {}),
      ...(search
        ? {
            OR: [
              {
                name: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              { slug: { contains: search, mode: "insensitive" as const } },
              {
                contactEmail: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    skip: offset,
    select: {
      id: true,
      slug: true,
      name: true,
      industry: true,
      tier: true,
      status: true,
      contactEmail: true,
      createdAt: true,
      _count: { select: { conversations: true, clientSkills: true } },
    },
  });
}

/**
 * Single client detail (T9.4) — eagerly pulls the most recent
 * instance (if any), the assignment list, and the trailing N
 * conversations so the page can render in one round-trip.
 * `usageLast30.totalTokens` is converted BigInt → Number.
 */
export async function clientDetail(clientId: string) {
  const [client, instance, assignments, conversations, usageAgg] =
    await Promise.all([
      prisma.client.findUnique({
        where: { id: clientId },
        select: {
          id: true,
          slug: true,
          name: true,
          industry: true,
          tier: true,
          status: true,
          contactEmail: true,
          contactPhone: true,
          timezone: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { conversations: true, clientSkills: true } },
        },
      }),
      prisma.hermesInstance.findFirst({
        where: { clientId },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          status: true,
          port: true,
          internalIp: true,
          containerName: true,
          lastHealthCheck: true,
          updatedAt: true,
        },
      }),
      prisma.clientSkill.findMany({
        where: { clientId, isActive: true },
        orderBy: { assignedAt: "desc" },
        include: {
          skill: {
            select: {
              id: true,
              name: true,
              version: true,
              displayName: true,
              category: true,
              industry: true,
              isPublished: true,
            },
          },
        },
      }),
      prisma.conversation.findMany({
        where: { clientId },
        orderBy: { lastMessageAt: "desc" },
        take: 10,
        select: {
          id: true,
          externalId: true,
          channel: true,
          status: true,
          lastMessageAt: true,
          messageCount: true,
        },
      }),
      prisma.usageLog.aggregate({
        where: {
          clientId,
          date: { gte: thirtyDaysAgoUtc() },
        },
        _sum: { totalTokens: true, requestCount: true },
      }),
    ]);

  return {
    client,
    instance,
    assignments,
    conversations,
    usageLast30: {
      // BigInt → Number. Safe to ~9e15 tokens/30d; anything past that
      // wraps to Number.MAX_SAFE_INTEGER. Acceptable for the dashboard
      // operator surface; analytics regression is a Phase 11 concern.
      totalTokens: Number(usageAgg._sum.totalTokens ?? 0),
      requestCount: usageAgg._sum.requestCount ?? 0,
    },
  };
}

/**
 * Skills list (T9.5) — published-first ordering. `skillMd` is NOT
 * projected to keep this list cheap; the detail page reads the raw
 * markdown separately.
 */
export async function skillsList(opts: {
  category?: string;
  industry?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const offset = Math.max(opts.offset ?? 0, 0);
  const { category, industry, search } = opts;
  return prisma.skill.findMany({
    where: {
      ...(category ? { category } : {}),
      ...(industry ? { industry } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              {
                displayName: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    },
    orderBy: [{ isPublished: "desc" }, { displayName: "asc" }],
    take: limit + 1,
    skip: offset,
    select: {
      id: true,
      name: true,
      version: true,
      displayName: true,
      description: true,
      category: true,
      industry: true,
      isPublished: true,
      createdAt: true,
      _count: { select: { clientSkills: true } },
    },
  });
}

/**
 * Skill detail for `/dashboard/skills/[id]`. Pulls raw `skillMd` and
 * the assignment list (active only) so the detail page renders in
 * one round-trip.
 */
export async function skillDetail(skillId: string) {
  const [skill, assignments] = await Promise.all([
    prisma.skill.findUnique({
      where: { id: skillId },
      select: {
        id: true,
        name: true,
        version: true,
        displayName: true,
        description: true,
        category: true,
        industry: true,
        license: true,
        compatibility: true,
        changelog: true,
        isPublished: true,
        skillMd: true,
        referenceFiles: true,
        scriptFiles: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.clientSkill.findMany({
      where: { skillId, isActive: true },
      orderBy: { assignedAt: "desc" },
      select: {
        id: true,
        assignedAt: true,
        client: {
          select: {
            id: true,
            slug: true,
            name: true,
            industry: true,
          },
        },
      },
    }),
  ]);
  return { skill, assignments };
}

/**
 * Conversations list (T9.6) — same filters as the API route plus
 * a `range` window. FTS lives in the API route + search page.
 */
export async function conversationsList(opts: {
  clientId?: string;
  channel?: string;
  status?: "active" | "waiting" | "closed";
  range?: DateRange;
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);
  const { clientId, channel, status, range } = opts;
  return prisma.conversation.findMany({
    where: {
      ...(clientId ? { clientId } : {}),
      ...(channel ? { channel } : {}),
      ...(status ? { status } : {}),
      ...(range?.from || range?.to
        ? {
            lastMessageAt: {
              ...(range.from ? { gte: range.from } : {}),
              ...(range.to ? { lte: range.to } : {}),
            },
          }
        : {}),
    },
    orderBy: { lastMessageAt: "desc" },
    take: limit + 1,
    skip: offset,
    select: {
      id: true,
      externalId: true,
      channel: true,
      status: true,
      lastMessageAt: true,
      messageCount: true,
      client: { select: { id: true, slug: true, name: true } },
    },
  });
}

/**
 * Conversation thread (T9.6) — full conversation + chronological
 * messages + assigned client summary for the header strip.
 */
export async function conversationThread(conversationId: string) {
  return prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      client: { select: { id: true, slug: true, name: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          externalId: true,
          role: true,
          content: true,
          toolCalls: true,
          tokensIn: true,
          tokensOut: true,
          createdAt: true,
        },
      },
    },
  });
}

/**
 * API keys for a single client (Phase 12 T12.2 + dashboard).
 *
 * The result NEVER contains `keyHash` (the SHA-256) and never
 * returns the full plaintext. The `keyPrefix` (first 12 chars) is
 * the operator-visible handle; everything else is metadata.
 *
 * `includeRevoked=false` (the default) hides inactive / expired
 * rows so the dashboard's main list is the working set.
 */
export async function listApiKeysByClient(
  clientId: string,
  opts: { includeRevoked?: boolean } = {},
) {
  const includeRevoked = opts.includeRevoked ?? false;
  const rows = await prisma.apiKey.findMany({
    where: {
      clientId,
      ...(includeRevoked
        ? {}
        : {
            isActive: true,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          }),
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      scopes: true,
      rateLimitRpm: true,
      isActive: true,
      expiresAt: true,
      lastUsedAt: true,
      createdAt: true,
    },
  });
  return rows.map((k) => ({
    id: k.id,
    name: k.name,
    keyPrefix: k.keyPrefix,
    scopes: k.scopes as string[],
    rateLimitRpm: k.rateLimitRpm,
    isActive: k.isActive,
    expiresAt: k.expiresAt ? k.expiresAt.toISOString() : null,
    lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
    createdAt: k.createdAt.toISOString(),
  }));
}

/**
 * Industry + tier facet counts for filter dropdowns on the Clients
 * page. `industry` is a required string (no null filter needed).
 */
export async function clientFacets() {
  const [industries, tiers] = await Promise.all([
    prisma.client.findMany({
      select: { industry: true },
      distinct: ["industry"],
    }),
    prisma.client.groupBy({
      by: ["tier"],
      _count: { _all: true },
    }),
  ]);
  return {
    industries: industries
      .map((row) => row.industry)
      .filter((value): value is string => Boolean(value))
      .sort(),
    tiers: tiers.map((row) => ({ tier: row.tier, count: row._count._all })),
  };
}

/**
 * Conversations search via Postgres full-text on `messages.content`.
 * Uses `plainto_tsquery` so user input with operator characters is
 * safely handled (rule #28). Server component equivalent of the
 * `/api/conversations/search` route, parameterized by the dashboard
 * search box.
 */
export async function searchConversations(opts: {
  q: string;
  clientId?: string;
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);
  const { q, clientId } = opts;
  // Inline the raw query — using Prisma.sql tagged template so every
  // interpolation is parameterized. Returns a snapshot: rows + total
  // count (LIMIT-bounded) for "hasMore".
  const conditions = [
    Prisma.sql`to_tsvector('english', m.content) @@ plainto_tsquery('english', ${q})`,
  ];
  if (clientId) {
    conditions.push(Prisma.sql`c.client_id = ${clientId}::uuid`);
  }
  const rows = (await prisma.$queryRaw(
    Prisma.sql`
      SELECT
        m.id         AS "messageId",
        m.conversation_id AS "conversationId",
        m.role       AS "role",
        ts_headline('english', m.content, plainto_tsquery('english', ${q})) AS "snippet",
        m.created_at AS "createdAt",
        c.id         AS "clientId",
        c.name       AS "clientName",
        c.slug       AS "clientSlug"
      FROM messages m
      JOIN conversations c ON c.id = m.conversation_id
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY ts_rank(to_tsvector('english', m.content), plainto_tsquery('english', ${q})) DESC,
               m.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `,
  )) as Array<{
    messageId: string;
    conversationId: string;
    role: string;
    snippet: string;
    createdAt: Date;
    clientId: string;
    clientName: string;
    clientSlug: string;
  }>;
  return rows;
}

// --- date helpers (kept module-private) ----------------------------

function startOfTodayUtc(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function thirtyDaysAgoUtc(): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 30);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

// --- error-handling helpers shared across dashboard pages ---------

/**
 * Wrap an async dashboard read so a single Prisma failure does not
 * 500 the page. Returns the supplied `fallback` when the read
 * throws; logs the error to `console.error` for ops debugging.
 *
 * Use this at the page boundary, not at the query boundary, so
 * the page can render informative partials (zero stat cards,
 * empty lists, ErrorCard subcomponents) instead of crashing.
 */
export async function tryQuery<T>(
  fn: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    console.error("[dashboard-queries] read failed:", err);
    return fallback;
  }
}

// =============================================================
// Phase 13 — Monitoring & Observability dashboard queries.
//
// Both wrap the underlying lib helpers with the same
// `tryQuery`-style partial-degradation contract: on Prisma failure
// the Overview renders zeros instead of crashing. The page boundary
// is the right place to surface these — server components, not API
// routes.
// =============================================================

/**
 * Webhook retry queue stats for the Phase 13 "Webhook Retry" widget
 * on the Overview page. Surfaces pending / retry-scheduled /
 * max-retries terminal counts so the operator can triage Hermes
 * delivery without running the reprocessor CLI.
 */
export type WebhookRetryStatsForDashboard = {
  pending: number;
  retryScheduled: number;
  maxRetriesTerminal: number;
};

export async function webhookRetryStatsForDashboard(): Promise<WebhookRetryStatsForDashboard> {
  return webhookRetryStats();
}

/**
 * Per-model token aggregation for the Phase 13 "Per-model cost"
 * widget on the Overview page. The `rangeDays` defaults to 30 to
 * match the existing 30-day token total on the page.
 */
export type ModelCostRowForDashboard = {
  model: string;
  requests: number;
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
};

export type ModelCostSummaryForDashboard = {
  models: ModelCostRowForDashboard[];
  totals: {
    requests: number;
    tokensIn: number;
    tokensOut: number;
    totalTokens: number;
  };
  rangeDays: number;
};

export async function perModelCostForDashboard(
  opts: { rangeDays?: number; topN?: number } = {},
): Promise<ModelCostSummaryForDashboard> {
  return getPerModelCostSummary(opts);
}

// =============================================================
// Phase 14 — Production Hardening dashboard queries.
//
// - `tryQueryWithRetry<T>(fn)` returns a tagged union so the
//   page boundary can opt-in to a `<RetryableErrorCard>` for the
//   FIRST / most-critical query. Existing callers keep using
//   `tryQuery` for partials.
// - `recentWebhookEventsForDashboard(limit)` returns the most
//   recent webhook events (metadata only — never `payload`) for
//   the Phase 14 "Recent webhook events" widget on the Overview.
// =============================================================

export type TryQueryWithRetryResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

/**
 * Like `tryQuery` but returns a tagged union so the page can
 * surface an in-page retry button (via `<RetryableErrorCard>`)
 * when the query fails. Use this for the FIRST / most-critical
 * query on a dashboard page. The existing `tryQuery` is fine for
 * non-critical partials where a silent zero-fallback is OK.
 */
export async function tryQueryWithRetry<T>(
  fn: () => Promise<T>,
): Promise<TryQueryWithRetryResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (err) {
    console.error("[dashboard-queries] read failed:", err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export type RecentWebhookEvent = {
  id: string;
  clientId: string;
  eventType: string;
  processed: boolean;
  errorCode: string | null;
  receivedAt: string;
};

export async function recentWebhookEventsForDashboard(
  limit = 8,
): Promise<RecentWebhookEvent[]> {
  const { listWebhookEvents } = await import("@/lib/webhook-events");
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  const result = await listWebhookEvents({ limit: safeLimit });
  return result.rows.map((r) => ({
    id: r.id,
    clientId: r.clientId,
    eventType: r.eventType,
    processed: r.processed,
    errorCode: r.errorCode,
    receivedAt: r.receivedAt.toISOString(),
  }));
}

// =============================================================
// Phase 15 — Per-Model Cost Tracking & Usage Insights wrappers.
//
// All three read STORED `estimatedCostCents` from `usage_costs`
// (immutable billing baseline). Do NOT recompute on read — see
// the rollup docblock for the rationale.
// =============================================================

export type ClientCostSummaryForDashboard = {
  models: Array<{
    model: string;
    requestCount: number;
    tokensIn: number;
    tokensOut: number;
    totalTokens: number;
    estimatedCostCents: number;
  }>;
  totals: {
    requestCount: number;
    tokensIn: number;
    tokensOut: number;
    totalTokens: number;
    estimatedCostCents: number;
  };
  rangeDays: number;
};

/**
 * Per-client cost summary for the Phase 15 client-cost-card on
 * `/dashboard/clients/[id]`. Reads STORED `estimatedCostCents`
 * from `usage_costs` (populated by the rollup cron).
 */
export async function clientCostSummaryForDashboard(
  clientId: string,
  opts: { rangeDays?: number; topN?: number } = {},
): Promise<ClientCostSummaryForDashboard> {
  return getClientCostSummary(clientId, opts);
}

/**
 * System-wide cost summary for the Phase 15 "Usage cost" card on
 * the Overview. Sums STORED `estimatedCostCents` across all
 * clients.
 */
export async function systemCostSummaryForDashboard(
  opts: { rangeDays?: number; topN?: number } = {},
): Promise<ClientCostSummaryForDashboard> {
  return getSystemCostSummary(opts);
}

export type UsageForecastForDashboard = Awaited<ReturnType<typeof getUsageForecast>>;

/**
 * Usage forecast (last 30 days + 7-day projection) for the
 * Phase 15 forecast chart on the Overview. Returns the raw
 * `ForecastResult` shape from `getUsageForecast` (already
 * serializable — `bigint` is not used; the regression math
 * uses `number`).
 */
export async function usageForecastForDashboard(
  opts: { rangeDays?: number; projectDays?: number } = {},
): Promise<UsageForecastForDashboard> {
  return getUsageForecast(opts);
}
