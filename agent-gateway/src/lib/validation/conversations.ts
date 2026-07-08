import { z } from "zod";

// =============================================================
// Zod schemas for /api/conversations[/*]  (Phase 7)
//
// All four endpoints in Phase 7 are dashboard reads — `requireSession()`
// is the only auth surface (rule #6). We never hit Conversation/Message
// without Zod first.
// =============================================================

/** UUID path-parameter schema — Conversations and Messages use Prisma UUIDs. */
export const conversationIdParam = z.object({
  id: z.string().uuid({ message: "id must be a valid UUID" }),
});

/**
 * Status enum mirror — `ConversationStatus` from SCHEMA.md
 * (`active | waiting | closed`). Phase 6's `processErrorOccurred`
 * closes a conversation by setting this to `closed`.
 */
export const conversationStatusEnum = z.enum(["active", "waiting", "closed"]);

/**
 * GET /api/conversations query — list with filters + pagination +
 * sort. Datetime filters are applied to `lastMessageAt` (column that
 * the webhook processor maintains on every message event).
 */
export const listConversationsQuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  channel: z.string().trim().min(1).max(50).optional(),
  status: conversationStatusEnum.optional(),
  /** ISO 8601 datetime; applied as `lastMessageAt >= fromDate`. */
  fromDate: z.string().datetime({ message: "fromDate must be ISO 8601" }).optional(),
  /** ISO 8601 datetime; applied as `lastMessageAt <= toDate`. */
  toDate: z.string().datetime({ message: "toDate must be ISO 8601" }).optional(),
  sortBy: z
    .enum(["lastMessageAt", "firstMessageAt", "createdAt"])
    .default("lastMessageAt"),
  sortDir: z.enum(["asc", "desc"]).default("desc"),
  /**
   * Pagination. limit capped at 100 to avoid accidentally loading
   * the whole table on a slow dashboard mount. offset capped at 10k
   * to discourage deep-pagination UI; consumers should narrow via
   * filters or paginate by `createdAt`.
   */
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

/**
 * GET /api/conversations/[id]/messages query — paginated message
 * list. Order is by `createdAt` ascending so the chat reads top-to-
 * bottom in chronological order (the natural direction for a chat
 * UI); caller can flip via `order=desc` for a reverse scroll.
 */
export const listMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
  order: z.enum(["asc", "desc"]).default("asc"),
});

/**
 * GET /api/conversations/search query — Postgres full-text via
 * `to_tsvector('english', Message.content) @@ plainto_tsquery('english', q)`.
 * `plainto_tsquery` is the safe form: it ignores operator characters
 * so a `q` of `foo & bar` doesn't blow up on a malformed query.
 */
export const searchConversationsQuerySchema = z.object({
  q: z.string().trim().min(1, "q cannot be empty").max(200, "q too long"),
  /** Optional filter to limit search to a single client. */
  clientId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(1_000).default(0),
});
