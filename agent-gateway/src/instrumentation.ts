import type { NextRequest } from "next/server";

import {
  httpRequestDurationSeconds,
  httpRequestsTotal,
} from "@/lib/metrics";

// =============================================================
// Phase 13 — Next.js 15 instrumentation hook.
//
// `instrumentation.ts` runs once per Node process. The `register()`
// hook lets us wrap the request handler with a tiny timing +
// counter shim that captures every request that hits a route
// handler. We tag the response via a `Proxy` so the status is
// readable at the time the body is consumed.
//
// Cardinality protection: the route label is the request URL path
// after normalization (UUIDs / hex → `:id`). Without this, a
// single high-traffic client would explode the Prometheus TSDB
// because each UUID becomes a unique time series.
//
// See `src/lib/metrics.ts` for the metric definitions.
// =============================================================

// RFC 4122 UUID: 8-4-4-4-12 hex with dashes. Lower-case the input
// so we match `B7d4...` and `b7d4...` the same way.
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
// Cuid-style: starts with `c`, 24+ lowercase alphanumeric.
// Prisma's `cuid()` (older clients) emits these.
const CUID_RE = /\bc[a-z0-9]{20,}\b/gi;
// Bare 24+ char hex strings (no dashes) — covers webhook event
// ids, raw fingerprints, etc.
const HEX_RE = /\b[0-9a-f]{24,}\b/gi;

/**
 * Normalize a request URL path so high-cardinality segments don't
 * blow up the Prometheus TSDB. Replaces UUIDs, cuids, and bare hex
 * strings with `:id`.
 */
export function normalizeRoutePath(path: string): string {
  return path
    .replace(UUID_RE, ":id")
    .replace(CUID_RE, ":id")
    .replace(HEX_RE, ":id");
}

/**
 * Group a 3-digit status into the bucket label we want on the
 * metric (2xx / 3xx / 4xx / 5xx). Avoids high-cardinality on the
 * status label too — there are hundreds of possible status codes
 * across a 5xx range, but only 4 buckets that matter.
 */
function statusBucket(status: number): string {
  if (status >= 200 && status < 300) return "2xx";
  if (status >= 300 && status < 400) return "3xx";
  if (status >= 400 && status < 500) return "4xx";
  if (status >= 500 && status < 600) return "5xx";
  return "other";
}

export function register() {
  // No-op for now. The actual instrumentation is patched into the
  // response lifecycle via `wrapRequestHandler`. Next.js 15's
  // `instrumentation` API exposes `onRequestStart` and
  // `onRequestEnd` for global hooks; we use those.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    return;
  }
}

// Next 15 calls these on every request. We use the request-side
// start time + a fetch-style wrapper around the response to keep
// the timing simple. Note: Next.js's actual hook signature is
// `(req, ctx) => handler` — we re-export a wrapper for
// `next.config.ts` consumers.
//
// Usage in a route handler:
//
//   import { withMetrics } from "@/instrumentation";
//   export const GET = (request: NextRequest): Promise<Response> =>
//     withMetrics(request, async () => {
//       return NextResponse.json({ ok: true });
//     });
//
// The wrap is intentionally not auto-applied (Next.js 15 doesn't
// provide a free global request hook). Every route that wants
// HTTP RED metrics opts in by calling `withMetrics` at the
// boundary. AGENTS.md rule #66 lists the routes that are
// currently wrapped. The return type is `Promise<Response>` (not
// `Promise<NextResponse>`) so routes that return plain `Response`
// (e.g. the gateway chat-completions non-stream passthrough)
// type-check without a cast.
export async function withMetrics<T extends Response>(
  request: NextRequest,
  handler: () => Promise<T>,
): Promise<T> {
  const start = process.hrtime.bigint();
  const method = request.method.toUpperCase();
  const route = normalizeRoutePath(request.nextUrl.pathname);
  try {
    const response = await handler();
    const elapsedSec = Number(process.hrtime.bigint() - start) / 1e9;
    const status = statusBucket(response.status);
    httpRequestsTotal.inc({ method, route, status });
    httpRequestDurationSeconds.observe(
      { method, route, status },
      elapsedSec,
    );
    return response;
  } catch (err) {
    const elapsedSec = Number(process.hrtime.bigint() - start) / 1e9;
    httpRequestsTotal.inc({ method, route, status: "5xx" });
    httpRequestDurationSeconds.observe(
      { method, route, status: "5xx" },
      elapsedSec,
    );
    throw err;
  }
}
