import { NextRequest, NextResponse } from "next/server";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import { conversationIdParam } from "@/lib/validation/conversations";

// =============================================================
// GET /api/conversations/[id]  (T7.2)
//
// Dashboard detail: full conversation + every Message in
// chronological order + Client summary. No pagination — the
// conversational UI loads the full timeline up-front and
// stream-renders new Messages as webhooks arrive (Phase 11).
//
// Auth: `requireSession()`.
// =============================================================

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requireSession();

  const { id } = await params;
  const parsed = conversationIdParam.safeParse({ id });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid id", code: "VALIDATION" },
      { status: 400 },
    );
  }

  const conversation = await prisma.conversation.findUnique({
    where: { id: parsed.data.id },
    include: {
      client: { select: { id: true, slug: true, name: true, tier: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          externalId: true,
          role: true,
          content: true,
          contentType: true,
          toolCalls: true,
          toolResults: true,
          tokensIn: true,
          tokensOut: true,
          model: true,
          latencyMs: true,
          error: true,
          metadata: true,
          createdAt: true,
        },
      },
    },
  });

  if (!conversation) {
    return NextResponse.json(
      { error: "Conversation not found", code: "NOT_FOUND" },
      { status: 404 },
    );
  }

  return NextResponse.json(conversation);
}
