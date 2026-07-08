import { timingSafeEqual } from "node:crypto";

import { NextRequest, NextResponse } from "next/server";

import { internalRouteRateLimit, parseCidrList, ipMatchesAllowlist } from "@/lib/rate-limit/internal-secret";
import {
  processPendingWebhooks,
  pruneOldWebhookEvents,
  webhookRetryStats,
} from "@/lib/reprocess-webhooks";
import { pruneOptionsSchema } from "@/lib/validation/webhook-events";

// =============================================================
// POST/GET /api/internal/webhooks/reprocess  (Phase 11 + Phase 14)
//
// Admin/cron entry for the webhook reprocessor. Two call shapes:
//   1. POST with `Authorization: Bearer $INTERNAL_CRON_SECRET`
//      body { batchSize?: number, stopOnFirstNotDue?: boolean,
//             pruneOnly?: boolean, retentionDays?: number,
//             batchSize?: number }
//      returns either the ReprocessSummary OR the
//      RetentionSweepResult (when pruneOnly=true).
//   2. GET (no body) — convenience for Vercel Cron / kubectl
//      CronJob / systemd timer generators that only support GET.
//      `?pruneOnly=true` on the query string runs the retention
//      sweep instead of the dispatcher.
//
// Auth (Phase 14, layered):
//   1. If `INTERNAL_ROUTE_ALLOWED_IPS` is set, the request's
//      remote IP must be in one of the CIDR ranges. Non-matching
//      IPs get 401 BEFORE the bucket is touched.
//   2. Per-route token bucket (capacity=10, refill=1 token/10s)
//      caps the rate. A leaked secret is throttled to 6 req/min.
//   3. If `INTERNAL_CRON_SECRET` is unset → 503 (this route must
//      not be reachable in production without a secret).
//   4. Bearer check on the header. Constant-time comparison.
//
// The processor is idempotent: re-running within seconds is harmless
// because `dispatchWebhookEvent` reads the latest `next_retry_at`
// from the row before deciding whether to fire.
// =============================================================

const ROUTE_KEY = "/api/internal/webhooks/reprocess";

function unauthorized(reason: string) {
  return NextResponse.json({ error: reason, code: "UNAUTHORIZED" }, { status: 401 });
}

function tooManyRequests(retryAfterMs: number) {
  return NextResponse.json(
    {
      error: "rate-limit-exceeded",
      code: "RATE_LIMIT",
      retryAfterMs,
    },
    {
      status: 429,
      headers: { "Retry-After": Math.max(1, Math.ceil(retryAfterMs / 1000)).toString() },
    },
  );
}

function getClientIp(request: NextRequest): string {
  // x-forwarded-for is set by the Vercel / reverse-proxy edge; the
  // leftmost IP is the original client. Fall back to the
  // connection's remote address when behind a single-hop setup.
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = request.headers.get("x-real-ip");
  if (real) return real.trim();
  // Last resort: an empty string. The allowlist helper returns
  // false for empty IPs so this still rejects safely.
  return "";
}

async function checkIpAllowlist(request: NextRequest): Promise<NextResponse | null> {
  const allowlist = parseCidrList(
    process.env.INTERNAL_ROUTE_ALLOWED_IPS,
  );
  if (allowlist.length === 0) return null; // no allowlist = open
  const ip = getClientIp(request);
  if (!ipMatchesAllowlist(ip, allowlist)) {
    return NextResponse.json(
      {
        error: "ip-not-allowed",
        code: "FORBIDDEN",
        detail: { ip },
      },
      { status: 403 },
    );
  }
  return null;
}

async function handle(request: NextRequest, withBody: boolean) {
  // Phase 14 — IP allowlist first. A leaked secret from a
  // non-allowed IP is rejected before the bucket is touched.
  const ipError = await checkIpAllowlist(request);
  if (ipError) return ipError;

  // Phase 14 — per-route token bucket. Throttles DoS attempts
  // from any caller (including matching IPs) to 6 req/min.
  const rl = await internalRouteRateLimit.consume(ROUTE_KEY);
  if (!rl.allowed) return tooManyRequests(rl.retryAfterMs);

  const expectedSecret = process.env.INTERNAL_CRON_SECRET?.trim();
  if (!expectedSecret) {
    return NextResponse.json(
      {
        error:
          "INTERNAL_CRON_SECRET is not configured; this endpoint is disabled.",
        code: "DISABLED",
      },
      { status: 503 },
    );
  }

  const auth = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/.exec(auth);
  const presented = match?.[1]?.trim() ?? "";
  if (!presented) return unauthorized("missing-bearer");

  // Constant-time comparison of fixed-length secrets. Equal-length
  // check first to avoid timingSafeEqual throwing, then compare.
  const a = Buffer.from(presented, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  if (a.length !== b.length) return unauthorized("invalid-secret");
  const ok = timingSafeEqual(a, b);
  if (!ok) return unauthorized("invalid-secret");

  // Phase 14 — ?pruneOnly=true or POST body { pruneOnly: true }
  // runs the retention sweep instead of the dispatcher.
  const url = new URL(request.url);
  const queryPruneOnly = url.searchParams.get("pruneOnly") === "true";

  let pruneOnly = queryPruneOnly;
  let batchSize: number | undefined;
  let stopOnFirstNotDue: boolean | undefined;
  let retentionDays: number | undefined;
  let pruneBatchSize: number | undefined;

  if (withBody) {
    try {
      const raw = (await request.json()) as {
        batchSize?: number;
        stopOnFirstNotDue?: boolean;
        pruneOnly?: boolean;
        retentionDays?: number;
      };
      if (typeof raw.batchSize === "number" && Number.isFinite(raw.batchSize)) {
        batchSize = Math.min(Math.max(raw.batchSize, 1), 500);
      }
      if (typeof raw.stopOnFirstNotDue === "boolean") {
        stopOnFirstNotDue = raw.stopOnFirstNotDue;
      }
      if (typeof raw.pruneOnly === "boolean") pruneOnly = raw.pruneOnly;
      if (typeof raw.retentionDays === "number" && Number.isFinite(raw.retentionDays)) {
        retentionDays = raw.retentionDays;
      }
    } catch {
      // Tolerate empty bodies / non-JSON on POST.
    }
  }

  if (pruneOnly) {
    // Env-overridable default (90 days) + body override.
    const envRetention = Number(
      process.env.WEBHOOK_EVENTS_RETENTION_DAYS ?? "90",
    );
    const merged = {
      retentionDays: retentionDays ?? (Number.isFinite(envRetention) ? envRetention : 90),
      batchSize: pruneBatchSize ?? 1000,
    };
    const parsed = pruneOptionsSchema.safeParse(merged);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "invalid-prune-options",
          code: "VALIDATION",
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }
    const sweep = await pruneOldWebhookEvents(parsed.data);
    return NextResponse.json({ sweep });
  }

  const summary = await processPendingWebhooks({
    ...(batchSize !== undefined ? { batchSize } : {}),
    ...(stopOnFirstNotDue !== undefined ? { stopOnFirstNotDue } : {}),
  });

  // Stats sideband so a GET caller (e.g. an alert checker) can
  // summarise without an extra round-trip.
  const stats = await webhookRetryStats();
  return NextResponse.json({ summary, stats });
}

export async function POST(request: NextRequest) {
  return handle(request, true);
}

export async function GET(request: NextRequest) {
  return handle(request, false);
}
