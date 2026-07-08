// =============================================================
// Phase 11 — Redis-backed distributed rate limiter.
//
// Uses ioredis + an atomic Lua script (server-side atomic, single
// round-trip per `consume`). Replaces the per-process in-memory
// bucket with a real shared store so multi-process / multi-container
// deployments enforce the same per-apiKey tokens-per-minute quota.
//
// Bucket design (mirrors in-memory.ts):
//   - Key: `agw_rl:{bucketId}` (HASH-style tags: ":tokens", ":refill_ms",
//     ":last_seen_ms").
//   - Capacity: rpm (read at consume time from api_keys.rate_limit_rpm).
//   - Refill: linear `rpm / 60_000` tokens per ms.
//   - Stale-key guard: PEXPIRE every write so keys idle > 10 min vanish.
//
// Constructor accepts either a Redis URL string (recommended; ioredis
// parses it via `new Redis(url, opts)`) or a RedisOptions object.
// `NODE_ENV=production` with no URLs is handled by the factory in
// `index.ts` (falls back to the in-memory limiter with a startup
// warning).
// =============================================================

import Redis from "ioredis";

import type { RateLimitDecision } from "@/lib/rate-limit/in-memory";

const BUCKET_KEY_PREFIX = "agw_rl";
const IDLE_TTL_MS = 10 * 60_000; // matches the in-memory bucket

const CONSUME_LUA = `
local rpm = tonumber(ARGV[1])
if rpm == nil or rpm <= 0 then
  return {0, 0, 0, 0}
end
local now = tonumber(ARGV[2])
local tokens_key = KEYS[1] .. ":tokens"
local refill_key = KEYS[1] .. ":refill_ms"
local last_seen_key = KEYS[1] .. ":last_seen_ms"

local tokens = tonumber(redis.call('GET', tokens_key))
if tokens == nil then tokens = rpm end
local last_refill = tonumber(redis.call('GET', refill_key))
if last_refill == nil then last_refill = now end

local elapsed = now - last_refill
if elapsed < 0 then elapsed = 0 end
local refill_per_ms = rpm / 60000.0
tokens = math.min(rpm, tokens + elapsed * refill_per_ms)

if tokens < 1 then
  redis.call('SET', tokens_key, tostring(tokens))
  redis.call('SET', refill_key, tostring(now))
  redis.call('SET', last_seen_key, tostring(now))
  redis.call('PEXPIRE', tokens_key, ${IDLE_TTL_MS})
  redis.call('PEXPIRE', refill_key, ${IDLE_TTL_MS})
  redis.call('PEXPIRE', last_seen_key, ${IDLE_TTL_MS})
  local retry_ms = math.ceil((1.0 - tokens) / refill_per_ms)
  return {0, math.floor(tokens), rpm, retry_ms}
end

tokens = tokens - 1
redis.call('SET', tokens_key, tostring(tokens))
redis.call('SET', refill_key, tostring(now))
redis.call('SET', last_seen_key, tostring(now))
redis.call('PEXPIRE', tokens_key, ${IDLE_TTL_MS})
redis.call('PEXPIRE', refill_key, ${IDLE_TTL_MS})
redis.call('PEXPIRE', last_seen_key, ${IDLE_TTL_MS})
return {1, math.floor(tokens), rpm, 0}
`;

const DEFAULT_CONNECT_OPTS = {
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
  connectTimeout: 1_000,
  lazyConnect: true,
} as const;

function looksLikeUrl(s: string | import("ioredis").RedisOptions): s is string {
  return typeof s === "string" && /^redis(s?):\/\//i.test(s);
}

export class RedisRateLimiter {
  private redis: Redis;
  private healthy: boolean;

  constructor(connectionOrUrl: string | import("ioredis").RedisOptions) {
    // ioredis parses URL strings via the `new Redis(url, opts)` overload.
    // For the object branch, only the object form is supported — pass
    // it as the first arg with a default opts bag.
    this.redis = looksLikeUrl(connectionOrUrl)
      ? new Redis(connectionOrUrl as string, DEFAULT_CONNECT_OPTS)
      : new Redis({
          ...DEFAULT_CONNECT_OPTS,
          ...(connectionOrUrl as import("ioredis").RedisOptions),
        });
    this.healthy = true;
    this.redis.defineCommand("agwConsume", { numberOfKeys: 1, lua: CONSUME_LUA });
    this.redis.on("error", (err: unknown) => {
      if (this.healthy) {
        console.error("[rate-limit/redis] connection error:", err);
        this.healthy = false;
      }
    });
    this.redis.on("ready", () => {
      if (!this.healthy) console.info("[rate-limit/redis] connection restored");
      this.healthy = true;
    });
    void this.redis.connect().catch((err: unknown) => {
      console.error("[rate-limit/redis] initial connect failed:", err);
      this.healthy = false;
    });
  }

  async consume(key: string, rpm: number): Promise<RateLimitDecision> {
    if (!Number.isFinite(rpm) || rpm <= 0) {
      return { allowed: false, remaining: 0, limit: 0, retryAfterMs: 0 };
    }
    if (!this.healthy) {
      return {
        allowed: true,
        remaining: Number.MAX_SAFE_INTEGER,
        limit: rpm,
        retryAfterMs: 0,
      };
    }
    try {
      const bucketId = key.startsWith(`${BUCKET_KEY_PREFIX}:`)
        ? key
        : `${BUCKET_KEY_PREFIX}:${key}`;
      const client = this.redis as unknown as {
        agwConsume(
          key: string,
          rpm: string,
          nowMs: string,
        ): Promise<[number, number, number, number]>;
      };
      const [allowed, remaining, limit, retryAfterMs] = await client.agwConsume(
        bucketId,
        String(rpm),
        String(Date.now()),
      );
      return {
        allowed: allowed === 1,
        remaining,
        limit,
        retryAfterMs,
      };
    } catch (err) {
      console.error("[rate-limit/redis] consume failed; failing open:", err);
      this.healthy = false;
      return {
        allowed: true,
        remaining: Number.MAX_SAFE_INTEGER,
        limit: rpm,
        retryAfterMs: 0,
      };
    }
  }

  /** Test-only: disconnect the Redis client. */
  async __disconnectForTests(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }

  /** Status for `/api/health` (Phase 13 defer). */
  isHealthy(): boolean {
    return this.healthy;
  }
}
