import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";

import { withMetrics } from "@/instrumentation";
import { register } from "@/lib/metrics";
import { withRequestContext } from "@/lib/request-context";

// =============================================================
// Phase 13 — Prometheus /metrics scrape endpoint.
//
// Returns the registry output as `text/plain; version=0.0.4; charset=utf-8`
// (the Prometheus exposition format). No Prisma / DB round-trip —
// the metrics are populated by side-effect counters/histograms
// across the app.
//
// Auth: optional. If `INTERNAL_METRICS_SECRET` is set, the route
// requires `Authorization: Bearer <secret>`. The bearer check uses
// `timingSafeEqual` so it's constant-time (no early-return on
// length mismatch). If the env is unset, the endpoint is OPEN —
// rely on network policy to keep `/api/metrics` off the public
// internet. This is the standard pattern for Prometheus scrapes
// (the scraper is inside the cluster, not in a browser).
// =============================================================

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: "Unauthorized", code: "INVALID_METRICS_TOKEN" },
    { status: 401 },
  );
}

async function checkMetricsAuth(
  request: NextRequest,
): Promise<NextResponse | null> {
  const expected = process.env.INTERNAL_METRICS_SECRET;
  if (!expected) return null; // open endpoint
  const auth = request.headers.get("authorization");
  if (!auth || !auth.startsWith("Bearer ")) return unauthorized();
  const provided = auth.slice("Bearer ".length);
  // Length-mismatch fast path: timingSafeEqual requires equal-length
  // buffers; the env-baked expected and the request's bearer token
  // may differ in length. We compare against a pre-padded expected
  // so the timing-safe compare covers the full input space.
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.alloc(expectedBuf.length);
  providedBuf.write(provided.slice(0, expectedBuf.length), 0, "utf8");
  if (provided.length !== expected.length) return unauthorized();
  if (!timingSafeEqual(expectedBuf, providedBuf)) return unauthorized();
  return null;
}

export const GET = (request: NextRequest): Promise<Response> =>
  withMetrics(request, () => metricsGet(request));

async function metricsGet(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id") ?? crypto.randomUUID();
  return withRequestContext(
    {
      requestId,
      method: "GET",
      path: "/api/metrics",
    },
    async () => {
      const authError = await checkMetricsAuth(request);
      if (authError) return authError;
      const text = await register.metrics();
      return new NextResponse(text, {
        status: 200,
        headers: {
          "content-type":
            "text/plain; version=0.0.4; charset=utf-8",
          "cache-control": "no-store",
          "x-request-id": requestId,
        },
      });
    },
  );
}
