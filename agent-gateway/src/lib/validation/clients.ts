import { z } from "zod";

// =============================================================
// Shared enums — mirror the Prisma enum values exactly (SCHEMA.md).
// If you add a new value to the Prisma enum, add it here too.
// =============================================================

export const tierEnum = z.enum(["basic", "pro", "enterprise"]);
export const statusEnum = z.enum([
  "active",
  "inactive",
  "suspended",
  "archived",
]);

// =============================================================
// Path parameter
// =============================================================

/** Validates a UUID id path param. */
export const uuidParam = z.object({
  id: z.string().uuid({ message: "id must be a valid UUID" }),
});

// =============================================================
// Slug rule — kebab-case, lowercase, digits allowed
// =============================================================

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// =============================================================
// Prebuilt helpers
// -------------------------------------------------------------
// Frontend forms submit empty strings for cleared optional fields.
// We preprocess "" → null first, then validate, so the DB doesn't end up
// with a string literal "" filling the optional column.
// =============================================================

const emptyToNull = (v: unknown) => (v === "" ? null : v);

const nullableString = (max: number) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(max)
      .nullable(),
  );

const nullableEmail = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .email()
    .max(255)
    .nullable(),
);

// =============================================================
// Body schemas
// =============================================================

/**
 * POST /api/clients payload.
 *
 * Slug is required + immutable once created (PATCH cannot update it).
 */
export const createClientSchema = z.object({
  name: z.string().trim().min(1).max(255),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(slugRegex, {
      message: "Slug must be lowercase kebab-case (a-z, 0-9, hyphens)",
    }),
  industry: z.string().trim().min(1).max(100),
  tier: tierEnum.default("basic"),

  contactName: nullableString(255).optional(),
  contactEmail: nullableEmail.optional(),
  contactPhone: nullableString(50).optional(),
  timezone: nullableString(50).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

/**
 * PATCH /api/clients/[id] payload — all fields optional, at least one
 * required. Slug is intentionally absent (immutable per AGENTS.md).
 */
export const updateClientSchema = z
  .object({
    name: z.string().trim().min(1).max(255).optional(),
    industry: z.string().trim().min(1).max(100).optional(),
    tier: tierEnum.optional(),
    status: statusEnum.optional(),

    contactName: nullableString(255).optional(),
    contactEmail: nullableEmail.optional(),
    contactPhone: nullableString(50).optional(),
    timezone: nullableString(50).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

/**
 * GET /api/clients query params.
 *
 * Pagination defaults: limit 50, offset 0. limit is capped at 200 to
 * avoid accidentally dumping the entire table through dashboard fetches.
 * `status` is OPTIONAL: when omitted, the route handler filters out
 * archived rows so the dashboard defaults to the active subset.
 */
export const listClientsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  search: z.string().trim().min(1).max(100).optional(),
  industry: z.string().trim().min(1).max(100).optional(),
  tier: tierEnum.optional(),
  status: statusEnum.optional(),
});
