import { NextRequest, NextResponse } from "next/server";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import { listConversationsQuerySchema } from "@/lib/validation/conversations";

// =============================================================
// GET /api/conversations  (T7.1)
//
// Dashboard list of conversations with filter + sort + pagination.
// All filters are optional; absence means "all".
//
// Auth: `requireSession()` (rule #6 — dashboard routes do NOT use
// the Bearer pipeline).
//
// Pagination: we `take(limit + 1)` so we can detect `hasMore` without
// a separate COUNT(*) query (cheaper on a chat-log table at scale).
// =============================================================

export async function GET(request: NextRequest) {
  await requireSession();

  const parsed = listConversationsQuerySchema.safeParse(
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
  const {
    clientId,
    channel,
    status,
    fromDate,
    toDate,
    sortBy,
    sortDir,
    limit,
    offset,
  } = parsed.data;

  // Explicit `orderBy` rather than `{ [sortBy]: sortDir }` — Prisma's
  // strict input types can be tightened in minor versions to reject
  // dynamic-key indexing, so an exhaustive if/else is bulletproof.
  const orderBy:
    | { lastMessageAt: "asc" | "desc" }
    | { firstMessageAt: "asc" | "desc" }
    | { createdAt: "asc" | "desc" } =
    sortBy === "createdAt"
      ? { createdAt: sortDir }
      : sortBy === "firstMessageAt"
        ? { firstMessageAt: sortDir }
        : { lastMessageAt: sortDir };

  const conversations = await prisma.conversation.findMany({
    where: {
      ...(clientId ? { clientId } : {}),
      ...(channel ? { channel } : {}),
      ...(status ? { status } : {}),
      ...(fromDate || toDate
        ? {
            lastMessageAt: {
              ...(fromDate ? { gte: new Date(fromDate) } : {}),
              ...(toDate ? { lte: new Date(toDate) } : {}),
            },
          }
        : {}),
    },
    orderBy,
    take: limit + 1,
    skip: offset,
    select: {
      id: true,
      clientId: true,
      externalId: true,
      channel: true,
      endUserId: true,
      endUserName: true,
      status: true,
      messageCount: true,
      firstMessageAt: true,
      lastMessageAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  const hasMore = conversations.length > limit;
  const result = hasMore ? conversations.slice(0, limit) : conversations;

  return NextResponse.json({
    conversations: result,
    pagination: { limit, offset, hasMore, sortBy, sortDir },
  });
}
