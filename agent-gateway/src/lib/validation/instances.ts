import { z } from "zod";

// =============================================================
// Re-exports — `uuidParam` is already defined alongside Client
// validation. Re-exporting it here gives the instance routes a
// single import surface for path-param validation.
// =============================================================

export { uuidParam } from "@/lib/validation/clients";

// =============================================================
// POST /api/clients/[id]/instance/provision payload.
//
// All fields optional with sensible defaults so the dashboard
// can call `POST /instance/provision` with an empty body (or no
// body at all) and get an OpenRouter + Llama-3 instance up.
// `metadata` is recorded for future use (Phase 8/11 will wire it
// through) — for now the route simply acknowledges it in the
// response.
// =============================================================

export const provisionInstanceSchema = z.object({
  modelProvider: z
    .string()
    .trim()
    .min(1, "modelProvider cannot be empty")
    .max(50, "modelProvider too long")
    .default("openrouter"),
  modelName: z
    .string()
    .trim()
    .min(1, "modelName cannot be empty")
    .max(100, "modelName too long")
    .default("meta-llama/llama-3.1-8b-instruct:free"),
  imageTag: z
    .string()
    .trim()
    .min(1, "imageTag cannot be empty")
    .max(100, "imageTag too long")
    .default("latest"),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

// =============================================================
// Optional query params for GET /api/clients/[id]/instance.
// `includeLogs=true` triggers a tail-N log fetch on the server
// side (cheap, used by the dashboard's "view logs" affordance).
// =============================================================

export const getInstanceQuerySchema = z.object({
  includeLogs: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  logTail: z.coerce.number().int().min(1).max(1000).default(100),
});
