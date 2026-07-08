import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { webhookEventsTotal } from "@/lib/metrics";
import {
  errorEnvelopeRequiredSchema,
  messageEnvelopeRequiredSchema,
  toolCallEnvelopeRequiredSchema,
  webhookEnvelopeSchema,
  type WebhookEnvelope,
  type MessageEnvelopeRequired,
  type ToolCallEnvelopeRequired,
  type ErrorEnvelopeRequired,
} from "@/lib/validation/webhook";

// =============================================================
// HMAC verification (Phase 0) + extended processing (Phase 6).
//
// Hermes signs the raw POST body; we re-compute and compare in
// constant time. The signature header defaults to `X-Signature` and
// is configurable via `WEBHOOK_SIGNATURE_HEADER` env var. The route
// is `src/app/api/webhooks/hermes/route.ts` — see that file for the
// orchestration of (verify → store → dispatch).
// =============================================================

export function verifyHmacSignature(
  rawBody: string,
  signature: string,
  secret: string,
): boolean {
  if (!signature) return false;

  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");

  // timingSafeEqual throws if the buffers are different lengths; we
  // catch and return false to avoid leaking length info via exceptions.
  try {
    return timingSafeEqual(
      Buffer.from(expected, "hex"),
      Buffer.from(signature, "hex"),
    );
  } catch {
    return false;
  }
}

// =============================================================
// Process outcome — typed result so the route handler can branch
// without exceptions (AGENTS.md error-handling standard).
//
// Phase 11 added the `max_retries_exceeded` and `queued_for_retry`
// reasons to surface the reprocessor path.
// =============================================================

export type ProcessOutcome =
  | { status: "processed"; webhookEventId: string }
  | { status: "duplicate"; webhookEventId: string }
  | {
      status: "rejected";
      reason:
        | "event_not_found"
        | "invalid_signature"
        | "invalid_envelope"
        | "parse_error"
        | "processor_failed"
        | "max_retries_exceeded"
        | "queued_for_retry";
      webhookEventId?: string;
      attempts?: number;
    };

// =============================================================
// Phase 11 retry policy. The reprocessor polls `processed=false`
// rows whose `nextRetryAt <= now`. Backend bump cadence:
//   attempt 1 → +5s
//   attempt 2 → +10s
//   attempt 3 → +20s
//   ...
//   capped at 1h (60 minutes) per attempt.
// After MAX_ATTEMPTS failures the row is marked processed=true with
// errorCode=MAX_RETRIES_EXCEEDED so the operator sees it on the
// dashboard without it looping forever.
// =============================================================
export const MAX_WEBHOOK_ATTEMPTS = 10;
const MAX_BACKOFF_MS = 60 * 60 * 1000;

function backoffMsFor(attempt: number): number {
  if (!Number.isFinite(attempt) || attempt < 1) {
    // Defense-in-depth: the dispatcher always passes nextAttempts >= 1,
    // but a future caller might not. Without this guard,
    // Math.pow(2, -1) = 0.5 would yield an unintended 2.5s slot.
    throw new Error(`backoffMsFor: attempt must be a positive integer, got ${attempt}`);
  }
  // 2^(attempt-1) * 5s, clamped to MAX_BACKOFF_MS.
  const exp = Math.min(attempt - 1, 20); // safety cap on the 2^ exponent
  return Math.min(Math.pow(2, exp) * 5_000, MAX_BACKOFF_MS);
}

/**
 * After a CAS-miss on `updateMany` (count === 0), re-fetch the row
 * to distinguish two distinct states:
 *   - row deleted (e.g. retention sweep) → `event_not_found` (the
 *     operator should NOT see a "duplicate" for a row that no
 *     longer exists; the audit log would be misleading).
 *   - row raced by another worker → `duplicate` (a real
 *     no-op-due-to-deduplication outcome).
 *
 * Cost is one indexed findUnique on a hot row; worth doing for
 * accuracy of the process-outcome audit trail.
 */
async function classifyCasMiss(
  rowId: string,
): Promise<{ status: "duplicate" } | { status: "rejected"; reason: "event_not_found" }> {
  const row = await prisma.webhookEvent.findUnique({ where: { id: rowId } });
  if (!row) return { status: "rejected", reason: "event_not_found" };
  return { status: "duplicate" };
}

function payloadFingerprint(payload: unknown): string {
  return createHash("sha256")
    .update(typeof payload === "string" ? payload : JSON.stringify(payload))
    .digest("hex")
    .slice(0, 32);
}

export async function storeWebhookEvent(args: {
  clientId: string;
  instanceId: string | null;
  rawBody: string;
  envelope: WebhookEnvelope;
  signatureValid: boolean;
}): Promise<{ webhookEventId: string }> {
  // Side-effect: log a fingerprint for traceability. Phase 11 de-dup
  // is at the envelope + payload level via the reprocessor's
  // idempotent dispatch (AGENTS.md rule #60).
  const fingerprint = `${args.clientId}|${args.envelope.eventType}|${args.envelope.eventId}|${payloadFingerprint(args.rawBody)}`;
  if (process.env.NODE_ENV === "development") {
    console.debug(`webhook fingerprint=${fingerprint}`);
  }

  const row = await prisma.webhookEvent.create({
    data: {
      clientId: args.clientId,
      instanceId: args.instanceId,
      eventType: args.envelope.eventType,
      payload: args.rawBody as unknown as Prisma.InputJsonValue,
      signatureValid: args.signatureValid,
      processed: false,
    },
  });

  return { webhookEventId: row.id };
}

// =============================================================
// dispatchWebhookEvent — re-entrant dispatcher used by both the
// initial webhook ingest (synchronous-ish from the route) AND the
// Phase 11 reprocessor (`processPendingWebhooks` from
// `@/lib/reprocess-webhooks`). Idempotency:
//   - processed=true → short-circuit as `duplicate`.
//   - signatureValid=false → terminal reject (no retry).
//   - envelope parse failure → terminal reject with
//     errorCode=INVALID_ENVELOPE.
//   - processor throws → transient: bump attempts + schedule
//     nextRetryAt; if attempts >= MAX_WEBHOOK_ATTEMPTS mark
//     processed=true with errorCode=MAX_RETRIES_EXCEEDED.
// =============================================================

/**
 * Phase 13 — increment the `webhook_events_total` Prometheus counter.
 * Pure side-effect helper so the call sites stay readable. The
 * `event_type` label is "unknown" for the pre-parse rejection paths
 * (signature invalid, envelope invalid, parse error, event not
 * found) where we don't yet know what the row was carrying.
 */
function recordWebhookMetric(
  eventType: string | undefined,
  outcome:
    | "processed"
    | "duplicate"
    | "queued_for_retry"
    | "max_retries_exceeded"
    | "invalid_signature"
    | "invalid_envelope"
    | "event_not_found"
    | "processor_failed",
): void {
  webhookEventsTotal.inc({
    event_type: eventType ?? "unknown",
    outcome,
  });
}

export async function dispatchWebhookEvent(
  webhookEventId: string,
): Promise<ProcessOutcome> {
  const row = await prisma.webhookEvent.findUnique({
    where: { id: webhookEventId },
  });
  if (!row) {
    recordWebhookMetric(undefined, "event_not_found");
    return { status: "rejected", reason: "event_not_found" };
  }
  if (row.processed) {
    recordWebhookMetric(row.eventType, "duplicate");
    return { status: "duplicate", webhookEventId: row.id };
  }
  if (row.signatureValid === false) {
    const touched = await prisma.webhookEvent.updateMany({
      where: { id: row.id, processed: false },
      data: { processed: true, errorCode: "INVALID_SIGNATURE", nextRetryAt: null },
    });
    if (touched.count === 0) {
      const miss = await classifyCasMiss(row.id);
      if (miss.status === "duplicate") {
        recordWebhookMetric(row.eventType, "duplicate");
        return { status: "duplicate", webhookEventId: row.id };
      }
      recordWebhookMetric(row.eventType, "event_not_found");
      return miss;
    }
    recordWebhookMetric(row.eventType, "invalid_signature");
    return {
      status: "rejected",
      reason: "invalid_signature",
      webhookEventId: row.id,
    };
  }

  let envelope: WebhookEnvelope;
  try {
    const parsed = webhookEnvelopeSchema.safeParse(row.payload);
    if (!parsed.success) {
      logger.error(
        "dispatchWebhookEvent: invalid envelope on stored row",
        { webhookEventId: row.id, details: parsed.error.flatten() },
      );
      const touched = await prisma.webhookEvent.updateMany({
        where: { id: row.id, processed: false },
        data: { processed: true, errorCode: "INVALID_ENVELOPE", nextRetryAt: null },
      });
      if (touched.count === 0) {
        const miss = await classifyCasMiss(row.id);
        if (miss.status === "duplicate") {
          recordWebhookMetric(row.eventType, "duplicate");
          return { status: "duplicate", webhookEventId: row.id };
        }
        recordWebhookMetric(row.eventType, "event_not_found");
        return miss;
      }
      recordWebhookMetric(row.eventType, "invalid_envelope");
      return {
        status: "rejected",
        reason: "invalid_envelope",
        webhookEventId: row.id,
      };
    }
    envelope = parsed.data;
  } catch (err) {
    logger.error("dispatchWebhookEvent: parse error", { webhookEventId: row.id, err: String(err) });
    recordWebhookMetric(row.eventType, "processor_failed");
    return {
      status: "rejected",
      reason: "parse_error",
      webhookEventId: row.id,
    };
  }

  try {
    await dispatchByType(row.clientId, envelope);
    // Compare-and-set: only flip if the row is still unprocessed. If
    // a parallel reprocessor worker raced ahead and already marked
    // it processed (or bumped attempts), the count will be 0 and we
    // bail without clobbering their update.
    const touched = await prisma.webhookEvent.updateMany({
      where: { id: row.id, processed: false },
      data: { processed: true, errorCode: null, nextRetryAt: null },
    });
    if (touched.count === 0) {
      const miss = await classifyCasMiss(row.id);
      if (miss.status === "duplicate") {
        recordWebhookMetric(envelope.eventType, "duplicate");
        return { status: "duplicate", webhookEventId: row.id };
      }
      recordWebhookMetric(envelope.eventType, "event_not_found");
      return miss;
    }
    recordWebhookMetric(envelope.eventType, "processed");
    return { status: "processed", webhookEventId: row.id };
  } catch (err) {
    const previousAttempts = row.attempts ?? 0;
    const nextAttempts = previousAttempts + 1;

    // Terminal — give up after the configured cap.
    if (nextAttempts >= MAX_WEBHOOK_ATTEMPTS) {
      logger.error(
        `dispatchWebhookEvent: ${envelope.eventType} gave up after ${nextAttempts} attempts`,
        { webhookEventId: row.id, err: String(err) },
      );
      const touched = await prisma.webhookEvent.updateMany({
        where: {
          id: row.id,
          processed: false,
          attempts: previousAttempts,
        },
        data: {
          processed: true,
          attempts: nextAttempts,
          nextRetryAt: null,
          errorCode: "MAX_RETRIES_EXCEEDED",
        },
      });
      if (touched.count === 0) {
        // Another worker already advanced this row — leave whatever
        // they wrote in place. classifyCasMiss distinguishes a row
        // raced (duplicate) from a row deleted (event_not_found) so
        // the audit log doesn't lie.
        const miss = await classifyCasMiss(row.id);
        if (miss.status === "duplicate") {
          recordWebhookMetric(envelope.eventType, "duplicate");
          return { status: "duplicate", webhookEventId: row.id };
        }
        recordWebhookMetric(envelope.eventType, "event_not_found");
        return miss;
      }
      recordWebhookMetric(envelope.eventType, "max_retries_exceeded");
      return {
        status: "rejected",
        reason: "max_retries_exceeded",
        webhookEventId: row.id,
        attempts: nextAttempts,
      };
    }

    // Transient — schedule the next attempt with CAS so two
    // concurrent reprocessor workers can't under-count attempts or
    // back-date `nextRetryAt`.
    const nextRetryAt = new Date(Date.now() + backoffMsFor(nextAttempts));
    const touched = await prisma.webhookEvent.updateMany({
      where: {
        id: row.id,
        processed: false,
        attempts: previousAttempts,
      },
      data: {
        processed: false,
        attempts: nextAttempts,
        nextRetryAt,
        errorCode: null,
      },
    });
    if (touched.count === 0) {
      const miss = await classifyCasMiss(row.id);
      if (miss.status === "duplicate") {
        recordWebhookMetric(envelope.eventType, "duplicate");
        return { status: "duplicate", webhookEventId: row.id };
      }
      recordWebhookMetric(envelope.eventType, "event_not_found");
      return miss;
    }
    logger.error(
      `dispatchWebhookEvent: ${envelope.eventType} failed (attempt ${nextAttempts}); next retry at ${nextRetryAt.toISOString()}`,
      { webhookEventId: row.id, err: String(err) },
    );
    recordWebhookMetric(envelope.eventType, "queued_for_retry");
    return {
      status: "rejected",
      reason: "queued_for_retry",
      webhookEventId: row.id,
      attempts: nextAttempts,
    };
  }
}

/**
 * Validate that the envelope carries the sub-block(s) required for
 * the given event type and return a fully-typed narrower envelope.
 * Throws on missing sub-blocks — the dispatcher catches and maps
 * the error to `processed=false` (retryable).
 */
function requireSubblock(
  env: WebhookEnvelope,
):
  | { kind: "message"; data: MessageEnvelopeRequired }
  | { kind: "tool"; data: ToolCallEnvelopeRequired }
  | { kind: "error"; data: ErrorEnvelopeRequired } {
  switch (env.eventType) {
    case "message.received":
    case "message.sent": {
      const parsed = messageEnvelopeRequiredSchema.safeParse(env);
      if (!parsed.success) {
        throw new Error(
          `${env.eventType}: missing required sub-blocks conversation + message`,
        );
      }
      return { kind: "message", data: parsed.data };
    }
    case "tool.called": {
      const parsed = toolCallEnvelopeRequiredSchema.safeParse(env);
      if (!parsed.success) {
        throw new Error(
          `tool.called: missing required sub-blocks conversation + toolCall`,
        );
      }
      return { kind: "tool", data: parsed.data };
    }
    case "error.occurred": {
      const parsed = errorEnvelopeRequiredSchema.safeParse(env);
      if (!parsed.success) {
        throw new Error(`error.occurred: missing required sub-block error`);
      }
      return { kind: "error", data: parsed.data };
    }
    // No `default:` branch — the switch covers all four
    // `WebhookEnvelope.eventType` values exhaustively. TS infers the
    // return type as a union of the three `kind` literals from the
    // case-level returns. If a 5th eventType is added to the Zod
    // enum without extending this switch, tsc will error on the
    // returned union vs. the declared union.
  }
}

async function dispatchByType(
  clientId: string,
  env: WebhookEnvelope,
): Promise<void> {
  const narrowed = requireSubblock(env);
  switch (narrowed.kind) {
    case "message":
      await processMessageEvent(
        clientId,
        narrowed.data,
        env.eventType === "message.received",
      );
      return;
    case "tool":
      await processToolCalled(clientId, narrowed.data);
      return;
    case "error":
      await processErrorOccurred(clientId, narrowed.data);
      return;
  }
}

// =============================================================
// processMessageEvent — upserts Conversation by
// (clientId, conversation.externalId) and Message by
// (conversationId, message.externalId). Idempotent on re-delivery:
// the unique constraints cause races → caught → read-through.
// =============================================================

async function processMessageEvent(
  clientId: string,
  env: MessageEnvelopeRequired,
  isIncoming: boolean,
): Promise<void> {
  const role = env.message.role ?? (isIncoming ? "user" : "assistant");
  const now = new Date();

  // 1. Upsert Conversation.
  const conv = await upsertConversation({
    clientId,
    externalId: env.conversation.externalId,
    channel: env.conversation.channel,
    endUserId: env.conversation.endUserId ?? null,
    endUserName: env.conversation.endUserName ?? null,
    metadata: env.conversation.metadata,
    firstMessageAtIfNew: now,
    lastMessageAt: now,
  });

  // 2. Detect create-vs-update for the Message; only bump
  //    Conversation.messageCount on a real new message.
  const existingMessage = await prisma.message.findUnique({
    where: {
      conversationId_externalId: {
        conversationId: conv.id,
        externalId: env.message.externalId,
      },
    },
  });

  // 3. Upsert Message. Content fields are authoritative on every
  //    delivery — Hermes may refine a message in-place.
  await prisma.message.upsert({
    where: {
      conversationId_externalId: {
        conversationId: conv.id,
        externalId: env.message.externalId,
      },
    },
    create: {
      conversationId: conv.id,
      externalId: env.message.externalId,
      role,
      content: env.message.content,
      contentType: env.message.contentType ?? "text",
      tokensIn: env.message.tokensIn ?? null,
      tokensOut: env.message.tokensOut ?? null,
      model: env.message.model ?? null,
      latencyMs: env.message.latencyMs ?? null,
      error: env.message.error ?? null,
      metadata: (env.message.metadata ?? {}) as Prisma.InputJsonValue,
    },
    update: {
      content: env.message.content,
      ...(env.message.contentType ? { contentType: env.message.contentType } : {}),
      ...(env.message.tokensIn !== undefined ? { tokensIn: env.message.tokensIn } : {}),
      ...(env.message.tokensOut !== undefined ? { tokensOut: env.message.tokensOut } : {}),
      ...(env.message.model !== undefined ? { model: env.message.model } : {}),
      ...(env.message.latencyMs !== undefined ? { latencyMs: env.message.latencyMs } : {}),
      ...(env.message.error !== undefined ? { error: env.message.error } : {}),
    },
  });

  if (!existingMessage) {
    await prisma.conversation.update({
      where: { id: conv.id },
      data: {
        messageCount: { increment: 1 },
        lastMessageAt: now,
      },
    });
  }
}

type UpsertConversationArgs = {
  clientId: string;
  externalId: string;
  channel: string;
  endUserId: string | null;
  endUserName: string | null;
  metadata: Record<string, unknown> | undefined;
  firstMessageAtIfNew: Date;
  lastMessageAt: Date;
};

async function upsertConversation(args: UpsertConversationArgs) {
  try {
    return await prisma.conversation.upsert({
      where: {
        clientId_externalId: {
          clientId: args.clientId,
          externalId: args.externalId,
        },
      },
      create: {
        clientId: args.clientId,
        externalId: args.externalId,
        channel: args.channel,
        endUserId: args.endUserId,
        endUserName: args.endUserName,
        status: "active",
        metadata: (args.metadata ?? {}) as Prisma.InputJsonValue,
        messageCount: 0, // bumped by the message handler step
        firstMessageAt: args.firstMessageAtIfNew,
        lastMessageAt: args.lastMessageAt,
      },
      update: {
        // Don't overwrite channel/endUser on update — Hermes might
        // send them differently per delivery; keep the first observation.
        lastMessageAt: args.lastMessageAt,
        ...(args.endUserId ? { endUserId: args.endUserId } : {}),
        ...(args.endUserName ? { endUserName: args.endUserName } : {}),
      },
    });
  } catch (err) {
    if (
      !(err instanceof Prisma.PrismaClientKnownRequestError) ||
      err.code !== "P2002"
    ) {
      throw err;
    }
    // Race: another worker just created the row. Re-fetch + return.
    const existing = await prisma.conversation.findUnique({
      where: {
        clientId_externalId: {
          clientId: args.clientId,
          externalId: args.externalId,
        },
      },
    });
    if (!existing) throw err;
    return existing;
  }
}

// =============================================================
// processToolCalled — appends one entry to Message.toolCalls.
//
// Race-with-message-arrival: if `tool.called` arrives before the
// triggering `message.received` (Hermes may emit these in fast
// succession), the lookup misses. We THROW so the dispatcher
// leaves `processed=false` and the Phase 11 reprocessor retries
// with exponential backoff. This is preferred over silently marking
// processed (which loses data permanently).
// =============================================================

async function processToolCalled(
  clientId: string,
  env: ToolCallEnvelopeRequired,
): Promise<void> {
  const conv = await prisma.conversation.findUnique({
    where: {
      clientId_externalId: {
        clientId,
        externalId: env.conversation.externalId,
      },
    },
  });
  if (!conv) {
    throw new Error(
      `tool.called: conversation ${env.conversation.externalId} for client ${clientId} not found`,
    );
  }

  const message = await prisma.message.findUnique({
    where: {
      conversationId_externalId: {
        conversationId: conv.id,
        externalId: env.toolCall.messageExternalId,
      },
    },
  });
  if (!message) {
    throw new Error(
      `tool.called: message ${env.toolCall.messageExternalId} in conversation ${conv.id} not found`,
    );
  }

  const existing =
    (message.toolCalls as Array<Record<string, unknown>> | null) ?? [];
  const entry = {
    externalId: env.toolCall.externalId,
    messageExternalId: env.toolCall.messageExternalId,
    name: env.toolCall.name,
    arguments: env.toolCall.arguments ?? null,
    result: env.toolCall.result ?? null,
    timestamp: new Date().toISOString(),
  };

  await prisma.message.update({
    where: { id: message.id },
    data: {
      toolCalls: [...existing, entry] as unknown as Prisma.InputJsonValue,
    },
  });
}

// =============================================================
// processErrorOccurred — closes the linked Conversation if any.
// The WebhookEvent row is the permanent audit record for the error.
// =============================================================

async function processErrorOccurred(
  clientId: string,
  env: ErrorEnvelopeRequired,
): Promise<void> {
  if (!env.conversation?.externalId) {
    return;
  }
  await prisma.conversation.updateMany({
    where: {
      clientId,
      externalId: env.conversation.externalId,
      status: { not: "closed" },
    },
    data: { status: "closed" },
  });
}
