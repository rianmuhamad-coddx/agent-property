import { NextRequest, NextResponse } from "next/server";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import { listClientCosts } from "@/lib/usage-cost-aggregations";
import { clientCostsQuerySchema } from "@/lib/validation/costs";

// =============================================================
// GET /api/clients/[id]/costs  (Phase 15)
//
// Per-client per-model cost breakdown. Reads STORED cost from
// `usage_costs.estimatedCostCents` (immutable billing baseline
// — never recompute on read). The rollup cron populates this
// column from `MODEL_COSTS` at rollup time, so historical rows
// keep the rate-at-the-time even after model rates change.
//
// Filters: from, to, model (optional), limit, offset.
// Auth: requireSession() — any authenticated user, no admin gate.
//       (Cost is revenue-adjacent but already visible via
//       clientDetail + tokenTotalLast30Days in the dashboard.)
//
// Pagination: limit+1 / hasMore trick (AGENTS.md rule #27).
// =============================================================

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  await requireSession();

  const { id } = await params;
  // Validate the path param as a UUID. This is a soft check — we
  // also rely on the prisma where clause to filter by the
  // specific clientId, so an invalid UUID just returns 0 rows.
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json(
      { error: "Invalid client id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  const parsed = clientCostsQuerySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid query",
        code: "VALIDATION",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  // Verify the client exists — return 404 if not, so a stale UI
  // doesn't render an empty table. (The where clause in the
  // aggregation already filters by clientId, but a 404 is more
  // informative for the API consumer.)
  const client = await prisma.client.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!client) {
    return NextResponse.json(
      { error: "Client not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  const result = await listClientCosts(id, parsed.data);

  return NextResponse.json({
    clientId: id,
    costs: result.rows.map((r) => ({
      id: r.id,
      model: r.model,
      requestCount: r.requestCount,
      tokensIn: Number(r.tokensIn),
      tokensOut: Number(r.tokensOut),
      totalTokens: Number(r.totalTokens),
      // STORED baseline. Do NOT recompute from rate × tokens.
      estimatedCostCents: r.estimatedCostCents,
      date: r.date.toISOString().slice(0, 10),
    })),
    pagination: result.pagination,
  });
}
