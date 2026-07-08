import { z } from "zod";

// =============================================================
// Hermes webhook envelope schema (Phase 6).
//
// Hermes (per ARCHITECTURE.md §3.2.3) signs + POSTs an envelope to
// `/api/webhooks/hermes`. The gateway verifies HMAC, stores the raw
// payload in `webhook_events`, and dispatches to per-event-type
// processors that upsert into `conversations` / `messages`.
//
// Identity resolution: the envelope's `clientId` is the kebab-case
// `Client.slug` we wrote during Phase 4 (config.yaml →
// CONTAINER_CLIENT_SLUG env var). The gateway looks up the matching
// `Client.id` — never hardcoded.
//
// Event types (T6.1):
//   - message.received  : end-user → Hermes. `conversation` + `message`
//                          sub-blocks required. role defaults to 'user'.
//   - message.sent      : Hermes agent → user. Same shape, role defaults
//                          to 'assistant'.
//   - tool.called       : Hermes invoked an MCP tool. `toolCall` sub-block
//                          required. Upserts Message.toolCalls JSON.
//   - error.occurred    : Hermes-side failure. `error` sub-block required.
//                          Optionally closes the matching Conversation.
//
// All sub-block fields are lenient (optional) so we accept the bulk of
// Hermes's payload variance without silently losing the raw event.
// =============================================================

const id = (max: number) => z.string().trim().min(1, "required").max(max);

/**
 * Conversation is the parent record we'll upsert against. `externalId`
 * is the unique per-(client, external channel) id Hermes uses; combined
 * with `clientId` it gives the dedupe key (`@@unique([clientId, externalId])`).
 */
const conversationEnvelopeSchema = z.object({
  externalId: id(255),
  channel: id(50),
  endUserId: z.string().max(255).optional(),
  endUserName: z.string().max(255).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Message sub-block. `externalId` is Hermes's id for this message;
 * combined with `conversationId` it gives the dedupe key
 * (`@@unique([conversationId, externalId])`). Content max is 1 MB to
 * support voice / image-message variants; raise if needed.
 */
const messageEnvelopeSchema = z.object({
  externalId: id(255),
  content: z.string().min(1).max(1_000_000),
  role: z.enum(["user", "assistant", "system"]).optional(),
  contentType: z.string().max(50).optional(),
  tokensIn: z.number().int().nonnegative().optional(),
  tokensOut: z.number().int().nonnegative().optional(),
  model: z.string().max(100).optional(),
  latencyMs: z.number().int().nonnegative().optional(),
  error: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Tool-call sub-block. `messageExternalId` is a foreign-key lookup to
 * the parent Message (we don't have a numeric id; resolve via the
 * composite unique). The processor appends to `Message.toolCalls`.
 */
const toolCallEnvelopeSchema = z.object({
  externalId: id(255),
  messageExternalId: id(255),
  name: id(100),
  arguments: z.record(z.string(), z.unknown()).optional(),
  result: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Error sub-block. Hermes-side failure; we keep the raw event in
 * `webhook_events` regardless, close the linked Conversation if any.
 */
const errorEnvelopeSchema = z.object({
  code: id(100),
  message: z.string().min(1).max(1000),
  fatal: z.boolean().optional(),
});

export const webhookEnvelopeSchema = z.object({
  /**
   * Kebab-case `Client.slug` (Phase 4: `CONTAINER_CLIENT_SLUG`).
   * The route resolves this to the canonical `Client.id` for FK writes.
   */
  clientId: z
    .string()
    .trim()
    .min(1, "clientId required")
    .max(100, "clientId too long"),
  /**
   * Hermes's idempotency hint — Phase 11's reprocessor will dedupe by
   * (clientId, eventId). For Phase 6 we record but don't enforce yet.
   */
  eventId: id(255),
  eventType: z.enum([
    "message.received",
    "message.sent",
    "tool.called",
    "error.occurred",
  ]),
  /** ISO 8601 — observed at envelope creation time on the Hermes side. */
  timestamp: z.string().datetime().optional(),
  /**
   * Optional instance identifier (HermesInstance.containerName, which
   * Phase 4 wrote as `hermes-{slug}-{shortId}`). Linked to
   * `webhook_events.instance_id` when present.
   */
  instance: z.string().max(255).optional(),

  conversation: conversationEnvelopeSchema.optional(),
  message: messageEnvelopeSchema.optional(),
  toolCall: toolCallEnvelopeSchema.optional(),
  error: errorEnvelopeSchema.optional(),
});

export type WebhookEnvelope = z.infer<typeof webhookEnvelopeSchema>;

// =============================================================
// Per-event-type sub-schemas — narrower contracts the processor
// uses. Each is built from the envelope sub-blocks and a guard:
// the relevant sub-block must be present.
// =============================================================

export const messageEnvelopeRequiredSchema = z.object({
  clientId: webhookEnvelopeSchema.shape.clientId,
  eventId: webhookEnvelopeSchema.shape.eventId,
  eventType: z.enum(["message.received", "message.sent"]),
  timestamp: webhookEnvelopeSchema.shape.timestamp,
  instance: webhookEnvelopeSchema.shape.instance,
  conversation: conversationEnvelopeSchema,
  message: messageEnvelopeSchema,
});

export const toolCallEnvelopeRequiredSchema = z.object({
  clientId: webhookEnvelopeSchema.shape.clientId,
  eventId: webhookEnvelopeSchema.shape.eventId,
  eventType: z.literal("tool.called"),
  timestamp: webhookEnvelopeSchema.shape.timestamp,
  instance: webhookEnvelopeSchema.shape.instance,
  conversation: conversationEnvelopeSchema,
  toolCall: toolCallEnvelopeSchema,
});

export const errorEnvelopeRequiredSchema = z.object({
  clientId: webhookEnvelopeSchema.shape.clientId,
  eventId: webhookEnvelopeSchema.shape.eventId,
  eventType: z.literal("error.occurred"),
  timestamp: webhookEnvelopeSchema.shape.timestamp,
  instance: webhookEnvelopeSchema.shape.instance,
  conversation: conversationEnvelopeSchema.optional(),
  error: errorEnvelopeSchema,
});

export type MessageEnvelopeRequired = z.infer<typeof messageEnvelopeRequiredSchema>;
export type ToolCallEnvelopeRequired = z.infer<typeof toolCallEnvelopeRequiredSchema>;
export type ErrorEnvelopeRequired = z.infer<typeof errorEnvelopeRequiredSchema>;
