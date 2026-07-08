import { z } from "zod";

// =============================================================
// Phase 14 — Zod schemas for webhook event listing + retention.
//
// Two surfaces:
//   1. `listWebhookEventsQuerySchema` — the GET /api/webhooks/events
//      query parser. Used by the admin listing route and the
//      dashboard widget.
//   2. `pruneOptionsSchema` — internal options for the retention
//      sweeper. Trivial today but the explicit schema lets the CLI
//      /api/internal/webhooks/reprocess?pruneOnly=true route share
//      the same parser as the npm script.
//
// The webhook_events table column projection is intentionally
// EXCLUDED from the schema — the list endpoint never returns the
// raw `payload` (JSON column, possibly with PII). Operators
// inspecting a specific event's payload use a future
// GET /api/webhooks/events/[id] with its own role check.
// =============================================================

/**
 * GET /api/webhooks/events query parser.
 *
 * Filters:
 *   - `clientId` UUID
 *   - `eventType` matches the WebhookEnvelope.eventType enum
 *     (validated as one of the four known values)
 *   - `processed` "true" | "false"
 *   - `errorCode` matches the three known terminal codes
 *   - `from` / `to` ISO date strings
 *   - `limit` 1..200 (default 50)
 *   - `offset` 0..(2^31-1) (default 0)
 */
export const listWebhookEventsQuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  eventType: z
    .enum([
      "message.received",
      "message.sent",
      "tool.called",
      "error.occurred",
    ])
    .optional(),
  processed: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  errorCode: z
    .enum([
      "INVALID_SIGNATURE",
      "INVALID_ENVELOPE",
      "MAX_RETRIES_EXCEEDED",
    ])
    .optional(),
  from: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), {
      message: "from must be a valid ISO date string",
    })
    .optional(),
  to: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), {
      message: "to must be a valid ISO date string",
    })
    .optional(),
  limit: z
    .string()
    .transform((v) => Math.min(Math.max(Number(v) || 50, 1), 200))
    .optional(),
  offset: z
    .string()
    .transform((v) => Math.max(Number(v) || 0, 0))
    .optional(),
});

export type ListWebhookEventsQuery = z.infer<typeof listWebhookEventsQuerySchema>;

/**
 * Retention sweep options. Used by the internal route and the npm
 * script. `retentionDays` defaults to 90 (env-overridable via
 * `WEBHOOK_EVENTS_RETENTION_DAYS`). `batchSize` caps the DELETE
 * per pass so a large backlog doesn't lock the table.
 */
export const pruneOptionsSchema = z.object({
  retentionDays: z
    .number()
    .int()
    .min(1)
    .max(3650)
    .default(90),
  batchSize: z
    .number()
    .int()
    .min(1)
    .max(10_000)
    .default(1000),
});

export type PruneOptions = z.infer<typeof pruneOptionsSchema>;
