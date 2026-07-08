import { Counter, Histogram, Registry, collectDefaultMetrics } from "prom-client";

// =============================================================
// Phase 13 — Prometheus metrics registry (singleton).
//
// All metric definitions live here so cardinality is bounded and
// labels are consistent across call sites. The `/api/metrics`
// route imports `register` to render the scrape output.
//
// Cardinality discipline:
//   - `route` is the request path WITH UUIDs and hex strings
//     normalized to `:id` (see `instrumentation.ts`).
//   - `model` is bounded to the small set of providers the gateway
//     proxies (gpt-4o, gpt-4o-mini, hermes-3, etc.). Future models
//     must be added to the allowlist; an unknown model falls into
//     the `other` bucket to keep cardinality bounded.
//   - `event_type` is the validated Zod eventType enum, bounded.
//   - `outcome` is a small set of string literals.
//
// NEVER use `clientId`, `apiKeyId`, `webhookEventId`, raw URLs,
// or any other high-cardinality value as a label — those go in
// logs only.
// =============================================================

export const register = new Registry();

collectDefaultMetrics({
  register,
  prefix: "agw_",
});

/**
 * Total HTTP requests handled by Next.js, regardless of route.
 * Labels: `method`, `route` (normalized), `status` (grouped: 2xx, 3xx, 4xx, 5xx).
 */
export const httpRequestsTotal = new Counter({
  name: "agw_http_requests_total",
  help: "Total HTTP requests handled by the agent-gateway Next.js process.",
  labelNames: ["method", "route", "status"] as const,
  registers: [register],
});

/**
 * HTTP request duration in seconds. Labels match `http_requests_total`.
 */
export const httpRequestDurationSeconds = new Histogram({
  name: "agw_http_request_duration_seconds",
  help: "HTTP request duration in seconds.",
  labelNames: ["method", "route", "status"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [register],
});

/**
 * Webhook event outcomes from the dispatcher. Labels: `event_type` (validated
 * enum), `outcome` (processed | duplicate | queued_for_retry | terminal).
 */
export const webhookEventsTotal = new Counter({
  name: "agw_webhook_events_total",
  help: "Webhook events processed by the dispatcher, by event type and outcome.",
  labelNames: ["event_type", "outcome"] as const,
  registers: [register],
});

/**
 * Rate limit decisions from the gateway. Labels: `result` (allowed | denied).
 */
export const rateLimitDecisionsTotal = new Counter({
  name: "agw_rate_limit_decisions_total",
  help: "Rate-limit decisions, allowed vs denied.",
  labelNames: ["result"] as const,
  registers: [register],
});

/**
 * Gateway chat-completion upstream call duration. Labels: `status` (2xx | 4xx | 5xx | timeout).
 */
export const gatewayProxyDurationSeconds = new Histogram({
  name: "agw_gateway_proxy_duration_seconds",
  help: "Upstream Hermes / OpenAI proxy call duration in seconds.",
  labelNames: ["status"] as const,
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
  registers: [register],
});
