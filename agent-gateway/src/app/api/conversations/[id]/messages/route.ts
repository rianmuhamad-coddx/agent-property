import { NextRequest, NextResponse } from "next/server";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import {
  conversationIdParam,
  listMessagesQuerySchema,
} from "@/lib/validation/conversations";

// =============================================================
// GET /api/conversations/[id]/messages  (T7.3)
//
// Paginated message list scoped to one Conversation. Used by the
// dashboard's infinite-scroll viewer; the detail endpoint returns
// all messages inline, this one returns chunks.
//
// Auth: `requireSession()`.
// =============================================================

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsedId = conversationIdParam.safeParse({ id });
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  const parsedQuery = listMessagesQuerySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  if (!parsedQuery.success) {
    return NextResponse.json(
      {
        error: "Invalid query",
        code: "VALIDATION",
        details: parsedQuery.error.flatten(),
      },
      { status: 400 },
    );
  }
  const { limit, offset, order } = parsedQuery.data;

  // Verify the conversation exists before paging messages — gives
  // the dashboard a clean 404 instead of an empty page.
  const conversation = await prisma.conversation.findUnique({
    where: { id: parsedId.data.id },
    select: { id: true },
  });
  if (!conversation) {
    return NextResponse.json(
      { error: "Conversation not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  const messages = await prisma.message.findMany({
    where: { conversationId: parsedId.data.id },
    orderBy: { createdAt: order },
    take: limit + 1,
    skip: offset,
    select: {
      id: true,
      externalId: true,
      role: true,
      content: true,
      contentType: true,
      toolCalls: true,
      tokensIn: true,
      tokensOut: true,
      model: true,
      latencyMs: true,
      error: true,
      createdAt: true,
    },
  });

  const hasMore = messages.length > limit;
  const result = hasMore ? messages.slice(0, limit) : messages;

  return NextResponse.json({
    messages: result,
    pagination: { limit, offset, hasMore, order },
  });
}
