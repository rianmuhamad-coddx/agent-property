import { NextResponse, type NextRequest } from "next/server";
import { withMetrics } from "@/instrumentation";
import { withRequestContext } from "@/lib/request-context";

// =============================================================
// Phase 13 — liveness probe.
//
// Always returns 200 if the Node process is alive. NO external
// dependencies are checked here (DB, Redis, Docker) — those are
// checked in `/api/health/ready`. The split is intentional: a
// liveness probe that fails on Redis would cause k8s to restart
// the pod, which is the wrong reaction to a transient Redis blip.
// Use:
//   - /api/health      → liveness (process up?)
//   - /api/health/ready → readiness (deps up?)
// =============================================================

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = (request: NextRequest): Promise<Response> =>
  withMetrics(request, () => healthGet());

async function healthGet(): Promise<NextResponse> {
  const requestId = crypto.randomUUID();
  return withRequestContext(
    { requestId, method: "GET", path: "/api/health" },
    async () => {
      return NextResponse.json(
        {
          status: "ok",
          uptime: process.uptime(),
          pid: process.pid,
          node: process.version,
        },
        {
          status: 200,
          headers: {
            "cache-control": "no-store",
            "x-request-id": requestId,
          },
        },
      );
    },
  );
}
