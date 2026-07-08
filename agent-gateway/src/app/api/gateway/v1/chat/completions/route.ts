import { NextRequest, NextResponse } from "next/server";

import { withMetrics } from "@/instrumentation";
import { authenticateBearer } from "@/lib/api-key-auth";
import { logger } from "@/lib/logger";
import {
  gatewayProxyDurationSeconds,
  rateLimitDecisionsTotal,
} from "@/lib/metrics";
import { proxyManager, ProxyError } from "@/lib/proxy";
import { rateLimit } from "@/lib/rate-limit";
import { logUsage } from "@/lib/usage";
import { chatRequestSchema } from "@/lib/validation/gateway";

// =============================================================
// POST /api/gateway/v1/chat/completions  (T5.2 + T5.3 + T5.4 + T5.5)
//
// Pipeline (run in order, each step short-circuits on failure):
//   1. Bearer auth (`authenticateBearer`) → resolves client_id.
//   2. Per-API-key rate-limit (`rateLimit.consume`) → 429 if denied.
//   3. Zod-validate body (`chatRequestSchema`).
//   4. Proxy (`proxyManager.route`) → fetch Hermes, return Response.
//   5. Fire-and-forget usage logging (best-effort).
//
// Hermes errors (5xx), connection refused, timeouts → remapped via
// STATUS_FROM_PROXY → 502/503/504/500. Auth errors → 401.
// =============================================================

// Map ProxyError.code → HTTP status. Mirrors the AGENTS.md rule
// that single-source-of-truth error tables live in dedicated
// modules (cf. docker-error-response.ts). Keep this `satisfies`
// constraint tight so adding a new code without updating this table
// fails tsc.
const STATUS_FROM_PROXY = {
  CONTAINER_NOT_RUNNING: 503,
  CONFIG_NOT_FOUND: 503,
  CONFIG_INVALID: 500,
  TIMEOUT: 504,
  NETWORK_ERROR: 502,
  UNKNOWN: 500,
} satisfies Record<ProxyError["code"], number>;

const AUTH_STATUS: Record<string, number> = {
  missing: 401,
  malformed: 400,
  unknown: 401,
  inactive: 401,
  expired: 401,
  "scope-missing": 403,
};

export const POST = (request: NextRequest): Promise<Response> =>
  withMetrics(request, () => chatCompletionsPost(request));

async function chatCompletionsPost(request: NextRequest) {
  // 1. Auth — resolves client_id from the Bearer key (rule #4: never
  //    hardcode).
  const auth = await authenticateBearer(request.headers.get("authorization"));
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error, detail: auth.detail ?? null, code: "AUTH" },
      { status: AUTH_STATUS[auth.error] ?? 401 },
    );
  }

  // 2. Rate limit — ahead of any I/O. Async since Phase 11 (the in-memory
  //    limiter resolves to an immediate Promise, the Redis limiter is a
  //    single Lua round-trip; both stay well under the gateway's own
  //    upstream-call latency to Hermes). See AGENTS.md rule #17 + #52.
  const rl = await rateLimit.consume(
    auth.client.apiKeyId,
    auth.client.rateLimitRpm,
  );
  // Phase 13 — instrument every rate-limit decision (allow/deny) for
  // the Prometheus scrape. Cardinality is bounded because the only
  // label is `result` (allowed | denied).
  rateLimitDecisionsTotal.inc({
    result: rl.allowed ? "allowed" : "denied",
  });
  if (!rl.allowed) {
    const retryAfterSec = Math.max(1, Math.ceil(rl.retryAfterMs / 1000));
    return NextResponse.json(
      {
        error: "rate-limit-exceeded",
        code: "RATE_LIMIT",
        limit: rl.limit,
        retryAfterMs: rl.retryAfterMs,
      },
      {
        status: 429,
        headers: {
          "Retry-After": retryAfterSec.toString(),
          "X-RateLimit-Limit": rl.limit.toString(),
          "X-RateLimit-Remaining": "0",
        },
      },
    );
  }

  // 3. Validate — body must be OpenAI-compat chat request.
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid-json", code: "VALIDATION" },
      { status: 400 },
    );
  }
  const parsed = chatRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid-body",
        code: "VALIDATION",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }
  const body = parsed.data;

  // 4. Proxy — Hermes speaks OpenAI compat. We pass through either JSON
  //    or text/event-stream byte-for-byte. Phase 13 wraps the
  //    upstream call in a histogram observer for the
  //    `agw_gateway_proxy_duration_seconds` metric.
  let response: Response;
  const proxyStart = process.hrtime.bigint();
  try {
    response = await proxyManager.route({
      ctx: { clientId: auth.client.id, clientSlug: auth.client.slug },
      body,
      isStream: body.stream === true,
      requestSignal: request.signal,
    });
  } catch (err) {
    const elapsedSec = Number(process.hrtime.bigint() - proxyStart) / 1e9;
    gatewayProxyDurationSeconds.observe(
      { status: "5xx" },
      elapsedSec,
    );
    if (err instanceof ProxyError) {
      // Best-effort error accounting.
      void logUsage({
        clientId: auth.client.id,
        model: body.model,
        isStream: body.stream === true,
        isError: true,
        usage: undefined,
      });
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: STATUS_FROM_PROXY[err.code] },
      );
    }
    logger.error("proxy route unhandled error", { err: String(err) });
    void logUsage({
      clientId: auth.client.id,
      model: body.model,
      isStream: body.stream === true,
      isError: true,
      usage: undefined,
    });
    return NextResponse.json(
      { error: "internal error", code: "UNKNOWN" },
      { status: 500 },
    );
  }
  // Record the proxy duration for the success path. Group status
  // into a small bucket to keep cardinality bounded.
  {
    const elapsedSec = Number(process.hrtime.bigint() - proxyStart) / 1e9;
    const bucket =
      response.status >= 200 && response.status < 300
        ? "2xx"
        : response.status >= 400 && response.status < 500
          ? "4xx"
          : "5xx";
    gatewayProxyDurationSeconds.observe({ status: bucket }, elapsedSec);
  }

  // 5. Usage accounting — different code paths for streams vs. JSON.
  //    For streams we don't know the token count without parsing SSE
  //    frames (incremental work for Phase 11). We at least stamp that
  //    a request happened.
  if (body.stream === true) {
    void logUsage({
      clientId: auth.client.id,
      model: body.model,
      isStream: true,
      isError: !response.ok,
      usage: undefined,
    });
    return response;
  }

  // Non-stream: buffer to extract `usage` from the JSON body, then
  // re-emit with the same status / headers.
  const text = await response.text();
  let usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | undefined;
  try {
    const parsedJson = JSON.parse(text) as {
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    usage = parsedJson.usage;
  } catch {
    // Body wasn't JSON (e.g. Hermes returned an SSE chunk despite
    // `stream: false`). Log without usage.
  }
  void logUsage({
    clientId: auth.client.id,
    model: body.model,
    isStream: false,
    isError: !response.ok,
    usage,
  });

  return new Response(text, {
    status: response.status,
    headers: response.headers,
  });
}
