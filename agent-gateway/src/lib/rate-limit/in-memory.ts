// =============================================================
// Phase 11 — In-process token bucket rate limiter.
//
// One bucket per apiKeyId (carried by AuthedClient from
// `@/lib/api-key-auth`). Capacity = `rateLimitRpm` (default 60,
// set per Key via `api_keys.rate_limit_rpm` in DB). Refill is
// linear at `rpm / 60_000` tokens per ms.
//
// Phase 11 splits this out from `src/lib/rate-limit.ts` so the
// public surface — `rateLimit.consume(...)` — can be implemented
// by both this in-process bucket AND `redis.ts`'s Redis-cell
// version (selected at boot by `index.ts`'s factory).
//
// Behavior preserved verbatim from the pre-Phase 11 implementation;
// callers should not observe any difference when REDIS_URL is unset.
// =============================================================

const IDLE_TTL_MS = 10 * 60_000; // drop buckets idle > 10 min
const SWEEP_INTERVAL_MS = 60_000;

type Bucket = {
  tokens: number;
  lastRefillMs: number; // wall clock for refill math
  lastSeenMs: number; // for sweep TTL
};

export type RateLimitDecision = {
  allowed: boolean;
  /** Tokens remaining after this decision. Useful for `X-RateLimit-Remaining` headers. */
  remaining: number;
  /** Capacity (echoes the per-key `rpm`). */
  limit: number;
  /** When the bucket will have at least 1 token again, in ms; 0 if allowed. */
  retryAfterMs: number;
};

export class InMemoryRateLimiter {
  private buckets = new Map<string, Bucket>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  /**
   * Attempt to consume a single token from `key`'s bucket.
   *
   * Edge cases handled:
   *   - `rpm <= 0` → always denied. retryAfterMs = 0 for "never".
   *   - First call for a key → bucket starts at capacity (burst allowed).
   *   - Clock goes backwards → we clamp `elapsedMs` to 0 (no negative refill).
   */
  async consume(key: string, rpm: number): Promise<RateLimitDecision> {
    // Reject `rpm` that's not a positive number. Sync pre-check (cheap).
    if (!Number.isFinite(rpm) || rpm <= 0) {
      return { allowed: false, remaining: 0, limit: 0, retryAfterMs: 0 };
    }

    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { tokens: rpm, lastRefillMs: now, lastSeenMs: now };
      this.buckets.set(key, bucket);
    }

    const elapsed = Math.max(0, now - bucket.lastRefillMs);
    const refill = Math.min(rpm, bucket.tokens + elapsed * (rpm / 60_000));
    bucket.lastRefillMs = now;
    bucket.lastSeenMs = now;

    if (refill < 1) {
      bucket.tokens = refill;
      const retryAfterMs = Math.ceil((1 - refill) * 60_000 / rpm);
      return {
        allowed: false,
        remaining: Math.floor(refill),
        limit: rpm,
        retryAfterMs,
      };
    }

    bucket.tokens = refill - 1;
    this.maybeStartSweep();
    return {
      allowed: true,
      remaining: Math.floor(bucket.tokens),
      limit: rpm,
      retryAfterMs: 0,
    };
  }

  /** Drop buckets that haven't been touched in IDLE_TTL_MS. */
  private sweep(): void {
    const cutoff = Date.now() - IDLE_TTL_MS;
    for (const [k, b] of this.buckets) {
      if (b.lastSeenMs < cutoff) this.buckets.delete(k);
    }
  }

  /** Lazily start the sweeper timer; `unref()` so it never blocks shutdown. */
  private maybeStartSweep(): void {
    if (this.sweepTimer) return;
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
  }

  /** Test-only: clear all buckets. */
  __resetForTests(): void {
    this.buckets.clear();
  }
}
