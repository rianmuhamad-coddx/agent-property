import { z } from "zod";

import { API_KEY_HASH_ALGO } from "@/lib/api-keys";

// =============================================================
// Phase 12 — Zod schemas for /api/clients/[id]/keys and
// /api/clients/[id]/keys/[keyId].
//
// Scope vocabulary (Phase 12) is intentionally tiny — the only
// surface a client key can unlock today is the chat completions
// route. Future scope values (e.g. `skills.manage`, `usage.read`)
// extend the enum and bump the AGENTS.md rule below.
// =============================================================

export const API_KEY_SCOPES = ["chat"] as const;

/**
 * Reserved union for future scope tokens (e.g. `skills.manage`,
 * `usage.read`). The Zod schemas in this file use `z.enum(API_KEY_SCOPES)`
 * directly so a new scope added to the const array is automatically
 * accepted by the validators without a separate refactor. Not
 * currently imported anywhere — exported so the next scope addition
 * has a single canonical type to widen instead of re-declaring.
 */
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

const isoDateString = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), {
    message: "must be a valid ISO date string",
  });

/** Path param: `id` is the client UUID. */
export const clientIdParam = z.object({
  id: z.string().uuid({ message: "id must be a valid UUID" }),
});

/** Path param: `id` = client, `keyId` = api key. */
export const clientKeyIdParam = z.object({
  id: z.string().uuid({ message: "id must be a valid UUID" }),
  keyId: z.string().uuid({ message: "keyId must be a valid UUID" }),
});

/**
 * POST /api/clients/[id]/keys payload.
 *
 * `name` is the operator-facing label (e.g. "Production worker", "CI").
 * `scopes` defaults to `["chat"]` — the only scope today. Future
 *  scopes (e.g. admin read) extend the enum; the refine below
 *  rejects unknown scope tokens at the validation boundary.
 * `rateLimitRpm` defaults to 60 (per Phase 0 schema); upper bound
 *  10_000 is generous (one req / 6ms at the limit).
 * `expiresAt` is optional — NULL = never expires.
 */
export const createApiKeySchema = z.object({
  name: z.string().trim().min(1).max(255),
  scopes: z
    .array(z.enum(API_KEY_SCOPES))
    .min(1, "scopes must contain at least one entry")
    .default(["chat"]),
  rateLimitRpm: z.number().int().min(1).max(10_000).default(60),
  expiresAt: isoDateString.optional(),
});

/**
 * PATCH /api/clients/[id]/keys/[keyId] payload.
 *
 * `name`, `scopes`, `rateLimitRpm`, `isActive`, `expiresAt` are all
 * optional — the refine below rejects empty patches. `isActive: false`
 * is the soft-revoke path (preferred over DELETE so the audit row
 * remains). `expiresAt: null` clears an existing expiry; the
 * `.nullable()` on the field is required to distinguish "leave alone"
 * from "set to null".
 */
export const updateApiKeySchema = z
  .object({
    name: z.string().trim().min(1).max(255).optional(),
    scopes: z
      .array(z.enum(API_KEY_SCOPES))
      .min(1, "scopes must contain at least one entry")
      .optional(),
    rateLimitRpm: z.number().int().min(1).max(10_000).optional(),
    isActive: z.boolean().optional(),
    expiresAt: isoDateString.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "PATCH must include at least one field",
  });

/**
 * GET /api/clients/[id]/keys query. `includeRevoked=true` returns
 * inactive / expired rows in addition to the active set; the default
 * is active-only (operators want the working set by default).
 */
export const listApiKeysQuerySchema = z.object({
  includeRevoked: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .default(false),
});

/**
 * Public projection type returned by GET /api/clients/[id]/keys
 * and consumed by the dashboard. The `keyHash` and the full
 * plaintext are NEVER projected — only the 12-char `keyPrefix`.
 *
 * The schema is currently inferred-only (the type is consumed by
 * `dashboard-actions.ts` via `ApiKeyListItem`). The runtime
 * validator is available for a future hardening pass that adds
 * `.parse()` at the API route return statements — kept here so
 * the contract shape stays in one place.
 */
export const apiKeyListItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  keyPrefix: z.string().length(12),
  scopes: z.array(z.string()),
  rateLimitRpm: z.number().int(),
  isActive: z.boolean(),
  expiresAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
  hashAlgo: z.string(),
});

export type ApiKeyListItem = z.infer<typeof apiKeyListItemSchema>;

/**
 * POST response shape. The `plaintext` field is the ONLY place the
 * full key ever appears in the response body. The dashboard must
 * surface it in a one-time card with copy-to-clipboard; subsequent
 * GETs do not return it. The `hashAlgo` is a literal so consumers
 * can verify the row was hashed with the expected algorithm.
 */
export const apiKeyCreateResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  keyPrefix: z.string().length(12),
  plaintext: z.string().length(36),
  scopes: z.array(z.string()),
  rateLimitRpm: z.number().int(),
  isActive: z.boolean(),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
  hashAlgo: z.literal(API_KEY_HASH_ALGO),
});

export type ApiKeyCreateResponse = z.infer<typeof apiKeyCreateResponseSchema>;
