// =============================================================
// Phase 11 — Rate limiter factory + re-exports.
//
// Selects between `InMemoryRateLimiter` (no REDIS_URL) and
// `RedisRateLimiter` (REDIS_URL is set). The exported `rateLimit`
// is a singleton picked at module load.
//
// Migration from the pre-Phase 11 surface:
//   - `consume()` is now async (returns `Promise<RateLimitDecision>`).
//     Callers in the gateway route MUST `await`. AGENTS.md rule #52
//     covers this; the single round-trip Redis Lua path is ~1ms so
//     the "ahead of I/O" property from rule #17 still holds.
//   - `RateLimitDecision` re-exported from here so the public API
//     does not change.
// =============================================================

import {
  InMemoryRateLimiter,
  type RateLimitDecision,
} from "@/lib/rate-limit/in-memory";
import { RedisRateLimiter } from "@/lib/rate-limit/redis";

export type { RateLimitDecision } from "@/lib/rate-limit/in-memory";

export interface RateLimiter {
  consume(key: string, rpm: number): Promise<RateLimitDecision>;
}

function buildLimiter(): RateLimiter {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        "[rate-limit] REDIS_URL unset in production — using in-process limiter. Across-process quota enforcement is disabled.",
      );
    }
    return new InMemoryRateLimiter();
  }
  console.info(
    `[rate-limit] REDIS_URL detected — using distributed Redis limiter (${redisUrl.replace(/:[^:@/]+@/, ":***@")})`,
  );
  return new RedisRateLimiter(redisUrl);
}

export const rateLimit: RateLimiter = buildLimiter();
