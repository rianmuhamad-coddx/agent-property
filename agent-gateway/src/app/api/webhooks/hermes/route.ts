import { NextRequest, NextResponse } from "next/server";

import { withMetrics } from "@/instrumentation";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  dispatchWebhookEvent,
  storeWebhookEvent,
  verifyHmacSignature,
} from "@/lib/webhook";
import { webhookEnvelopeSchema } from "@/lib/validation/webhook";

// =============================================================
// POST /api/webhooks/hermes  (T6.1)
//
// Hermes POSTs events here. Pipeline:
//   1. Reject oversized bodies (`Content-Length` cap, default 5 MB).
//   2. Read raw body (MUST be byte-exact — no premature JSON parse,
//      or HMAC verification breaks).
//   3. Read `X-Signature` (or env-configured) header.
//   4. HMAC verify against `WEBHOOK_SECRET`. Invalid = 401.
//   5. Parse JSON + Zod-validate envelope shape. Invalid = 400.
//   6. Resolve `clientId` (kebab-case slug) → Client.id. Unknown = 404.
//   7. Resolve optional `instance` (containerName) → HermesInstance.id.
//   8. Insert `webhook_events` row with `signatureValid: true`,
//      `processed: false`.
//   9. Fire-and-forget dispatch; return 200 immediately.
//
// Idempotency:
//   - DB-level: `Conversation.(clientId, externalId)` and
//     `Message.(conversationId, externalId)` unique constraints.
//   - Replay-level: Phase 11 will add a unique on
//     `(clientId, eventType, eventId)` so the same Hermes event
//     re-delivered doesn't double-write.
//
// No session auth here — Hermes is a service-to-service caller
// identified only by HMAC sig. AGENTS.md rule #13 applies (sockets
// never exposed over HTTP) — same principle: this endpoint is only
// callable from inside or from a trusted reverse proxy.
//
// HMAC-passed-but-envelope-malformed: we DO NOT persist a row, because
// the FK reference (`webhook_events.client_id`) requires a Client
// we couldn't parse out. Instead we log loudly and return 400; the
// raw payload is recoverable from the gateway's stdout log. Phase 11
// can revisit by making `client_id` nullable on `webhook_events`.
// =============================================================

const SIG_HEADER =
  (process.env.WEBHOOK_SIGNATURE_HEADER ?? "X-Signature").toLowerCase();
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET ?? "";
const BODY_LIMIT_BYTES =
  Number.parseInt(process.env.WEBHOOK_BODY_LIMIT_BYTES ?? "5242880", 10); // 5 MB

export const POST = (request: NextRequest): Promise<Response> =>
  withMetrics(request, () => webhookPost(request));

async function webhookPost(request: NextRequest) {
  // 1. Reject oversized bodies — DoS guard before reading the body.
  //    Use Content-Length when present (it's the cheap check); fall
  //    through to a chunked stream cap below when not advertised.
  const contentLength = Number.parseInt(
    request.headers.get("content-length") ?? "0",
    10,
  );
  if (
    Number.isFinite(contentLength) &&
    contentLength > 0 &&
    contentLength > BODY_LIMIT_BYTES
  ) {
    return NextResponse.json(
      {
        error: "payload too large",
        code: "TOO_LARGE",
        limitBytes: BODY_LIMIT_BYTES,
        observedBytes: contentLength,
      },
      { status: 413 },
    );
  }

  // 2. Raw body — must read BEFORE any parsing. Stream with a
  //    counter so chunked uploads without Content-Length are also
  //    capped.
  let rawBody: string;
  try {
    const reader = request.body?.getReader();
    if (!reader) {
      return NextResponse.json(
        { error: "empty body", code: "EMPTY" },
        { status: 400 },
      );
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > BODY_LIMIT_BYTES) {
        // Drain and reject — we don't want a partial payload landing
        // in the DB after streaming it.
        await reader.cancel().catch(() => {});
        return NextResponse.json(
          {
            error: "payload too large",
            code: "TOO_LARGE",
            limitBytes: BODY_LIMIT_BYTES,
          },
          { status: 413 },
        );
      }
      chunks.push(value);
    }
    rawBody = Buffer.concat(chunks).toString("utf8");
  } catch (err) {
    logger.error("webhook: failed to read body", { err: String(err) });
    return NextResponse.json(
      { error: "could not read body", code: "READ_ERROR" },
      { status: 400 },
    );
  }

  // 3. Signature header — env-configurable. Lowercased at module
  //    init for defensive lookup (Node Headers normalises too, but
  //    intermediaries sometimes don't).
  const signature = request.headers.get(SIG_HEADER) ?? "";

  // 4. HMAC verify. Without WEBHOOK_SECRET configured the endpoint
  //    refuses all requests (fail closed — AGENTS.md rule #21).
  if (!WEBHOOK_SECRET) {
    logger.error(
      "webhook: WEBHOOK_SECRET not configured — refusing request (fail-closed)",
    );
    return NextResponse.json(
      { error: "webhook not configured", code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }
  if (!verifyHmacSignature(rawBody, signature, WEBHOOK_SECRET)) {
    return NextResponse.json(
      {
        error: "invalid signature",
        code: "SIGNATURE",
        detail: `header=${SIG_HEADER}`,
      },
      { status: 401 },
    );
  }

  // 5. Parse JSON + envelope validation.
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: "invalid JSON", code: "VALIDATION" },
      { status: 400 },
    );
  }
  const envelopeResult = webhookEnvelopeSchema.safeParse(parsedBody);
  if (!envelopeResult.success) {
    // HMAC passed but the JSON didn't match our envelope schema.
    // We do NOT persist a `webhook_events` row — the FK reference
    // requires Client.id which we can't resolve without a valid
    // envelope. Loud log instead so the bad payload is recoverable
    // from stdout while Hermes retries.
    logger.error(
      "webhook: HMAC-passed but envelope invalid",
      {
        details: envelopeResult.error.flatten(),
        rawBodyPreview: rawBody.slice(0, 1024),
      },
    );
    return NextResponse.json(
      {
        error: "invalid envelope",
        code: "VALIDATION",
        details: envelopeResult.error.flatten(),
      },
      { status: 400 },
    );
  }
  const envelope = envelopeResult.data;

  // 6. Lookup Client by slug — the kebab-case identifier Hermes
  //    embeds in every payload.
  const client = await prisma.client.findUnique({
    where: { slug: envelope.clientId },
    select: { id: true },
  });
  if (!client) {
    return NextResponse.json(
      { error: "unknown client", code: "NOT_FOUND", detail: envelope.clientId },
      { status: 404 },
    );
  }

  // 7. Resolve optional `instance` (HermesInstance.containerName).
  let instanceId: string | null = null;
  if (envelope.instance) {
    const inst = await prisma.hermesInstance.findUnique({
      where: { containerName: envelope.instance },
      select: { id: true },
    });
    if (inst) instanceId = inst.id;
  }

  // 8. Store raw event BEFORE dispatching (T6.1 step 2).
  const stored = await storeWebhookEvent({
    clientId: client.id,
    instanceId,
    rawBody,
    envelope,
    signatureValid: true,
  });

  // 9. Async dispatch — Hermes gets a fast 200; processing happens on
  //    the Node event loop. Failures inside `dispatchWebhookEvent`
  //    log + leave `processed=false` for Phase 11's reprocessor.
  void dispatchWebhookEvent(stored.webhookEventId).catch((err) => {
    logger.error("webhook dispatch unhandled error", { err: String(err) });
  });

  // 10. 200 OK fast.
  return NextResponse.json(
    {
      ok: true,
      webhookEventId: stored.webhookEventId,
    },
    { status: 200 },
  );
}

// =============================================================
// `GET` returns brief life-check info so healthcheck probes don't
// 404. Hermes never GETs here.
// =============================================================

export const GET = (request: NextRequest): Promise<Response> =>
  withMetrics(request, async () =>
    NextResponse.json({
      ok: true,
      message: "Hermes webhook receiver — POST events only.",
    }),
  );
