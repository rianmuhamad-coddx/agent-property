import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

// =============================================================
// Usage logging for the API gateway.
//
// usage_logs has `@unique([clientId, date, period])` — exactly one
// row per (client, day, period). Two requests in the same UTC day
// race on first-write; we catch Prisma P2002 and retry as a pure
// update. Phase 11 (T11.1) adds a real aggregation job; for now
// per-request gross tokens are stamped here.
//
// The `modelBreakdown` JSON column is left at its default "{}" —
// Phase 11 will own per-model rollups. Fires-and-forgets the usage
// write so the chat-completion response latency is not coupled to
// the DB logging latency.
// =============================================================

export type UsageTokenCount = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
};

export type LogUsageArgs = {
  clientId: string;
  model: string;
  usage?: UsageTokenCount;
  isStream: boolean;
  isError: boolean;
};

function todayUtc(): Date {
  const now = new Date();
  // Start-of-day UTC. We store as Date in Prisma; @db.Date on the
  // schema means Postgres truncates to a date anyway, but we trim
  // locally to be explicit about bucketing.
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

/**
 * Build a Prisma `{ increment: n }` literal. Prisma 7 does not export
 * the field-update operation type under a stable name across minor
 * versions, so we lean on the literal shape.
 */
function inc(n: number) {
  return { increment: n };
}

/**
 * Idempotent-ish upsert of the day's usage row. Race semantics:
 *   1. Try `upsert` with `create:` and `update:` branches.
 *   2. If `upsert` throws P2002 (two simultaneous first-writes both
 *      tried create), fall through to a findUnique + update retry.
 *   3. Any other Prisma error is logged but swallowed — usage logging
 *      must never fail the user-facing request.
 */
export async function logUsage(args: LogUsageArgs): Promise<void> {
  const date = todayUtc();
  const tokensIn = args.usage?.prompt_tokens ?? 0;
  const tokensOut = args.usage?.completion_tokens ?? 0;
  const totalTokens = args.usage?.total_tokens ?? 0;
  const errorDelta = args.isError ? 1 : 0;

  const doUpsert = () =>
    prisma.usageLog.upsert({
      where: {
        clientId_date_period: {
          clientId: args.clientId,
          date,
          period: "daily",
        },
      },
      create: {
        clientId: args.clientId,
        date,
        period: "daily",
        requestCount: 1,
        tokensIn,
        tokensOut,
        totalTokens,
        errorsTotal: errorDelta,
      },
      update: {
        requestCount: inc(1),
        tokensIn: inc(tokensIn),
        tokensOut: inc(tokensOut),
        totalTokens: inc(totalTokens),
        ...(errorDelta ? { errorsTotal: inc(1) } : {}),
      },
    });

  try {
    await doUpsert();
  } catch (err) {
    if (
      !(err instanceof Prisma.PrismaClientKnownRequestError) ||
      err.code !== "P2002"
    ) {
      console.error("logUsage: non-race error", err);
      return; // never bubble — usage accounting is best-effort
    }
    // Race on the unique key — fall through to read-then-update.
  }

  try {
    const existing = await prisma.usageLog.findUnique({
      where: {
        clientId_date_period: {
          clientId: args.clientId,
          date,
          period: "daily",
        },
      },
    });
    if (!existing) {
      // Truly lost the race — the other worker's create() must commit
      // soon. Re-issue upsert; if it still doesn't work, drop this log.
      await doUpsert().catch((e) =>
        console.error("logUsage: post-race upsert failed", e),
      );
      return;
    }
    await prisma.usageLog.update({
      where: { id: existing.id },
      data: {
        requestCount: inc(1),
        tokensIn: inc(tokensIn),
        tokensOut: inc(tokensOut),
        totalTokens: inc(totalTokens),
        ...(errorDelta ? { errorsTotal: inc(1) } : {}),
      },
    });
  } catch (err) {
    console.error("logUsage: post-race fallback failed", err);
    return;
  }

  // Phase 13 — update the per-model breakdown JSONB atomically. We
  // do this AFTER the row exists (upsert or race-fallback) so the
  // UPDATE has a target. The `jsonb_set` is atomic at the row level;
  // a concurrent call for the same (client, date, model) will block
  // on the row lock then apply its increment on top, so the
  // per-model totals stay correct under contention.
  // We do NOT use a JS-level read-modify-write — that would lose
  // updates under concurrent chat-completion requests for the same
  // client. Postgres' `jsonb_set` + `||` (jsonb concatenation) is
  // atomic at the row level.
  try {
    await prisma.$executeRaw(Prisma.sql`
      UPDATE usage_logs
      SET model_breakdown = jsonb_set(
        COALESCE(model_breakdown, '{}'::jsonb),
        ARRAY[${args.model}::text],
        COALESCE(model_breakdown->${args.model}, '{}'::jsonb)
          || jsonb_build_object(
            'requests',
              COALESCE((model_breakdown->${args.model}->>'requests')::int, 0) + 1,
            'tokensIn',
              COALESCE((model_breakdown->${args.model}->>'tokensIn')::int, 0) + ${tokensIn}::int,
            'tokensOut',
              COALESCE((model_breakdown->${args.model}->>'tokensOut')::int, 0) + ${tokensOut}::int,
            'totalTokens',
              COALESCE((model_breakdown->${args.model}->>'totalTokens')::int, 0) + ${totalTokens}::int
          ),
        true
      )
      WHERE client_id = ${args.clientId}::uuid
        AND date = ${date}::date
        AND period = 'daily'
    `);
  } catch (err) {
    // The breakdown is informational (powers the Phase 13 dashboard
    // widget); a failure here must not break the response path.
    console.error("logUsage: model_breakdown update failed", err);
  }
}
