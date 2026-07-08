import { z } from "zod";

// =============================================================
// OpenAI-compatible chat completions request schema.
//
// Hermes speaks the OpenAI chat completions wire format, so we
// forward the validated payload verbatim. Fields we don't recognize
// are dropped here — but Hermes itself accepts many more (frequency
// penalty, presence penalty, logit_bias, response_format, …). For
// MVP we limit to the high-impact surface; fields can be added by
// appending `.passthrough()` if a particular tenant needs them.
//
// Validation rules:
//   - `model` is required, non-empty, max 100 chars (matches
//     HermesInstance.modelName column width).
//   - `messages` is required, 1..100 entries. Each message has
//     role ∈ {user|assistant|system|tool}, content non-empty,
//     content ≤ 100 000 chars (defensive cap against 10 MB JSON
//     payloads from runaway clients).
//   - `stream` defaults false. The route flips the upstream Accept
//     header to `text/event-stream` when true.
//   - Sampling params are optional with documented ranges.
// =============================================================

const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant", "system", "tool"]),
  content: z.string().min(1, "content cannot be empty").max(100_000, "content too large"),
  name: z.string().max(100).optional(),
});

export const chatRequestSchema = z.object({
  model: z.string().trim().min(1, "model required").max(100),
  messages: z
    .array(chatMessageSchema)
    .min(1, "messages cannot be empty")
    .max(100, "too many messages"),
  stream: z.boolean().optional().default(false),
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  n: z.number().int().min(1).max(8).optional(),
  max_tokens: z.number().int().positive().max(32_000).optional(),
  stop: z.union([z.string().max(100), z.array(z.string().max(100)).max(8)]).optional(),
  user: z.string().max(100).optional(),
});

// =============================================================
// Public body type — used by ProxyManager.route() to populate the
// upstream request body without an `any` cast.
// =============================================================

export type ChatRequest = z.infer<typeof chatRequestSchema>;
