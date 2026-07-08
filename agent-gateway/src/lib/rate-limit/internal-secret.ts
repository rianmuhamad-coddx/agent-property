// =============================================================
// Phase 14 — Per-route token bucket for internal routes.
//
// A simple in-process bucket keyed by `<route>` (e.g.
// `/api/internal/webhooks/reprocess`). Designed to PREVENT DoS
// from a leaked `INTERNAL_CRON_SECRET` — the bucket capacity is
// intentionally small (10 tokens) and the refill is slow (1
// token / 10 s = 6 requests / minute at steady state). A leaked
// secret can issue ~6 requests before being throttled, which is
// enough for a single legitimate cron tick but not enough to
// saturate the DB.
//
// Why not the existing `InMemoryRateLimiter` from
// `src/lib/rate-limit/in-memory.ts`?
//   - That bucket keys by `apiKeyId` and is per-API-key; the
//     internal bucket is per-ROUTE.
//   - That bucket's refill math is `rpm / 60_000` tokens per ms;
//     the internal bucket uses a simpler `tokensPerInterval` model
//     so a 6-req/min ceiling is one number, not two.
//
// Optional `INTERNAL_ROUTE_ALLOWED_IPS` env (comma-separated CIDR
// ranges, e.g. "10.0.0.0/8,127.0.0.1/32") is the FIRST gate in
// the route — a non-matching IP is rejected with 401 BEFORE the
// bearer check, so the bucket is never even consulted.
// =============================================================

const DEFAULT_CAPACITY = 10;
const DEFAULT_REFILL_INTERVAL_MS = 10_000; // 1 token / 10s
const IDLE_TTL_MS = 30 * 60_000; // drop buckets idle > 30 min
const SWEEP_INTERVAL_MS = 5 * 60_000; // sweep every 5 min

type InternalBucket = {
  tokens: number;
  lastRefillMs: number;
  lastSeenMs: number;
};

export type InternalRateLimitDecision = {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
  /** Echo the capacity so the caller can log the limit. */
  limit: number;
};

export class InternalRouteRateLimiter {
  private buckets = new Map<string, InternalBucket>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly capacity: number = DEFAULT_CAPACITY,
    private readonly refillIntervalMs: number = DEFAULT_REFILL_INTERVAL_MS,
  ) {}

  /**
   * Consume a single token from the route's bucket. Returns
   * `allowed=false` with a `retryAfterMs` when the bucket is empty.
   */
  async consume(route: string): Promise<InternalRateLimitDecision> {
    const now = Date.now();
    let bucket = this.buckets.get(route);
    if (!bucket) {
      bucket = {
        tokens: this.capacity,
        lastRefillMs: now,
        lastSeenMs: now,
      };
      this.buckets.set(route, bucket);
    }
    // Refill: 1 token every `refillIntervalMs` since lastRefillMs,
    // capped at capacity. The refill time is snapped to the last
    // tick boundary so partial-interval progress carries forward
    // across calls.
    const elapsed = Math.max(0, now - bucket.lastRefillMs);
    const tokensAfterRefill = Math.min(
      this.capacity,
      bucket.tokens + Math.floor(elapsed / this.refillIntervalMs),
    );
    bucket.lastRefillMs = now - (elapsed % this.refillIntervalMs);
    bucket.lastSeenMs = now;

    if (tokensAfterRefill < 1) {
      bucket.tokens = tokensAfterRefill;
      const retryAfterMs =
        this.refillIntervalMs - (elapsed % this.refillIntervalMs);
      return {
        allowed: false,
        remaining: 0,
        limit: this.capacity,
        retryAfterMs,
      };
    }
    bucket.tokens = tokensAfterRefill - 1;
    this.maybeStartSweep();
    return {
      allowed: true,
      remaining: bucket.tokens,
      limit: this.capacity,
      retryAfterMs: 0,
    };
  }

  private sweep(): void {
    const cutoff = Date.now() - IDLE_TTL_MS;
    for (const [k, b] of this.buckets) {
      if (b.lastSeenMs < cutoff) this.buckets.delete(k);
    }
  }

  private maybeStartSweep(): void {
    if (this.sweepTimer) return;
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
  }
}

// Singleton so the buckets persist across route invocations.
export const internalRouteRateLimit = new InternalRouteRateLimiter();

// =============================================================
// Optional IP allowlist.
//
// `INTERNAL_ROUTE_ALLOWED_IPS` is a comma-separated list of CIDR
// ranges (e.g. "10.0.0.0/8,127.0.0.1/32,::1/128"). The
// `ipMatchesAllowlist(ip, cidrList)` helper returns true if the IP
// is in any of the ranges. We do NOT pull in a CIDR library — the
// IPv4 / IPv6 logic is small enough to inline. IPv6 range matching
// is best-effort (single-prefix check, no subnet mask math for
// full v6 ranges); the typical use case is /128 or /64 in trusted
// k8s clusters.
// =============================================================

export function parseCidrList(envValue: string | undefined): string[] {
  if (!envValue) return [];
  return envValue
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function ipToBigInt(ip: string): bigint | null {
  // IPv4: "a.b.c.d" → ((a<<24) | (b<<16) | (c<<8) | d)
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const parts = v4.slice(1).map((s) => Number(s));
    if (parts.some((p) => !Number.isFinite(p) || p < 0 || p > 255)) return null;
    // BigInt(...) constructor works on every TS target (vs. `n` literals
    // which require ES2020+). The schema is Postgres-only, runtime is
    // Node 22+ which supports BigInt natively.
    return (
      BigInt(parts[0]) * BigInt(16777216) +
      BigInt(parts[1]) * BigInt(65536) +
      BigInt(parts[2]) * BigInt(256) +
      BigInt(parts[3])
    );
  }
  // IPv6: 8 groups of 1-4 hex digits. Best-effort parsing — we
  // only need a "is this in /64" check for the trusted-cluster use
  // case, so a simplified full-form parser is fine.
  const v6 = /^[0-9a-f:]+$/i.exec(ip);
  if (v6 && ip.includes(":")) {
    // Normalize :: → groups of 0
    const halves = ip.split("::");
    if (halves.length > 2) return null;
    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves[1] ? halves[1].split(":") : [];
    const missing = 8 - left.length - right.length;
    if (missing < 0) return null;
    const full = [
      ...left,
      ...Array(missing).fill("0"),
      ...right,
    ];
    if (full.length !== 8) return null;
    let acc = BigInt(0);
    for (const group of full) {
      if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
      acc = acc * BigInt(65536) + BigInt(parseInt(group || "0", 16));
    }
    return acc;
  }
  return null;
}

/**
 * Returns true if `ip` is in any of the CIDR ranges listed in
 * `cidrList`. Supports IPv4 + IPv6 with prefix-length. The IPv4
 * path is exact (full subnet math); the IPv6 path handles /128
 * (exact) and /64 (top 64 bits) — other lengths are best-effort.
 */
export function ipMatchesAllowlist(
  ip: string,
  cidrList: string[],
): boolean {
  if (cidrList.length === 0) return true; // no allowlist = open
  const ipNum = ipToBigInt(ip);
  if (ipNum === null) return false;
  for (const cidr of cidrList) {
    const [range, prefixStr] = cidr.split("/");
    const prefix = Number(prefixStr ?? "32");
    if (!Number.isFinite(prefix) || prefix < 0) continue;
    const rangeNum = ipToBigInt(range);
    if (rangeNum === null) continue;
    // Compare top `prefix` bits
    const totalBits = ip.includes(":") ? 128 : 32;
    if (prefix === 0) return true;
    if (prefix > totalBits) continue;
    const shift = BigInt(totalBits - prefix);
    if ((ipNum >> shift) === (rangeNum >> shift)) return true;
  }
  return false;
}
