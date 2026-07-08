import { z } from "zod";

// =============================================================
// Phase 15 — Zod schemas for /api/clients/[id]/costs.
//
// The `listClientCostsQuerySchema` parses the GET query string.
// Filters:
//   - `from` / `to` ISO date strings (inclusive)
//   - `model` exact-match (case-sensitive; matches the model name
//     stored in `usage_costs.model`)
//   - `limit` 1..200 (default 50)
//   - `offset` 0..(2^31-1) (default 0)
// =============================================================

export const clientCostsQuerySchema = z.object({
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
  model: z
    .string()
    .min(1)
    .max(100)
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

export type ClientCostsQuery = z.infer<typeof clientCostsQuerySchema>;
