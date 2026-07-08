# AGENTS.md — AI Assistant Context & Rules

> **For:** Freebuff / Codebuff / any AI coding assistant  
> **Project:** Agent Gateway — Agency AI Agent Provisioning Platform  
> **Last Updated:** 2026-07-08

---

## Project Overview

This is the **Agent Gateway** — an internal platform for an agency that provides AI agent development services. The gateway orchestrates per-client Hermes Agent Docker containers, routes API calls, logs conversations, and provides an internal dashboard for agency staff.

---

## Current Build Phase

**Phase 0: Repository & Environment Setup** ✓ DONE (2026-07-08)
**Phase 1: Database & Prisma Schema** ✓ DONE (2026-07-08)
**Phase 2: Authentication & Authorization** ✓ DONE (2026-07-08)
**Phase 3: Client Management API** ✓ DONE (2026-07-08)
**Phase 4: Docker Container Manager (dockerode)** ✓ DONE (2026-07-08)
**Phase 5: API Gateway Routing (ProxyManager)** ✓ DONE (2026-07-08)
**Phase 6: Webhook Integration (HMAC + processor)** ✓ DONE (2026-07-08)
**Phase 7: Conversation & Message APIs** ✓ DONE (2026-07-08)
**Phase 8: Skill Management API** ✓ DONE (2026-07-08)
**Phase 9: Internal Dashboard — Core Pages** ✓ DONE (2026-07-08)
**Phase 10: Internal Dashboard — Interactions & Polish** ✓ DONE (2026-07-08)
**Phase 11: Usage Tracking & Logging (Webhook Reprocessor + Redis Rate-limiter + tsvector Search Index)** ✓ DONE (2026-07-08)
**Phase 12: API Keys Management (`agw_` + 32 hex keys, POST/GET/PATCH/DELETE, plaintext-once, per-key rpm)** ✓ DONE (2026-07-08)
**Phase 13: Monitoring & Observability (Prometheus /metrics, JSON logs + correlation IDs, /api/health split, per-model cost from usage_logs.modelBreakdown, Webhook Retry widget)** ✓ DONE (2026-07-08)
**Phase 14: Production Hardening (webhook_events retention, ErrorCard onRetry wiring, internal route rate-limit, admin /api/webhooks/events listing)** ✓ DONE (2026-07-08)
**Phase 15: Per-Model Cost Tracking & Usage Insights (usage_costs table + rollup cron, STORED cost baseline, forecast chart with clamped regression, /api/clients/[id]/costs admin-readable, DeepSeek-V3 model support)** ✓ DONE (2026-07-08)
**Phase 16: Cost Budget Alerts & Per-Client Spend Limits (configurable spend caps, email + webhook notifications on exceed, dashboard widget)** ← NEXT

> Update this section after completing each phase from `TASKS.md`.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Framework** | Next.js 15 (App Router) |
| **Language** | TypeScript (strict mode) |
| **Database ORM** | Prisma |
| **Database** | PostgreSQL 16 |
| **Docker SDK** | Dockerode |
| **HTTP Proxy** | http-proxy (legacy stub only — Phase 5 uses native `fetch()` for streaming) |
| **UI Components** | shadcn/ui + TailwindCSS |
| **Auth** | NextAuth.js v5 (Auth.js) — Credentials + JWT, no DB adapter |
| **Validation** | Zod |
| **Full-text search** | PostgreSQL `to_tsvector` + `plainto_tsquery` (Phase 11 — indexed `messages.content_tsv` GENERATED STORED column + GIN index; legacy inline path kept as dev fallback) |
| **Package Manager** | npm |

---

## Mandatory Rules

### Before Building Any Feature

1. **Read the architecture docs first.** Always read `ARCHITECTURE.md` and `SCHEMA.md` before writing code for a new feature. These define the system design and data model. Do not deviate without justification.

2. **Read `TASKS.md`** to understand where we are in the build process and what has already been completed.

3. **Read relevant Prisma schema** (`prisma/schema.prisma`) to understand the current database models before adding new ones.

### During Development

4. **NEVER hardcode `client_id`.** All logic must resolve the client dynamically from the API key, request context, URL parameter, or webhook payload (`clientId` field = the kebab-case `Client.slug`). There are no exceptions.

5. **All API routes must validate inputs with Zod.** Define Zod schemas alongside route handlers. Reuse schemas where possible.

6. **Auth split (Phase 2 + 5)**: dashboard routes authenticate via NextAuth session (`@/lib/auth` → `auth()` from server components). Gateway routes authenticate via `Authorization: Bearer <key>` (`authenticateBearer` from `@/lib/api-key-auth`). Webhook routes (Phase 6+) authenticate via `X-Signature` HMAC only — no dashboard session, no Bearer key.

7. **Prisma is the single source of truth for the database schema.** Never write raw SQL migrations — use `prisma db push` (Phase 1+) or `prisma migrate dev` (once Docker is up).

8. **Follow the existing project structure.** New files go in the appropriate `src/` subdirectory. API routes in `src/app/api/`, dashboard pages in `src/app/dashboard/`, shared lib in `src/lib/`.

9. **Use the existing component library.** Check `src/components/ui/` for shadcn/ui components before creating new ones.

10. **TypeScript strict mode is on.** All functions must have proper return types. No `any` types except where truly unavoidable (document why).

### Docker Interaction Rules

11. **Never run Docker commands via shell.** Always use `dockerode` through the `DockerManager` class in `src/lib/docker.ts`.

12. **Container operations (create/start/stop/remove) are asynchronous.** Always handle errors explicitly and update the database status accordingly.

13. **Never expose the Docker socket to the internet.** Docker management happens server-side only.

14. **All Docker lifecycle routes (`/api/clients/[id]/instance/*`) call `requireSession()` first.** The route handler maps `DockerManagerError.code` to HTTP status via `@/lib/docker-error-response` — never reimplement that table.

15. **Phase 4 lifecycle semantics — preserve in every new method added to `DockerManager`:**
    - `start`/`stop`/`restart`/`remove` are **idempotent** (already-running / already-stopped / already-gone → 200 with the row normalized, never an error to the caller).
    - `createInstance` must clean up **both `destroyed` AND `error`** stale rows before re-inserting — otherwise the `HermesInstance.clientId @unique` constraint will block retries (P2002 → `INSTANCE_EXISTS`).
    - HTTP health probe prefers `internalIp:CONTAINER_API_PORT` (bridge network) and falls back to `127.0.0.1:${hostPort}` (single-host dev).
    - The DB-stored `configYaml` has `API_SERVER_KEY` redacted to `<managed>`; the bind-mount target on disk holds the real value.
    - The container env MUST include `WEBHOOK_SECRET=${process.env.WEBHOOK_SECRET ?? ""}` so Hermes can sign outbound events.

### Gateway Routing Rules (Phase 5)

16. **All `/api/gateway/*` routes authenticate via `authenticateBearer`** (NOT `requireSession`). The Bearer key resolves the client_id dynamically (rule #4).

17. **Rate-limit BEFORE any I/O.** `rateLimit.consume(apiKeyId, rpm)` is intentionally synchronous (no `await`) so the check happens ahead of the DB lookup / fetch.

18. **Stream passthrough**: use Node 22+ native `fetch()` for the upstream call. `response.body` is a Web `ReadableStream` — pass straight through to the returned `Response` so SSE and JSON both flow without buffering.

19. **`ProxyManager.route` reads the per-tenant `config.yaml` from disk** to fetch the rotated `API_SERVER_KEY` (mtime-cached).

20. **Usage logging is fire-and-forget.** `logUsage` is called via `void` and never throws back into the response path.

### Webhook Rules (Phase 6)

21. **HMAC verification is fail-closed.** `/api/webhooks/hermes` rejects every request when `WEBHOOK_SECRET` env is unset.

22. **Read raw body BEFORE any parsing.** `request.text()` (or chunked reader) MUST be called before `JSON.parse(...)`. Premature parsing breaks byte-exact HMAC verification.

23. **Cap request body size.** Default 5 MB (`WEBHOOK_BODY_LIMIT_BYTES`). Reject 413 before reading.

24. **`webhook_events.processed = false` rows are the retry queue.** Phase 11's reprocessor picks these up. Only mark `processed=true` on terminal bad data, leave `processed=false` for transient errors so Phase 11 retries.

25. **Idempotency lives at JOIN keys, not the webhook_event row.** Hermes may re-deliver; the unique constraints `Conversation.(clientId, externalId)` and `Message.(conversationId, externalId)` are what make re-delivery safe.

### Conversation/Message API Rules (Phase 7)

26. **All `/api/conversations[/*]` routes call `requireSession()`.** Dashboard surface — never Bearer, never HMAC.

27. **Use the `take(limit+1) + hasMore` pagination trick.** Cheaper than a separate `COUNT(*)` query on chat-log tables at scale. Caps: 100/10000 for conversations, 200/10000 for messages, 100/1000 for search.

28. **Postgres full-text search uses `plainto_tsquery`, never `to_tsquery`** — `plainto_tsquery` ignores operator characters so user input with `&`/`|`/`!` doesn't blow up as a malformed query.

29. **All `$queryRaw` interpolations use Prisma tagged-template parameters** — `${value}` becomes a parameterized value, never string concatenation. Build dynamic WHERE clauses with `Prisma.join([...conditions], ' AND ')` so all values stay parameterized.

30. **Quote Postgres column aliases in $queryRaw with double quotes** — `AS "messageId"`. Without quotes Postgres folds unquoted identifiers to lowercase, breaking the camelCase TypeScript result typings.

31. **Use explicit if/else orderBy chains over `{ [sortBy]: sortDir }`** — Prisma's strict input types are tightened in minor versions; dynamic key indexing is a foot-gun. The union annotation documents the contract exactly.

### Auth.js v5 modules

32. **Do NOT augment `next-auth/jwt`** — module resolution differs across v5 minor releases. The `declare module "next-auth"` block augments `Session.user` and `User`. For `token.role`, use inline casts (`token as Record<string, unknown>`) in the `jwt` / `session` callbacks. The shared `Role` literal type lives in `src/lib/auth.ts`.

### Skill Management API Rules (Phase 8)

33. **All `/api/skills/*` and `/api/clients/[id]/skills/*` routes call `requireSession()`** — dashboard surface, never Bearer, never HMAC.

34. **`PATCH /api/skills/[id]` requires `version` (mandatory) AND at least one other field.** Per `SKILLS_SPEC` every version bump carries changes; a PATCH with only `version` is rejected by `updateSkillSchema`'s refine (`Object.keys(data).length > 1`).

35. **`DELETE /api/skills/[id]` ALWAYS soft-archives** (`isPublished = false`). The schema's `onDelete: Restrict` on `Skill → ClientSkill` makes hard-delete impossible while any `ClientSkill` row exists. Response shape is `{softArchived: true, activeAssignmentsAtArchive: number}` — never `{archived: true}` to avoid dashboard copy accidentally saying "permanently deleted".

36. **Use the `trueFalseToggle` schema helper for any "true"/"false" URL query param.** Never `z.coerce.boolean()` — `Boolean("false") === true` silently inverts the filter. Zod 3's `.default()` on a transform applies to the OUTPUT type, so use `.default(false)` (boolean), NOT `.default("false")` (string) — that triggers TS2769.

37. **POST `/api/clients/[id]/skills` re-activates inactive assignments** rather than creating a duplicate. The `(clientId, skillId)` `@@unique` constraint blocks the second; P2002 → 409 ALREADY_ASSIGNED catches the race. DELETE hard-deletes the row (operator intent is "remove"); PATCH only bumps `version` + optional fields.

### Internal Dashboard Rules (Phase 9)

38. **All `/dashboard/*` pages are server components.** They call `requireSession()` (rule #26) then read from `src/lib/dashboard-queries.ts` — never call Prisma directly. Client-only widgets (modal forms, sidebar nav, action buttons) are `\"use client\"` files that consume server actions from `src/lib/dashboard-actions.ts`. The only places that talk to Prisma in the dashboard are: the queries module, the API routes, and the actions module (via internal `fetch()`).

39. **Mutation routes go through `dashboard-actions.ts`'s `\"use server\"` actions**, each of which internally `fetch()`s the matching `/api/*` route with cookie forwarding + `cache: \"no-store\"` so Zod validation + auth + error mapping stay in one place. Pages never mutate Prisma directly. The one exception is the dashboard's own form actions (e.g. `<form action={archiveSkillAction}>` in skill detail) which still call the same actions for grep-ability.

40. **Use `tryQuery(fn, fallback)` from `dashboard-queries.ts`** for every Prisma read at the page boundary. A single Prisma failure should render partials (zero stat cards, empty lists, `ErrorCard` subcomponent) rather than 500 the entire page. `tryQuery` is the single source of truth for that fallback shape.

41. **URL search params are the source of truth for dashboard filter state.** Pages read `searchParams: Promise<Record<string, string | string[] | undefined>>` (Next.js 15 convention) and zod-validate; client filter components use `useTransition` + `router.push(`?a=b`)` to push new states. Pattern matched across Clients list, Skills library, Conversations list.

42. **Server actions invoked from client `onClick` handlers must NOT call `redirect()` mid-RPC.** `redirect(\"/dashboard/clients/${clientId}\")` from a server action fires `NEXT_REDIRECT` but the runtime rarely carries that signal back to a non-`useTransition` call site. Use `revalidatePath(\"/dashboard/clients/${clientId}\")` alone — the client detail page re-reads on the next render.

43. **Tier enum vocabulary is `basic | pro | enterprise`** (matches `prisma/schema.prisma`). Any seeded `starter` records need a one-time data migration before the dashboard goes to QA — capture in Phase 11 deferred list. Mismatched `starter`/`basic` rows cause silent filter/insert failures across phases.

44. **Conversation / message \"no results\" surfaces** use `<EmptyState>` (icon + title + description) rather than a plain `<p>`. `<ErrorCard>` is for thrown exceptions only. Pattern matched on `/dashboard/conversations/[id]` (empty thread), `/dashboard/clients/[id]` (no skills assigned).

45. **Dashboard client components do not pass `Date` objects across the server→client boundary** unless wrapped in a serializing helper. The pattern in this codebase is to convert to ISO strings before crossing, or to keep `Date` rendering inside server components. Avoid `Date.now()`-based relative-age calculations in client islands (they're static).

### Internal Dashboard Polish Rules (Phase 10)

46. **Loading skeletons live in `loading.tsx` per route segment**, mirroring the post-load UI shape. Next.js 15 conventions: `app/dashboard/loading.tsx` for `/dashboard`, `app/dashboard/clients/loading.tsx` for `/dashboard/clients`, and `app/dashboard/clients/[id]/loading.tsx` for the dynamic segment. Each `loading.tsx` returns a `<Skeleton>`-based placeholder — never a `<Spinner />` (admin audience expects pre-rendered shape parity). Wrap any expensive subcomponent in `<Suspense fallback={<SkeletonList />}>` if you want granular per-section loading.

47. **Sonner `<Toaster>` is mounted exactly once at the dashboard layout root** (`src/app/dashboard/layout.tsx`) with `richColors closeButton position="top-right"`. Never re-mount the `<Toaster>` in individual pages or sub-components. Any client island can `import { toast } from "sonner"` and call `toast.success / .error / .warning`. The packaged `<Toaster>` re-exports the Sonner provider configured to read `useTheme()` so it dark/light adapts automatically.

48. **All destructive mutations route through `<ConfirmButton>`** (src/components/dashboard/confirm-button.tsx) — that component is the only place `AlertDialog` is wrapped for destructive intent. Every ConfirmButton call site must specify `title` + `description` + `confirmLabel` + `intent="destructive"` + a `successMessage` (passed verbatim to `toast.success`). ConfirmButton internally wraps the action in `useTransition + try/catch` so cancel stays disabled while in flight AND `toast.error(err.message)` fires on failure. Use it for: instance Stop/Restart, Archive Client, Archive Skill, any future destructive flow.

49. **Real-time container polling uses `<AutoRefresh>`** (src/components/dashboard/auto-refresh.tsx) with default `intervalMs=10_000`. The sentinel renders nothing visible; the visible `<AutoRefreshBanner>` wrapper adds a pulsing dot + "refreshed Ns ago" label. Internally the polling `setInterval(() => router.refresh(), intervalMs)` lives in its OWN `useEffect` keyed on `[intervalMs, router]` — NOT bundled with the diff-detection effect. This separation prevents the interval from being torn down + recreated on every server snapshot change. Pass `onAfterRefresh` plus a `diff` comparator so HermesInstance status transitions (running ↔ error, provisioning → running) surface as Sonner `toast.warning` events.

50. **Dark mode is wired via `next-themes` with `attribute="class"`** matching the Tailwind v4 `@custom-variant dark (&:where(.dark, .dark *));` directive in `src/app/globals.css`. The `<ThemeProvider>` wrapper lives in `src/components/dashboard/theme-provider.tsx` with `defaultTheme="system" enableSystem`. The `<ThemeToggle>` in the header cycles `light → dark → system` and persists the operator's choice via `next-themes`' built-in localStorage. Every component in `src/components/dashboard/*` must support both light + dark color variants; no inline `dark:` class missing on a chrome surface (badge, card, nav, form input, button) is acceptable.

51. **Responsive shell:** the dashboard layout renders BOTH a desktop branch (`hidden md:grid md:grid-cols-[250px_1fr]`) AND a mobile branch (`md:hidden`) so the sidebar collapses to a `<Sheet>` opened via the hamburger `<MobileNavTrigger>` on `<md` viewports. Pages should expose BOTH a `<Table>` (`>=md`) and a `<CardList>` (`<md`) for any tabular data, toggled purely via Tailwind breakpoints — never via JavaScript runtime checks (which cause hydration jolts). The Phase 9 trade-off of rendering two Header trees is documented and accepted for MVP; a single-shell + viewport-aware trigger refactor is a Phase 13 polish candidate.

### Usage Tracking & Logging Rules (Phase 11) maintained by `prisma/sql/tsvector.sql`. Application code references it only via `$queryRaw` (the column is intentionally NOT in `schema.prisma` to keep Prisma's generated types clean). Apply the migration with `npm run db:apply-search-index` AFTER `prisma db push`. The `searchConversations` helper + `/api/conversations/search` route probe `information_schema.COLUMNS` with a 5 s TTL cache so dev DBs without the migration still work via inline `to_tsvector`.

53. **`idx_webhooks_retry_queue` is a partial index filtered on `processed=false`** maintained by `prisma/sql/retry-queue-index.sql` (NOT `schema.prisma`). Reason: `prisma db push` wraps every statement in an implicit transaction; `CREATE INDEX CONCURRENTLY` cannot run inside a transaction. Apply with `npm run db:apply-retry-index` AFTER `prisma db push`. The reprocessor's `WHERE processed=false AND ...` query is still fast against the unfiltered `idx_webhooks_processed` until the partial is in place.

54. **`dispatchWebhookEvent` uses compare-and-set on every mutation** — every `prisma.webhookEvent.update` was replaced by `prisma.webhookEvent.updateMany({ where: { id, processed: false[, attempts: previousAttempts] } })`. `count === 0` runs `classifyCasMiss(rowId)` which distinguishes a row raced by another worker (`duplicate`) from a row deleted out from under us (`event_not_found`). Two concurrent reprocessor workers reading the same unprocessed row can no longer under-count `attempts` or back-date `nextRetryAt`. The audit log stays accurate under parallel cron runs.

55. **Webhook retry policy: `MAX_WEBHOOK_ATTEMPTS = 10`** with exponential backoff `min(2^(n-1) * 5s, 1h)`. After 10 attempts the row is marked `processed=true` with `errorCode = MAX_RETRIES_EXCEEDED` so the operator sees it on the dashboard without it looping forever. Terminal `errorCode` values: `INVALID_SIGNATURE`, `INVALID_ENVELOPE`, `MAX_RETRIES_EXCEEDED` (NULL while the row is pending or successfully processed). `backoffMsFor(attempt)` throws on `attempt < 1` — always pass `nextAttempts = previousAttempts + 1`.

56. **The rate limiter is async (`Promise<RateLimitDecision>`).** The factory in `src/lib/rate-limit/index.ts` picks `RedisRateLimiter` when `REDIS_URL` is set, else `InMemoryRateLimiter`. Both expose the same `RateLimiter` interface; every caller MUST `await rateLimit.consume(key, rpm)`. This replaces the pre-Phase 11 sync contract (was rule #17) — the Redis Lua path is a single round-trip (~1ms) so the "ahead of I/O" property still holds.

57. **Redis rate limiter uses an atomic Lua script** registered via ioredis's `defineCommand("agwConsume", { numberOfKeys: 1, lua: CONSUME_LUA })`. Single round-trip per `consume`. On connection error, `healthy` flips to `false` and the limiter FAILS OPEN (returns `allowed: true, remaining: MAX_SAFE_INTEGER`) — the gateway must never be blocked by a Redis outage. Constructor accepts either a URL string or `RedisOptions`; `looksLikeUrl` is a type predicate so the true-branch narrows to `string`.

58. **The webhook reprocessor is single-shot, no in-process timer.** Trigger via `POST /api/internal/webhooks/reprocess` (Bearer `INTERNAL_CRON_SECRET`; the route also accepts GET for Vercel Cron) or `npm run reprocess:webhooks`. Both call `processPendingWebhooks({ batchSize=50, stopOnFirstNotDue=true })`. Polling cadence is the external scheduler's responsibility (systemd timer / kubectl CronJob / Vercel Cron). Next.js 15 has no guaranteed long-lived process, so we don't install a `setInterval` from within the app.

### API Keys Management Rules (Phase 12)

59. **API key plaintext is surfaced exactly once.** `POST /api/clients/[id]/keys` is the only response in the system that returns the full `agw_…` plaintext; `GET` returns only the 12-char `keyPrefix` + metadata, never `keyHash` or plaintext. The dashboard's `createApiKeyDialog` shows the plaintext in a one-time reveal card with copy-to-clipboard and clears local state on close. The plaintext is generated with `crypto.randomBytes(16).toString("hex")` (32 hex chars) — 128 bits of entropy makes brute force / rainbow tables irrelevant regardless of hash algorithm.

60. **API key hashing is SHA-256 (not bcrypt).** `keyHash @db.VarChar(64)` matches SHA-256's 32-byte hex output. The hot path in `authenticateBearer` does `createHash("sha256").update(plaintext).digest("hex")` then `findUnique({ where: { keyHash } })` — a single indexed lookup with no per-request CPU cost. `bcrypt` would force `keyHash` to VarChar(60) and add ~100 ms to every authenticated request. The `hashAlgo` column stores the literal `"sha256"` so a future migration to Argon2 can co-exist during rollout.

61. **The key format is `agw_` + 32 lowercase hex chars (36 chars total).** `generateApiKey()` enforces both pieces — the `agw_` prefix is grep-friendly in logs (no false-positive matches on JWTs or webhook secrets) and 128 bits of randomness is collision-resistant to the point of being effectively unique. The 12-char `keyPrefix` (the operator-visible identifier) is the first 12 chars: `agw_` + first 7 hex chars. `derivePrefix()` throws on length drift so Node's `randomBytes` behavior changes are caught at generation time, not at row-insert time.

62. **Per-key `rateLimitRpm` is always authoritative.** The `api_keys.rateLimitRpm` column is `Int @default(60)` in `schema.prisma` (non-nullable — there is no `null` value to fall back from). `authenticateBearer` reads the row's value and passes it to `rateLimit.consume(apiKeyId, rateLimitRpm)`. If a per-client default becomes desired, add a nullable `defaultRateLimitRpm` column to `clients` and wire a null-check in `authenticateBearer` that falls through to the client-level value when the per-key column is null (would require migrating the column to nullable first).

63. **Revoke is soft, delete is hard.** `PATCH /api/clients/[id]/keys/[keyId]` with `isActive: false` is the operator's "rotate later" path — the row stays for audit, `lastUsedAt` keeps updating, and the key can be re-enabled. `DELETE` is the "this key is gone forever" path — hard row delete, no recovery. The dashboard exposes BOTH as separate buttons; `<RevokeApiKeyButton>` is a soft `<ConfirmButton>` action and `<DeleteApiKeyButton>` is a hard `<ConfirmButton>` action. Tenant isolation: both PATCH and DELETE use `where: { id: keyId, clientId }` so a keyId from another client 404s (P2025).

64. **API key scope validation is a Zod enum of `API_KEY_SCOPES`.** Today the only scope is `"chat"`. The schemas in `src/lib/validation/api-keys.ts` use `z.array(z.enum(API_KEY_SCOPES))` so adding a new scope is a one-line change in the const array. The dashboard's create/edit dialogs render scopes as read-only `["chat"]` for now — multi-select and per-scope descriptions land when the second scope is added.

65. **API key management lives on the client detail page.** `api-keys-panel.tsx` is mounted between `InstanceControlPanel` and `SkillsAssignedPanel` in `app/dashboard/clients/[id]/page.tsx`. The panel calls `listApiKeysByClient(clientId)` from `dashboard-queries.ts` (Phase 9 pattern: server component → queries module → Prisma; no Prisma in client islands). Mutations route through `createApiKeyAction` / `updateApiKeyAction` / `revokeApiKeyAction` / `deleteApiKeyAction` in `dashboard-actions.ts` — each action internally `fetch()`s the matching `/api/*` route with cookie forwarding + `cache: "no-store"` so Zod validation + auth + error mapping stay centralized.

### Monitoring & Observability Rules (Phase 13)

66. **Structured logging is a Node-runtime concern.** `src/lib/logger.ts` emits one JSON object per line on stdout (info/debug) or stderr (warn/error). The `requestId`/`method`/`path` fields are auto-stamped from the `AsyncLocalStorage` frame initialized by `withRequestContext(...)` (`src/lib/request-context.ts`). The Edge runtime (middleware) does NOT use `withRequestContext` — `node:async_hooks` is unavailable there. The middleware only sets the `x-request-id` header; the FIRST Node-runtime route handler on the request initializes the frame. Routes that have not been migrated to `withRequestContext` will log without `requestId`; this is a known partial rollout (currently wrapped: /api/metrics, /api/health, /api/health/ready, /api/gateway/v1/chat/completions, /api/webhooks/hermes). Pre-existing console.* call sites are gradually being replaced with `logger.{info,warn,error,debug}(msg, meta?)` — every new code path must use the logger, not `console.*`.

67. **The `/api/metrics` route is gated by `INTERNAL_METRICS_SECRET` if set.** The bearer check uses `timingSafeEqual` with an equal-length `Buffer` (the env value is the expected length; the request's bearer is sliced to fit before compare, and a length mismatch short-circuits to 401). When the env is unset the endpoint is open — rely on network policy. Returns `text/plain; version=0.0.4; charset=utf-8` from the prom-client `Registry` in `src/lib/metrics.ts`. `Cache-Control: no-store`. The registry uses `collectDefaultMetrics({ prefix: "agw_" })` so Node process metrics ship under `agw_*`.

68. **Health probes are split: liveness vs readiness.** `/api/health` (liveness) always returns 200 with `{status, uptime, pid, node}` — no external dependencies, no DB, no Redis. `/api/health/ready` (readiness) runs three parallel checks with a 2s per-check timeout: Postgres (`prisma.$queryRaw\`SELECT 1\``), Redis (raw `node:net` socket-level `PING` with `+PONG` reply parse — NOT the rate-limiter's ioredis singleton, which can be in fail-open state), Docker (`fs.stat(DOCKER_SOCKET)` if env set — file-existence proxy, no dockerode round-trip). 200 if all up or skipped, 503 with per-check details otherwise. K8s liveness should point at `/api/health` (a liveness failure restarts the pod; transient Redis blip should NOT restart the pod). K8s readiness should point at `/api/health/ready` (a readiness failure removes the pod from the load balancer rotation, but the pod stays alive).

69. **Prometheus route labels are normalized for cardinality.** `src/instrumentation.ts` exports `normalizeRoutePath(path)` that replaces UUIDs, cuids, and bare hex strings (24+ chars) with `:id` BEFORE stamping the route label on `agw_http_requests_total` / `agw_http_request_duration_seconds`. Status is grouped into 2xx/3xx/4xx/5xx/other buckets, never the raw status. `event_type` is bounded to the Zod-validated `WebhookEnvelope.eventType` enum. NEVER use `clientId`, `apiKeyId`, `webhookEventId`, raw URLs, or any other high-cardinality value as a label — those go in logs only.

70. **`withMetrics` is a manual route-level wrap.** Next.js 15 does not provide a free global request hook. Every route that wants HTTP RED metrics opts in by calling `withMetrics(request, async () => { ... })` at the boundary. The wrap records `agw_http_requests_total{method, route, status}` + `agw_http_request_duration_seconds{method, route, status}`. Routes currently wrapped: /api/metrics, /api/health, /api/health/ready, /api/gateway/v1/chat/completions, /api/webhooks/hermes. New routes that want metrics MUST be wrapped; routes that are unwrapped will not appear in `agw_http_requests_total` and that's by design (no global middleware = explicit opt-in).

71. **Per-model `usage_logs.modelBreakdown` is updated with atomic `jsonb_set` on every `logUsage()`.** The query uses `jsonb_set(COALESCE(model_breakdown, '{}'::jsonb), ARRAY[$model::text], COALESCE(model_breakdown->$model, '{}'::jsonb) || jsonb_build_object('requests', ...+1, 'tokensIn', ...+$in, 'tokensOut', ...+$out, 'totalTokens', ...+$total), true)` inside an `UPDATE usage_logs WHERE client_id = $1::uuid AND date = $2::date AND period = 'daily'`. The `jsonb_set` + `||` (JSONB concatenation) is atomic at the row level — concurrent chat-completion requests for the same client/day do NOT lose updates the way a JS-level read-then-write would. Failures of the breakdown update are LOGGED and swallowed — the column-level counters (requestCount, tokensIn/Out/total) committed by the Prisma upsert are the source of truth; the breakdown is informational (powers the Phase 13 dashboard widget).

### Production Hardening Rules (Phase 14)

72. **Webhook event retention is a bounded batched DELETE, not a `pg_cron` job.** `pruneOldWebhookEvents({ retentionDays, batchSize })` in `src/lib/webhook-events.ts` issues `DELETE FROM webhook_events WHERE id IN (SELECT id FROM webhook_events WHERE received_at < $1 ORDER BY received_at ASC LIMIT $2)` in a loop until the batch comes back empty. Portable Postgres pattern (`DELETE ... LIMIT` is not a portable syntax). Loop is capped at 10_000 iterations to prevent infinite loops on clock skew. Default retention 90 days, env-overridable via `WEBHOOK_EVENTS_RETENTION_DAYS`. The same route (`/api/internal/webhooks/reprocess`) accepts `?pruneOnly=true` (GET) or `{ pruneOnly: true }` (POST body) to run the sweep instead of the dispatcher. CLI: `npm run reprocess:webhooks:prune -- --retention-days=30`. Two concurrent sweeps share the work (MVCC row locks) but operators should configure only ONE scheduler entry per environment to avoid noisy logs.

73. **Internal routes have layered defenses in this order: IP allowlist → token bucket → secret presence → constant-time secret compare.** `INTERNAL_ROUTE_ALLOWED_IPS` (comma-separated CIDRs) is checked FIRST — a non-matching IP gets 403 before the bucket is touched. `internalRouteRateLimit` (capacity=10, refill=1 token/10s = 6 req/min) caps the rate per route. A leaked secret is throttled to 6 req/min, which is enough for one legitimate cron tick but not enough to saturate the DB. `INTERNAL_CRON_SECRET` presence is checked (503 if unset). Finally `timingSafeEqual` does the constant-time bearer check. The IP allowlist parser (`ipMatchesAllowlist`) supports IPv4 + IPv6 with prefix-length math via `ipToBigInt`.

74. **The `/api/webhooks/events` listing route is admin-only.** GET returns a paginated, filtered list of webhook event metadata (NEVER the raw `payload` — that goes through a separate, future `/api/webhooks/events/[id]` route with its own role check). Auth: `requireRole(["admin"])` — non-admin operators get 403 JSON, NOT a redirect. Filters: `clientId`, `eventType` (validated against the WebhookEnvelope enum), `processed` (true|false), `errorCode` (the three terminal codes), `from`/`to` (ISO date strings), `limit` (1..200, default 50), `offset` (default 0). Uses the `take: limit + 1 / hasMore` pagination trick (rule #27). Projection never includes `payload`.

75. **`ErrorCard` accepts an `onRetry` callback in addition to `retryHref`.** When `onRetry` is provided, the component renders a `<button>` (with `onClick={onRetry}`) instead of an `<a>`. The `RetryableErrorCard` client component (`src/components/dashboard/retryable-error-card.tsx`) wires `onRetry={() => router.refresh()}` so the page boundary re-evaluates with the latest data. Use this on dashboard pages that want a real in-page retry — pair with `tryQueryWithRetry<T>(fn)` from `src/lib/dashboard-queries.ts` for the FIRST / most-critical query (the existing `tryQuery` is fine for non-critical partials).

### Per-Model Cost Tracking Rules (Phase 15)

76. **Cost is computed at ROLLUP TIME and STORED in `usage_costs.estimatedCostCents`.** The rollup cron (`rollupUsageCosts` in `src/lib/usage-cost-rollup.ts`) reads `usage_logs.modelBreakdown` JSONB, expands it into per-(clientId, model, date) tuples, multiplies by `MODEL_COSTS` (hardcoded map in `src/lib/model-costs.ts`), and upserts the result. Dashboard widgets, the API route, and the cost summary helpers all read the STORED baseline — NEVER recompute from `MODEL_COSTS × tokens` on read. This preserves immutable billing history: when OpenAI drops prices next year, only post-change rows reflect the new rate; historical rows keep the rate-at-the-time. The `usage_logs.estimatedCostCents` column is dead (always 0) and will be removed in a future Prisma migration; the cost-of-truth lives in `usage_costs`.

77. **Unknown models default to $0.00 in `MODEL_COSTS`.** `getModelRate(model)` returns the `FALLBACK_RATE` (zero cost) for any model not in the map. This is intentional — a misconfigured model that would otherwise inflate the bill by falling back to a median rate causes operator panic when they see phantom charges. A $0.00 line item with an `Unknown model` displayName is the right signal (either self-hosted or misconfigured).

78. **Rollup is idempotent via the unique key `(clientId, model, date, period)`.** Two concurrent rollups MAY both read the same `usage_logs` snapshot; the first to upsert wins and the second's upsert is a no-op (same totals). For the in-flight "today" bucket the upsert overwrites with the latest totals — safe because `usage_logs` is the canonical aggregator (Phase 13 `jsonb_set` is atomic per row). The default cron is hourly with an overlapping `--from=yesterday --to=today` window so stragglers from the previous day are caught. Operators should configure only ONE rollup cron entry per environment.

79. **Linear regression for the forecast is CLAMPED to `[0, 2 × historicalMax]`.** `getUsageForecast` in `src/lib/usage-forecast.ts` computes least-squares on `(dayIndex, totalTokens)` for the last 30 days and projects 7 days forward. The projection is clamped to `max(0, min(2 × historicalMax, raw))` to prevent a single-day outlier (e.g. 1M tokens once) from creating an unbounded slope. The chart shows the projection as a dashed amber line over a subtle amber background; the R² is shown in the header so operators can see how well the linear model fits. Math is a 30-line loop — no library dep.

80. **`/api/clients/[id]/costs` is authenticated with `requireSession()` (any user, not admin-only).** The cost is revenue-adjacent but already visible via `clientDetail` + `tokenTotalLast30Days` in the dashboard, so hiding the dollar translation behind an `admin` gate is inconsistent. Returns paginated, filtered (from/to/model) rows from `usage_costs` with the STORED `estimatedCostCents`. The `payload` field is NEVER included (the list endpoint never returns webhook bodies; the future detail endpoint is for that). Trigger via `POST /api/internal/webhooks/reprocess` (Bearer `INTERNAL_CRON_SECRET`; the route also accepts GET for Vercel Cron) or `npm run reprocess:webhooks`. Both call `processPendingWebhooks({ batchSize=50, stopOnFirstNotDue=true })`. Polling cadence is the external scheduler's responsibility (systemd timer / kubectl CronJob / Vercel Cron). Next.js 15 has no guaranteed long-lived process, so we don't install a `setInterval` from within the app.

81. **DeepSeek-V3 support (`deepseek-chat` in `MODEL_COSTS`).** Rate is $0.14/1M input (cache miss), $0.28/1M output — ~18x cheaper than `gpt-4o` ($5/$15). The gateway does NOT call DeepSeek directly; `ProxyManager.route` forwards to the per-client Hermes Docker container, which is configured at provision time to use DeepSeek's OpenAI-compatible endpoint (`https://api.deepseek.com/v1`). The `model` field Hermes returns in the chat-completion response (always the literal string `deepseek-chat` for V3) is what lands in `usage_logs.modelBreakdown` keys and gets looked up in `MODEL_COSTS`. The cache-hit input rate is $0.014/1M (90% discount) but the rollup cannot distinguish cache hit from miss from the upstream response, so we use the cache-miss rate as the conservative baseline — operators see a slightly higher bill than DeepSeek's invoice, never lower (the conservative bias is the safe direction for cost tracking). To onboard a client onto DeepSeek, set `HermesInstance.modelProvider = "openai"` and `modelName = "deepseek-chat"` and configure the container's upstream URL to `https://api.deepseek.com/v1` with the DeepSeek API key.

---

## Key Files Reference

| File | Purpose |
|------|---------|
| `PRD.md` | Product requirements and scope |
| `ARCHITECTURE.md` | System architecture, layers, technical decisions |
| `SCHEMA.md` | Complete database schema with relationships |
| `SKILLS_SPEC.md` | Skill specification template and lifecycle |
| `TASKS.md` | Ordered implementation checklist by phase |
| `agent-gateway/prisma.schema.prisma` | Database schema (source of truth) |
| `agent-gateway/prisma.config.ts` | Prisma 7 config (datasource URL, schema path) |
| `agent-gateway/prisma/seed.ts` | Idempotent seed: 1 admin + 2 clients + 2 keys + 3 skills + 3 assignments |
| `agent-gateway/src/lib/db.ts` | Prisma client singleton |
| `agent-gateway/src/lib/auth.ts` | NextAuth.js v5 (Credentials + JWT) + Role type |
| `agent-gateway/src/lib/auth-guards.ts` | `requireSession()` + `requireRole()` server-side helpers |
| `agent-gateway/src/lib/api-key-auth.ts` | Bearer-token validator for `/api/gateway/*` routes |
| `agent-gateway/src/lib/docker.ts` | DockerManager (Phase 4) — injects `WEBHOOK_SECRET` env into the container |
| `agent-gateway/src/lib/docker-error-response.ts` | `dockerErrorResponse(err)` — maps `DockerManagerError.code` → HTTP status |
| `agent-gateway/src/lib/proxy.ts` | ProxyManager (Phase 5) — fetch-based forwarding + SSE passthrough |
| `agent-gateway/src/lib/rate-limit/in-memory.ts` | In-process token bucket (Phase 11 refactor from the pre-Phase 11 `rate-limit.ts`; preserved as fallback when `REDIS_URL` is unset) |
| `agent-gateway/src/lib/rate-limit/redis.ts` | Redis-backed distributed rate limiter using ioredis + atomic Lua script (Phase 11) |
| `agent-gateway/src/lib/rate-limit/index.ts` | Factory: picks `RedisRateLimiter` when `REDIS_URL` is set, else `InMemoryRateLimiter`. Exports the `rateLimit` singleton (Phase 11) |
| `agent-gateway/src/lib/reprocess-webhooks.ts` | `processPendingWebhooks({ batchSize, stopOnFirstNotDue })` + `webhookRetryStats()` (Phase 11) |
| `agent-gateway/scripts/reprocess-webhooks.ts` | CLI entry; prints `ReprocessSummary` as JSON. Invoked by external scheduler (Phase 11) |
| `agent-gateway/src/app/api/internal/webhooks/reprocess/route.ts` | Bearer-auth admin/cron endpoint; POST + GET both supported. Auth via `INTERNAL_CRON_SECRET` with constant-time compare (Phase 11) |
| `agent-gateway/prisma/sql/tsvector.sql` | `messages.content_tsv` GENERATED STORED column + GIN index migration (apply with `npm run db:apply-search-index` after `db push`) |
| `agent-gateway/prisma/sql/retry-queue-index.sql` | `idx_webhooks_retry_queue` partial index migration (apply with `npm run db:apply-retry-index` after `db push`; CONCURRENTLY can't run inside `db push` transaction) |
| `agent-gateway/src/lib/usage.ts` | `logUsage({...})` — daily `usage_logs` upsert with P2002 race fallback (Phase 5) |
| `agent-gateway/src/lib/webhook.ts` | HMAC verify + `storeWebhookEvent` + `dispatchWebhookEvent` + per-type processors (Phase 6) |
| `agent-gateway/src/lib/validation/webhook.ts` | Zod webhook envelope + per-event required variants (Phase 6) |
| `agent-gateway/src/lib/validation/conversations.ts` | Zod schemas for `/api/conversations[/*]` (Phase 7) |
| `agent-gateway/src/lib/validation/clients.ts` | Zod schemas for `/api/clients` endpoints (Phase 3) |
| `agent-gateway/src/lib/validation/instances.ts` | Zod schemas for `/api/clients/[id]/instance/*` (Phase 4) |
| `agent-gateway/src/lib/validation/gateway.ts` | Zod `chatRequestSchema` (Phase 5) |
| `agent-gateway/src/middleware.ts` | Edge middleware: cookie-presence check on `/dashboard/*` |
| `agent-gateway/src/app/login/page.tsx` | Login page (server component) |
| `agent-gateway/src/components/auth/login-form.tsx` | Login form (dialog client component) |
| `agent-gateway/src/app/api/auth/[...nextauth]/route.ts` | NextAuth catch-all (`{ GET, POST } = handlers`) |
| `agent-gateway/src/app/dashboard/layout.tsx` | Dashboard route-group layout (calls `requireSession()`) |
| `agent-gateway/src/app/api/clients/route.ts` | GET + POST `/api/clients` (Phase 3) |
| `agent-gateway/src/app/api/clients/[id]/route.ts` | GET / PATCH / DELETE `/api/clients/[id]` (Phase 3) |
| `agent-gateway/src/app/api/clients/[id]/instance/route.ts` | GET `/api/clients/[id]/instance` (Phase 4) |
| `agent-gateway/src/app/api/clients/[id]/instance/provision/route.ts` | POST `/api/clients/[id]/instance/provision` (Phase 4) |
| `agent-gateway/src/app/api/clients/[id]/instance/start/route.ts` | POST `/api/clients/[id]/instance/start` (Phase 4) |
| `agent-gateway/src/app/api/clients/[id]/instance/stop/route.ts` | POST `/api/clients/[id]/instance/stop` (Phase 4) |
| `agent-gateway/src/app/api/clients/[id]/instance/restart/route.ts` | POST `/api/clients/[id]/instance/restart` (Phase 4) |
| `agent-gateway/src/app/api/gateway/v1/chat/completions/route.ts` | POST chat completions — Bearer auth → rate-limit → proxy → logUsage (Phase 5) |
| `agent-gateway/src/app/api/webhooks/hermes/route.ts` | POST HMAC-verified receiver — 5 MB cap, raw body, async dispatch (Phase 6) |
| `agent-gateway/src/app/api/conversations/route.ts` | GET `/api/conversations` — list w/ filters + pagination + sort (Phase 7) |
| `agent-gateway/src/app/api/conversations/[id]/route.ts` | GET `/api/conversations/[id]` — full conversation + all messages + client (Phase 7) |
| `agent-gateway/src/app/api/conversations/[id]/messages/route.ts` | GET `/api/conversations/[id]/messages` — paginated messages (Phase 7) |
| `agent-gateway/src/app/api/conversations/search/route.ts` | GET `/api/conversations/search` — Postgres `to_tsvector`/`plainto_tsquery` (Phase 7 + Phase 11: probes `information_schema.COLUMNS` for `messages.content_tsv`; uses indexed GIN scan when present, falls back to inline `to_tsvector` on dev DBs) |
| `agent-gateway/src/lib/validation/skills.ts` | Zod schemas for `/api/skills*` + assignments: kebab-name regex, semver regex, `trueFalseToggle` URL-toggle helper (Phase 8) |
| `agent-gateway/src/app/api/skills/route.ts` | GET + POST `/api/skills` — list w/ filters+pagination / create w/ P2002 → 409 DUPLICATE_SKILL (Phase 8) |
| `agent-gateway/src/app/api/skills/[id]/route.ts` | GET + PATCH (version-mandatory refine) + DELETE (soft-archive, P2025 → 404) (Phase 8) |
| `agent-gateway/src/app/api/clients/[id]/skills/route.ts` | POST + GET `/api/clients/[id]/skills` — assign+reactivate / list w/ `includeInactive` (Phase 8) |
| `agent-gateway/src/app/api/clients/[id]/skills/[skillId]/route.ts` | DELETE `/api/clients/[id]/skills/[skillId]` — hard-delete ClientSkill, P2025 → 404 (Phase 8) |
| `agent-gateway/src/lib/dashboard-queries.ts` | `server-only` Prisma helpers + `tryQuery<T>(fn, fallback)` for partial-degradation pages (Phase 9) |
| `agent-gateway/src/lib/dashboard-actions.ts` | `"use server"` actions: `createClientAction`, `provisionInstanceAction`, `archiveSkillAction`, etc. — internal-fetch wrappers matching `/api/*` validation surface (Phase 9) |
| `agent-gateway/src/app/dashboard/layout.tsx` | 250px sidebar + 64px header + content column; `requireSession()` defense-in-depth (Phase 9) |
| `agent-gateway/src/app/dashboard/page.tsx` | Overview (T9.2) — 4 `StatCard`s + container-health feed + recent-activity; `tryQuery` wrapped (Phase 9) |
| `agent-gateway/src/app/dashboard/clients/page.tsx` | Clients list (T9.3) — table w/ search + industry + tier filters + new-client modal (Phase 9) |
| `agent-gateway/src/app/dashboard/clients/[id]/page.tsx` | Client detail (T9.4) — info + instance controls + skills + recent conversations + 30-day usage (Phase 9) |
| `agent-gateway/src/app/dashboard/skills/page.tsx` | Skills library (T9.5) — card grid + filters + create dialog (Phase 9) |
| `agent-gateway/src/app/dashboard/skills/[id]/page.tsx` | Skill detail (T9.5) — read-only metadata + raw SKILL.md + manifests + assignments + edit dialog (Phase 9) |
| `agent-gateway/src/app/dashboard/conversations/page.tsx` | Conversations list + FTS search (T9.6) — two-mode page; uses `searchConversations` (`plainto_tsquery`) (Phase 9) |
| `agent-gateway/src/app/dashboard/conversations/[id]/page.tsx` | Chat-style thread viewer (T9.6) — role-aligned bubbles + tool calls + token usage (Phase 9) |
| `agent-gateway/src/components/dashboard/dashboard-nav.tsx` | Sidebar nav (client, `usePathname`) — 4 sections with active state + SystemHealth footer (Phase 9) |
| `agent-gateway/src/components/dashboard/header.tsx` | Top bar (server) — breadcrumb + user menu dropdown with `<form action={signOutAction}>` (Phase 9) |
| `agent-gateway/src/components/dashboard/instance-status-badge.tsx` | Status→color pill mirroring `InstanceStatus` enum (Phase 9) |
| `agent-gateway/src/components/dashboard/empty-state.tsx` | Reusable empty-state card w/ icon + title + description + optional CTA (Phase 9) |
| `agent-gateway/src/components/dashboard/error-card.tsx` | Reusable error card (rose palette) for thrown exceptions during render (Phase 9) |
| `agent-gateway/src/components/ui/skeleton.tsx` | shadcn `Skeleton` primitive for `loading.tsx` per-route skeletons (Phase 10) |
| `agent-gateway/src/components/ui/alert-dialog.tsx` | shadcn `AlertDialog` primitive wrapped by `<ConfirmButton>` for destructive actions (Phase 10) |
| `agent-gateway/src/components/ui/sheet.tsx` | shadcn `Sheet` primitive wrapping `<MobileNav>` on `<md` viewports (Phase 10) |
| `agent-gateway/src/components/dashboard/theme-provider.tsx` | `next-themes` wrapper with `attribute="class"` matching Tailwind v4 `@custom-variant dark` (Phase 10) |
| `agent-gateway/src/components/dashboard/theme-toggle.tsx` | Light/Dark/System cyclic toggle in the header (Phase 10) |
| `agent-gateway/src/components/dashboard/auto-refresh.tsx` | Invisible polling sentinel — calls `router.refresh()` on a `setInterval` keyed on `[intervalMs, router]` (Phase 10) |
| `agent-gateway/src/components/dashboard/auto-refresh-banner.tsx` | Visible wrapper around `<AutoRefresh>` with pulsing dot + seconds-ago counter; fires `toast.warning` on HermesInstance status transitions (Phase 10) |
| `agent-gateway/src/components/dashboard/confirm-button.tsx` | AlertDialog-wrapped destructive button with `useTransition + try/catch + toast.success/error` automatic feedback (Phase 10) |
| `agent-gateway/src/components/dashboard/mobile-nav.tsx` | `<MobileNav>` (Sheet) + `<MobileNavTrigger>` (hamburger) for the `<md` shell branch (Phase 10) |
| `agent-gateway/src/app/dashboard/loading.tsx` | Overview `/dashboard` route skeleton (Phase 10) |
| `agent-gateway/src/app/dashboard/clients/loading.tsx` | `/dashboard/clients` list skeleton (Phase 10) |
| `agent-gateway/src/app/dashboard/clients/[id]/loading.tsx` | `/dashboard/clients/[id]` detail skeleton (Phase 10) |
| `agent-gateway/src/app/dashboard/skills/loading.tsx` | Skills library skeleton (Phase 10) |
| `agent-gateway/src/app/dashboard/skills/[id]/loading.tsx` | Skill detail skeleton (Phase 10) |
| `agent-gateway/src/app/dashboard/conversations/loading.tsx` | Conversations list skeleton (Phase 10) |
| `agent-gateway/src/app/dashboard/conversations/[id]/loading.tsx` | Conversation thread skeleton (Phase 10) |
| `agent-gateway/src/app/dashboard/clients/_components/clients-card-list.tsx` | Responsive `<CardList>` for `<md` rendering of the Clients list (Phase 10) |
| `agent-gateway/src/app/dashboard/clients/_components/instance-table.tsx` | Cross-page HermesInstance table (Phase 10) |
| `agent-gateway/src/app/dashboard/clients/[id]/_components/archive-client-button.tsx` | `<ConfirmButton>` wired to `archiveClientAction` (Phase 10) |
| `agent-gateway/src/app/dashboard/skills/[id]/_components/archive-skill-button.tsx` | `<ConfirmButton>` wired to `archiveSkillAction` (Phase 10) |
| `agent-gateway/src/app/dashboard/_components/auto-refresh-banner.tsx` | Mounted on `/dashboard` (Overview) and `/dashboard/clients/[id]` (Client detail) for 10 s HermesInstance polling (Phase 10) |

---

## Environment Variables

```
DATABASE_URL=postgresql://...
NEXTAUTH_SECRET=<random>
AUTH_SECRET=<random>
NEXTAUTH_URL=http://localhost:3000
DOCKER_SOCKET=/var/run/docker.sock
HERMES_IMAGE=nousresearch/hermes-agent:latest
DOCKER_NETWORK=agent-gateway-net
HERMES_DATA_DIR=./data
HERMES_PORT_RANGE_START=8100
HERMES_PORT_RANGE_END=8600
HERMES_HEALTH_TIMEOUT_MS=5000
HERMES_GATEWAY_TIMEOUT_MS=60000
PUBLIC_BASE_URL=http://localhost:3000
WEBHOOK_SECRET=<random>
WEBHOOK_SIGNATURE_HEADER=X-Signature
WEBHOOK_BODY_LIMIT_BYTES=5242880
REDIS_URL=redis://localhost:6379             # Phase 11: unset → in-process rate limiter
INTERNAL_CRON_SECRET=<random>                # Phase 11: gates /api/internal/webhooks/reprocess
INTERNAL_ROUTE_ALLOWED_IPS=                  # Phase 14: comma-separated CIDR ranges (e.g. "10.0.0.0/8,127.0.0.1/32") — optional IP allowlist for internal routes
WEBHOOK_EVENTS_RETENTION_DAYS=90             # Phase 14: default retention for webhook_events sweep
INTERNAL_METRICS_SECRET=                     # Phase 13: optional bearer gate for /api/metrics (unset = open)
```

Never commit `.env` or `.env.local` files. Use `.env.example` as a template.

---

## Common Patterns

### API Route Pattern (Conversation List — dashboard)

```typescript
// src/app/api/conversations/route.ts — pattern for Zod-validated,
// paginated dashboard reads with a conditional `where` builder.
export async function GET(request: NextRequest) {
  await requireSession();            // 1. dashboard auth (rule #26)
  const parsed = listConversationsQuerySchema.safeParse(           // 2. Zod (rule #5)
    Object.fromEntries(request.nextUrl.searchParams.entries()));
  if (!parsed.success) return NextResponse.json({ error: "Invalid query", code: "VALIDATION", details: parsed.error.flatten() }, { status: 400 });

  const orderBy = sortBy === "createdAt" ? { createdAt: sortDir }   // 3. explicit if/else (rule #31)
                 : sortBy === "firstMessageAt" ? { firstMessageAt: sortDir }
                 : { lastMessageAt: sortDir };

  const rows = await prisma.conversation.findMany({
    where: {                                                             // 4. conditional where (rule #4)
      ...(clientId ? { clientId } : {}),
      ...(channel ? { channel } : {}),
      ...(status ? { status } : {}),
      ...(fromDate || toDate ? { lastMessageAt: { ...(fromDate ? { gte: new Date(fromDate) } : {}) , ...(toDate ? { lte: new Date(toDate) } : {}) } } : {}),
    },
    orderBy,
    take: limit + 1,                                                    // 5. +1 / hasMore trick (rule #27)
    skip: offset,
    select: { /* lean fields */ },
  });
  const hasMore = rows.length > limit;
  return NextResponse.json({ conversations: rows.slice(0, limit), pagination: { limit, offset, hasMore, sortBy, sortDir } });
}
```

### API Route Pattern (Postgres FTS Search)

```typescript
// src/app/api/conversations/search/route.ts
export async function GET(request: NextRequest) {
  await requireSession();
  const parsed = searchConversationsQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams.entries()));
  if (!parsed.success) return NextResponse.json({ error: "Invalid query", code: "VALIDATION" }, { status: 400 });
  const { q, clientId, limit, offset } = parsed.data;

  const conditions: Prisma.Sql[] = [
    Prisma.sql`to_tsvector('english', m.content) @@ plainto_tsquery('english', ${q})`,   // 1. plainto (rule #28)
  ];
  if (clientId) conditions.push(Prisma.sql`c.client_id = ${clientId}`);

  const sql = Prisma.sql`
    SELECT m.id AS "messageId", m.created_at AS "messageCreatedAt", ...          -- 2. double-quoted aliases (rule #30)
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE ${Prisma.join(conditions, ' AND ')}                                     -- 3. parameterized values (rule #29)
    ORDER BY m.created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `;
  const rows = (await prisma.$queryRaw(sql)) as MessageSearchRow[];
  return NextResponse.json({ results: rows, query: q, pagination: { limit, offset, returned: rows.length } });
}
```

See earlier phase patterns under the same `Common Patterns` section for webhook / proxy / docker route templates.

---

## Two-Layer Auth Defense

Three authentication surfaces — never mix them:

| Surface | Auth method | Used by | Lives in |
|---------|-------------|---------|----------|
| Dashboard (`/dashboard/*`, internal staff) | `requireSession()` (NextAuth session cookie) | `app/dashboard/**`, dashboard-only server actions | `@/lib/auth-guards` → `@/lib/auth` |
| Gateway API (`/api/gateway/*`, external clients) | `authenticateBearer` (Authorization: Bearer agw_…) | `/api/gateway/v1/chat/completions` etc. | `@/lib/api-key-auth` → Prisma |
| Webhook Receiver (`/api/webhooks/*`, Hermes) | `verifyHmacSignature` (X-Signature HMAC) | `POST /api/webhooks/hermes` | `@/lib/webhook` → env `WEBHOOK_SECRET` |

The split is forced by different trust boundaries: humans with credentials, machines with API keys, machines with a shared secret. Mixing them is a footgun.

## `Role` type — single source of truth

The literal type `Role = "admin" | "developer" | "support"` is declared once in `src/lib/auth.ts` and re-exported from `src/lib/auth-guards.ts`. Do not redeclare it in any other file.

## `DockerManagerError` → HTTP status — single source of truth

The `STATUS_BY_CODE` table in `src/lib/docker-error-response.ts` is the only place the mapping from `DockerManagerError.code` to HTTP status lives. Extending `DockerManager["code"]` requires updating `STATUS_BY_CODE` together — `tsc` enforces via `satisfies Record<...>`.

## `ProxyError` → HTTP status — single source of truth

Same pattern in `src/app/api/gateway/v1/chat/completions/route.ts` for `STATUS_FROM_PROXY`.

## `Skill` DELETE → soft-archive — single source of truth

Per rule #35 + `SCHEMA` (`Skill → ClientSkill` is `onDelete: Restrict`), `prisma.skill.delete(...)` is impossible while any `ClientSkill` row exists. The only viable DELETE action is `prisma.skill.update({ isPublished: false })`. A future force-delete admin endpoint must `prisma.clientSkill.deleteMany({ where: { skillId } })` before `prisma.skill.delete(...)` — pattern lifted from Phase 4's stale-row cleanup.

## Webhook idempotency — unique constraints

Phase 6's per-type handlers are safe under re-delivery because `Conversation.(clientId, externalId)` and `Message.(conversationId, externalId)` are the dedupe keys. Phase 11's reprocessor reads `processed=false` rows for retry.

---

## Error Handling Standards

- API routes: return `{ ok: true, ... }` / structured `{ error: string, code: string, details?: ... }`.
- Dashboard: show toast notifications (shadcn `sonner`) for actions, error cards for failed data loads.
- Docker operations: catch and log errors, update DB status to `error`, surface in dashboard.
- Webhook processing: per-event handlers catch errors; the dispatch layer (`dispatchWebhookEvent`) decides whether to mark `processed=true` (terminal) or leave `processed=false` for retry.
- Gateway routing: `ProxyError.code` carries the typed failure; route maps via `STATUS_FROM_PROXY`.
- Conversation/Search API: standard `{ error, code, details? }` shape; search never bubbles SQL errors to the caller (return empty `results` array).

---

## Phase 16+ / Production Hardening — Open TODOs

These items are real-deferred and should be picked up when starting Phase 16 (Cost Budget Alerts) or earlier if performance pressure mounts.

1. **ErrorCard onRetry wiring** (Phase 10 T10.2 half-done): the `<ErrorCard>` component accepts an `onRetry` prop but no dashboard page currently passes a real retry handler — `tryQuery` swallows the error and renders the fallback shape (zero stat cards, empty lists) without exposing an in-page retry button. Fix: at the page boundary, render an `<ErrorCard onRetry={() => router.refresh()}>` when the first `tryQuery` returns its fallback, OR document that "retry = full page reload" is acceptable for v1.

2. **Webhook event retention** (Phase 11 follow-up): `webhook_events` has no retention policy yet. Add a `pg_cron` job or extend the reprocessor with a `DELETE FROM webhook_events WHERE received_at < NOW() - INTERVAL '90 days'` pass once the audit-log downstream needs are clear. Until then the table grows unbounded.

3. **Internal route rate-limit + audit log** (Phase 11 follow-up): `/api/internal/webhooks/reprocess` has no in-route rate-limit. A leaked `INTERNAL_CRON_SECRET` could DoS the DB by triggering it in a tight loop. Either add a token-bucket per-secret, or restrict the route to known IPs / a mTLS client cert at the proxy layer.

5. **Dashboard "Webhook Retry" widget** (Phase 13+ follow-up): surface `webhookRetryStats()` output on the Overview page so the operator can see pending/retry-scheduled/max-retries terminal counts without running the reprocessor CLI.

---

## Git Conventions

- Branch naming: `phase/N-short-description` (e.g., `phase/2-auth`)
- Commit messages: imperative mood, prefixed with area (e.g., `feat: add api-key middleware`)
- Squash merge to main
- No committing `.env` files, `node_modules`, or Docker data volumes

---

## Updating This File

When you complete a phase:
1. Update `Current Build Phase` at the top
2. Add any new key files to the `Key Files Reference` table
3. Add any new environment variables needed
4. Add any new mandatory rules for the phase's surface
5. Capture any deferred TODOs at the bottom (the "Phase 16+ / Production Hardening" section is where they belong for now)
6. Commit the updated `AGENTS.md` along with the phase's code
