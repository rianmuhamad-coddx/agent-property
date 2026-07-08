import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { requireSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/db";
import { searchConversationsQuerySchema } from "@/lib/validation/conversations";

// =============================================================
// GET /api/conversations/search  (T7.4 + Phase 11)
//
// Full-text search across Message.content.
//
// Phase 11: when `messages.content_tsv` exists (after running
//   `npm run db:apply-search-index`),
// the search uses an indexed GIN scan; otherwise it falls back to
// inline `to_tsvector` evaluation. The column-existence probe is
// cached in-process with a 5 s TTL so we don't spam
// information_schema on every keystroke.
//
// `plainto_tsquery` is used over `to_tsquery` so operator
// characters in the input are ignored instead of throwing (rule #28).
// =============================================================

// --- column probe cache -------------------------------------------
//
// Cheap probe; the result is cached for 5 s so a typing user doesn't
// fire ~one schema lookup per character. The Phase 11 GENERATED
// column is added by `prisma/sql/tsvector.sql`; if it doesn't exist
// yet (e.g. dev DB before `db:apply-search-index`) we fall back.
let columnExistsCache: { value: boolean; expiresAt: number } | null = null;
const COLUMN_PROBE_TTL_MS = 5_000;

async function hasContentTsvColumn(): Promise<boolean> {
  const now = Date.now();
  if (columnExistsCache && columnExistsCache.expiresAt > now) {
    return columnExistsCache.value;
  }
  const rows = await prisma.$queryRaw<Array<{ count: bigint }>>(
    Prisma.sql`SELECT COUNT(*)::bigint AS count
              FROM information_schema.columns
              WHERE table_schema = current_schema()
                AND table_name = 'messages'
                AND column_name = 'content_tsv'`,
  );
  const exists = Number(rows[0]?.count ?? 0) > 0;
  columnExistsCache = { value: exists, expiresAt: now + COLUMN_PROBE_TTL_MS };
  return exists;
}

type MessageSearchRow = {
  messageId: string;
  messageCreatedAt: Date;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  contentType: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  model: string | null;
  conversationId: string;
  conversationChannel: string;
  conversationExternalId: string | null;
  conversationStatus: "active" | "waiting" | "closed";
  clientId: string;
};

export async function GET(request: NextRequest) {
  await requireSession();

  const parsed = searchConversationsQuerySchema.safeParse(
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
  const { q, clientId, limit, offset } = parsed.data;

  const indexed = await hasContentTsvColumn();

  // Build the WHERE clause incrementally. `Prisma.join` produces
  // "cond1 AND cond2 …" which writes parameterised values; the FTS
  // predicate is the same shape — only the indexed-vs-inline form
  // flips based on the probe result.
  const matchExpr = indexed
    ? Prisma.sql`m.content_tsv @@ plainto_tsquery('english', ${q})`
    : Prisma.sql`to_tsvector('english', m.content) @@ plainto_tsquery('english', ${q})`;

  const conditions: Prisma.Sql[] = [matchExpr];
  if (clientId) {
    conditions.push(Prisma.sql`c.client_id = ${clientId}`);
  }
  const whereClause = Prisma.join(conditions, " AND ");

  const rankExpr = indexed
    ? Prisma.sql`ts_rank(m.content_tsv, plainto_tsquery('english', ${q}))`
    : Prisma.sql`ts_rank(to_tsvector('english', m.content), plainto_tsquery('english', ${q}))`;

  const sqlQuery = Prisma.sql`
    SELECT
      m.id          AS "messageId",
      m.created_at  AS "messageCreatedAt",
      m.role        AS "role",
      m.content     AS "content",
      m.content_type AS "contentType",
      m.tokens_in   AS "tokensIn",
      m.tokens_out  AS "tokensOut",
      m.model       AS "model",
      c.id          AS "conversationId",
      c.channel     AS "conversationChannel",
      c.external_id AS "conversationExternalId",
      c.status      AS "conversationStatus",
      c.client_id   AS "clientId"
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE ${whereClause}
    ORDER BY ${rankExpr} DESC,
             m.created_at DESC
    LIMIT ${limit}
    OFFSET ${offset}
  `;

  const rows = (await prisma.$queryRaw(sqlQuery)) as MessageSearchRow[];

  return NextResponse.json({
    results: rows,
    query: q,
    pagination: { limit, offset, returned: rows.length },
    // `indexed` so dashboard debug surfaces show whether the
    // migration ran. Strip in production if you don't want this exposed.
    _meta: { ftsIndexed: indexed },
  });
}
