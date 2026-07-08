# Agent Gateway — Property Web Agent Platform

> **Multi-tenant LLM agent gateway for property web agents.**
> Orchestrates per-client Hermes Agent Docker containers, routes chat completions through API keys, logs conversations, and provides an internal dashboard for agency staff.

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-strict-blue?logo=typescript)](https://www.typescriptlang.org)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma)](https://www.prisma.io)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql)](https://www.postgresql.org)
[![License](https://img.shields.io/badge/license-MIT-green)](./LICENSE)

---

## What it is

This is an **internal platform for an agency** that builds AI agents for property web businesses (real estate, rentals, property management). Each client gets:

1. **Their own Hermes Agent container** (per-tenant isolation — one client's traffic never touches another's memory, rate limit, or model).
2. **A bearer API key** (`agw_<32 hex chars>`) to call our OpenAI-compatible gateway.
3. **A webhook subscription** for outbound events (message received, tool call, conversation completed).
4. **A row in our internal dashboard** where staff monitor usage, cost, conversations, and skills.

Staff (admin / developer / support roles) use the **dashboard** at `/dashboard` to provision clients, rotate keys, archive skills, audit webhook delivery, and inspect chat transcripts with full-text search.

---

## Features

| Phase    | What landed                                                                                                                                                                                                                                                |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0–2**  | Repo scaffolding · Postgres + Prisma 7 schema · NextAuth v5 (Credentials + JWT) · `requireSession` / `requireRole` guards                                                                                                                                  |
| **3–5**  | Client CRUD · Docker container lifecycle (dockerode) · `DockerManagerError` → HTTP mapper · `/api/gateway/v1/chat/completions` with Bearer auth + rate limit + SSE passthrough                                                                             |
| **6–7**  | HMAC-verified webhook receiver · 5 MB body cap · raw-body-before-parse · retry queue (`processed=false` rows) · conversations + messages + FTS search                                                                                                      |
| **8**    | Skills library (versioned SKILL.md templates) · client ↔ skill assignments · soft-archive + reactivation                                                                                                                                                   |
| **9–10** | Dashboard core pages · polish: dark mode, mobile sheet, loading skeletons, `<AutoRefresh>` + `<ConfirmButton>` patterns, Sonner toaster                                                                                                                    |
| **11**   | Webhook reprocessor (single-shot, external scheduler) · Redis-backed distributed rate limiter (atomic Lua script) · partial retry-queue index · `messages.content_tsv` + GIN                                                                               |
| **12**   | API key management (`agw_` prefix + 32 hex) · plaintext-once reveal · SHA-256 hashing · per-key rpm · revoke vs delete split                                                                                                                               |
| **13**   | Prometheus `/api/metrics` (gated by `INTERNAL_METRICS_SECRET`) · split health probes (`/api/health` liveness, `/api/health/ready` readiness) · structured JSON logger + `AsyncLocalStorage` request IDs · route-normalized labels · Usage Dashboard widget |
| **14**   | Webhook event retention sweep · IP allowlist + token-bucket for internal routes · admin-only `/api/webhooks/events` listing · IP-CIDR allowlist (IPv4 + IPv6)                                                                                              |
| **15**   | Per-model cost rollup cron · stored cost baseline (immutable billing history) · `/api/clients/[id]/costs` route · forecast chart (clamped least-squares) · DeepSeek-V3 model support                                                                       |

---

## Tech stack

| Layer            | Choice                                                                                |
| ---------------- | ------------------------------------------------------------------------------------- |
| Framework        | **Next.js 16** (App Router) · React 19                                                |
| Language         | **TypeScript** (strict mode)                                                          |
| ORM              | **Prisma 7** (`prisma-client` output → `agent-gateway/generated/prisma`)              |
| Database         | **PostgreSQL 16**                                                                     |
| Runtime agent    | **Hermes Agent** in per-client Docker containers (`nousresearch/hermes-agent:latest`) |
| Docker SDK       | `dockerode` (never shell out — rule #11)                                              |
| Auth             | **NextAuth v5** (Credentials + JWT, no DB adapter)                                    |
| Rate limiter     | `ioredis` + atomic Lua script (fallback: in-memory token bucket)                      |
| Validation       | **Zod** on every route boundary                                                       |
| UI               | shadcn/ui + Tailwind v4 + Radix + `lucide-react` + `sonner`                           |
| HTTP forwarder   | Node 22 native `fetch()` with Web `ReadableStream` passthrough                        |
| Full-text search | Postgres `to_tsvector` + `plainto_tsquery` + GIN index                                |

---

## Architecture

```
┌──────────────┐    Bearer agw_…     ┌──────────────────────┐
│ Client App   │ ──────────────────▶ │  /api/gateway/…      │
│ (real estate │  POST /v1/chat/     │   authenticateBearer │ ──▶ ProxyManager.route()
│  website)    │   completions       │   rate-limit (Redis) │      (reads config.yaml
└──────────────┘                     │   logUsage(fire-and- │       from per-tenant dir)
                                     │     forget jsonb_set │      fetch() upstream
                                     │     to modelBreakdown│      → Hermes container
                                     │   )                  │      → SSE passthrough)
                                     └──────────┬───────────┘
                                                │
       ┌────────────────────────────────────────┼─────────────────────────┐
       │                                        │                         │
       ▼                                        ▼                         ▼
┌──────────────┐   HMAC X-Signature     ┌──────────────┐         ┌──────────────────┐
│ Hermes       │ ─────────────────────▶ │ /api/webhook │ ──────▶ │ webhook_events   │
│ container(s) │   POST /api/webhooks/  │   /hermes    │         │ (retry queue)    │
│              │   hermes               │   HMAC verify│         └──────────────────┘
└──────────────┘                        │   5 MB cap   │                  ▲
                                       └──────────────┘                  │
                                                                       │ every N min
                                                         ┌──────────────┴───────────┐
                                                         │ /api/internal/webhooks/  │
                                                         │ reprocess (cron + manual)│
                                                         └──────────────────────────┘

┌────────────────────────────┐    cookie session    ┌────────────────────────────┐
│ Agency staff (admin/dev/   │ ───────────────────▶ │ /dashboard                 │
│ support) in browser         │                     │  requireSession()          │
└────────────────────────────┘                     │  src/lib/dashboard-queries │
                                                  │  src/lib/dashboard-actions │
                                                  └────────────────────────────┘
```

Three authentication surfaces — see [AGENTS.md § Two-Layer Auth Defense](./AGENTS.md):

| Surface   | Auth                    | Lives in                  |
| --------- | ----------------------- | ------------------------- |
| Dashboard | NextAuth session cookie | `src/lib/auth-guards.ts`  |
| Gateway   | Bearer `agw_<32 hex>`   | `src/lib/api-key-auth.ts` |
| Webhook   | HMAC `X-Signature`      | `src/lib/webhook.ts`      |

---

## Prerequisites

| Tool       | Version                  | Why                                                               |
| ---------- | ------------------------ | ----------------------------------------------------------------- |
| Node.js    | **20+** (22 recommended) | Next.js 16 + native fetch streaming                               |
| npm        | 10+                      | (or pnpm/yarn — we use npm in scripts)                            |
| Docker     | 24+                      | Per-client Hermes container provisioning                          |
| PostgreSQL | **16**                   | `prisma db push` + per-route queries                              |
| Redis      | 7+ (optional)            | Distributed rate limiting; fallback is in-process                 |
| `psql`     | 16                       | Apply the two SQL migrations that `db push` can't run inside a tx |

---

## Quickstart

```bash
# 1. Install (from repo root — this installs both workspace apps in one shot)
npm install
cd agent-gateway && npm install   # the actual app lives here

# 2. Bring up Postgres
cd agent-gateway && npm run docker:up

# 3. Configure secrets — copy .env.example to .env at the repo root, then edit:
cat > ../.env <<'EOF'
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/agent_gateway
NEXTAUTH_SECRET=$(openssl rand -hex 32)
AUTH_SECRET=$NEXTAUTH_SECRET
NEXTAUTH_URL=http://localhost:3000
WEBHOOK_SECRET=$(openssl rand -hex 32)
EOF

# 4. Push schema + apply the two SQL migrations that prisma can't run in a tx
cd agent-gateway
npm run db:push                  # creates all 12 models
npm run db:apply-search-index    # messages.content_tsv + GIN
npm run db:apply-retry-index     # idx_webhooks_retry_queue (partial, CONCURRENTLY)

# 5. (Optional) seed: 1 admin + 2 clients + 2 keys + 3 skills
npm run db:seed

# 6. Run
npm run dev
```

Open <http://localhost:3000> → sign in with the seeded admin credentials (see `agent-gateway/prisma/seed.ts`).

---

## Environment variables

The full list lives in [`AGENTS.md § Environment Variables`](./AGENTS.md#environment-variables). Roadmap:

### 🔴 Required (app crashes without these)

| Variable          | Example                                                       | Notes                                                            |
| ----------------- | ------------------------------------------------------------- | ---------------------------------------------------------------- |
| `DATABASE_URL`    | `postgresql://postgres:postgres@localhost:5432/agent_gateway` | Prisma 7 datasource                                              |
| `NEXTAUTH_SECRET` | `openssl rand -hex 32`                                        | NextAuth v5 JWT signing (32+ chars)                              |
| `AUTH_SECRET`     | _same as above_                                               | NextAuth v5 dual support — keep in sync                          |
| `NEXTAUTH_URL`    | `http://localhost:3000`                                       | Callback origin                                                  |
| `WEBHOOK_SECRET`  | `openssl rand -hex 32`                                        | HMAC for inbound `/api/webhooks/hermes` — fail-closed (rule #21) |

### 🟡 Important (specific features break without these)

| Variable                           | Default                            | Feature                                                 |
| ---------------------------------- | ---------------------------------- | ------------------------------------------------------- |
| `DOCKER_SOCKET`                    | `/var/run/docker.sock`             | Per-client container provisioning (Phase 4)             |
| `HERMES_IMAGE`                     | `nousresearch/hermes-agent:latest` | Docker image pulled at provision                        |
| `DOCKER_NETWORK`                   | `agent-gateway-net`                | Bridge network so containers can reach each other       |
| `HERMES_DATA_DIR`                  | `./data`                           | Per-tenant `config.yaml` (rule #19)                     |
| `HERMES_PORT_RANGE_START` / `_END` | `8100` / `8600`                    | Host-port pool for published containers                 |
| `HERMES_HEALTH_TIMEOUT_MS`         | `5000`                             | Health probe timeout                                    |
| `HERMES_GATEWAY_TIMEOUT_MS`        | `60000`                            | Upstream fetch timeout                                  |
| `PUBLIC_BASE_URL`                  | `http://localhost:3000`            | Used by Hermes for outbound callbacks                   |
| `INTERNAL_CRON_SECRET`             | _(unset)_                          | Gates `/api/internal/webhooks/reprocess` (503 if unset) |
| `WEBHOOK_SIGNATURE_HEADER`         | `X-Signature`                      | Override the HMAC header name                           |
| `WEBHOOK_BODY_LIMIT_BYTES`         | `5242880` _(5 MB)_                 | Webhook body cap (rule #23)                             |

### 🟢 Optional (sane fallbacks if unset)

| Variable                        | Default when unset     | Feature                                          |
| ------------------------------- | ---------------------- | ------------------------------------------------ |
| `REDIS_URL`                     | in-memory token bucket | Distributed rate limiter (Phase 11)              |
| `INTERNAL_ROUTE_ALLOWED_IPS`    | allow from anywhere    | Internal route IP allowlist (rule #73, Phase 14) |
| `WEBHOOK_EVENTS_RETENTION_DAYS` | `90`                   | Retention sweep (rule #72)                       |
| `INTERNAL_METRICS_SECRET`       | `/api/metrics` is open | Prometheus scrape auth (rule #67, Phase 13)      |

### Secrets cheatsheet

```bash
# generate 64-char hex (good for NEXTAUTH_SECRET, WEBHOOK_SECRET, etc.)
openssl rand -hex 32
# or
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## npm scripts (run from `agent-gateway/`)

| Script                             | What it does                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `npm run dev`                      | Next.js dev server on `http://localhost:3000`                                                       |
| `npm run build`                    | Production build                                                                                    |
| `npm run start`                    | Production start (requires `build` first)                                                           |
| `npm run lint`                     | ESLint (Next.js config)                                                                             |
| `npm run lint:fix`                 | ESLint with `--fix`                                                                                 |
| `npm run typecheck`                | `tsc --noEmit`                                                                                      |
| `npm run format`                   | Prettier write                                                                                      |
| `npm run format:check`             | Prettier read-only check                                                                            |
| `npm run db:push`                  | Push Prisma schema to Postgres                                                                      |
| `npm run db:studio`                | Open Prisma Studio                                                                                  |
| `npm run db:seed`                  | Idempotent demo seed (1 admin + 2 clients + 2 keys + 3 skills + 3 assignments)                      |
| `npm run db:generate`              | Regenerate Prisma client types                                                                      |
| `npm run db:validate`              | Validate `prisma/schema.prisma` syntax                                                              |
| `npm run db:apply-search-index`    | Apply `messages.content_tsv` + GIN via `psql` (can't run inside `db push` tx)                       |
| `npm run db:apply-retry-index`     | Apply `idx_webhooks_retry_queue` partial index (rule #53)                                           |
| `npm run reprocess:webhooks`       | Run webhook retry dispatcher once (CLI summary as JSON)                                             |
| `npm run reprocess:webhooks:prune` | Same run but `-–prune` flag (retention sweep)                                                       |
| `npm run rollup:usage-costs`       | Expand `usage_logs.modelBreakdown` into `usage_costs` rows (Phase 15 cron — wire to your scheduler) |
| `npm run docker:up`                | `docker compose up -d postgres`                                                                     |
| `npm run docker:down`              | `docker compose down`                                                                               |

---

## API surface

### Dashboard (session cookie)

| Method                      | Path                                 | Purpose                                                  |
| --------------------------- | ------------------------------------ | -------------------------------------------------------- |
| POST                        | `/api/auth/*`                        | NextAuth handlers                                        |
| GET / POST                  | `/api/clients`                       | List + create clients                                    |
| GET / PATCH / DELETE        | `/api/clients/[id]`                  | Client detail / update / archive                         |
| GET / POST                  | `/api/clients/[id]/instance/...`     | Container lifecycle (provision / start / stop / restart) |
| POST / GET / PATCH / DELETE | `/api/clients/[id]/keys[/keyId]`     | API keys                                                 |
| GET / POST                  | `/api/clients/[id]/skills`           | Client ↔ skill assignments                               |
| DELETE                      | `/api/clients/[id]/skills/[skillId]` | Remove assignment                                        |
| GET / POST                  | `/api/skills`                        | Skills library list / create                             |
| GET / PATCH / DELETE        | `/api/skills/[id]`                   | Skill detail / update / soft-archive                     |
| GET                         | `/api/clients/[id]/costs`            | Per-model cost rows (Phase 15)                           |
| GET                         | `/api/conversations`                 | Conversation list with filters                           |
| GET                         | `/api/conversations/[id]`            | Conversation + messages + client                         |
| GET                         | `/api/conversations/[id]/messages`   | Paginated messages                                       |
| GET                         | `/api/conversations/search`          | Postgres FTS over `messages.content`                     |

### Gateway (Bearer `agw_<32 hex>`)

| Method | Path                               | Purpose                                                 |
| ------ | ---------------------------------- | ------------------------------------------------------- |
| POST   | `/api/gateway/v1/chat/completions` | OpenAI-compatible completion endpoint · SSE passthrough |

### Webhook (HMAC `X-Signature`)

| Method | Path                   | Purpose                                             |
| ------ | ---------------------- | --------------------------------------------------- |
| POST   | `/api/webhooks/hermes` | Inbound event receiver (5 MB cap, fail-closed HMAC) |

### Internal (bearer `INTERNAL_*_SECRET` + IP allowlist + token bucket)

| Method     | Path                               | Purpose                                                       |
| ---------- | ---------------------------------- | ------------------------------------------------------------- |
| POST / GET | `/api/internal/webhooks/reprocess` | Single-shot retry dispatcher (also accepts `?pruneOnly=true`) |
| GET        | `/api/webhooks/events`             | Admin-only event audit list                                   |

### Ops

| Method | Path                | Purpose                                                |
| ------ | ------------------- | ------------------------------------------------------ |
| GET    | `/api/health`       | Liveness — always 200, no deps (rule #68)              |
| GET    | `/api/health/ready` | Readiness — Postgres + Redis + Docker checks           |
| GET    | `/api/metrics`      | Prometheus scrape (gated by `INTERNAL_METRICS_SECRET`) |

---

## Project structure

```
property-web-agent/                   ← repo root
├── README.md                          ← you are here
├── AGENTS.md                          ← mandatory rules, key files map, env vars (Phase context for AI assistants)
├── ARCHITECTURE.md                    ← system architecture (in progress)
├── SCHEMA.md                          ← database schema documentation
├── PRD.md                             ← product requirements
├── TASKS.md                           ← ordered phase checklist (Phases 0-15 done)
├── SKILLS_SPEC.md                     ← skill template + lifecycle
├── .env.example                       ← copy → .env then fill secrets
├── .gitignore                         ← excludes node_modules / .env / data / generated
└── agent-gateway/                     ← the actual Next.js app (Phase 0-15 lives here)
    ├── package.json
    ├── prisma.config.ts
    ├── prisma/
    │   ├── schema.prisma              ← 11 models (User, Client, HermesInstance, ApiKey, Skill,
    │   │                                ClientSkill, Conversation, Message, UsageLog, UsageCost,
    │   │                                WebhookEvent)
    │   ├── seed.ts                    ← idempotent demo seed
    │   └── sql/
    │       ├── tsvector.sql           ← messages.content_tsv + GIN
    │       └── retry-queue-index.sql  ← idx_webhooks_retry_queue (partial, CONCURRENTLY)
    ├── scripts/
    │   ├── reprocess-webhooks.ts      ← CLI entry for cron
    │   └── rollup-usage-costs.ts      ← CLI entry for Phase 15 cron
    ├── data/                          ← per-tenant config.yaml (gitignored)
    └── src/
        ├── middleware.ts              ← edge cookie-presence check on /dashboard/*
        ├── instrumentation.ts         ← Prometheus collector + route normalizer
        ├── app/
        │   ├── login/                 ← login page + form
        │   ├── dashboard/             ← staff UI (server components)
        │   │   ├── layout.tsx         ← 250px sidebar + 64px header
        │   │   ├── page.tsx           ← overview
        │   │   ├── clients/           ← list + detail + instance control + keys + costs
        │   │   ├── skills/            ← library + detail
        │   │   └── conversations/     ← list + FTS search + thread viewer
        │   └── api/                   ← route handlers
        │       ├── auth/[...nextauth]/ ← NextAuth
        │       ├── clients/           ← Phase 3 + 4 + 12 + 15 endpoints
        │       ├── skills/            ← Phase 8 endpoints
        │       ├── conversations/     ← Phase 7 endpoints
        │       ├── gateway/v1/        ← Phase 5 gateway
        │       ├── webhooks/hermes/   ← Phase 6 receiver
        │       ├── webhooks/events/   ← Phase 14 admin listing
        │       ├── internal/webhooks/ ← Phase 11/14 cron + prune
        │       ├── health/            ← Phase 13 liveness + readiness
        │       └── metrics/           ← Phase 13 Prometheus
        └── lib/                       ← shared modules (auth, db, docker, proxy, webhook,
                                          rate-limit, validation, dashboard-queries, …)
```

---

## How cost tracking works (Phase 15 in one paragraph)

When a chat completion runs, `logUsage()` upserts `usage_logs` (one row per `clientId × date × period`) and atomically appends the model that handled the request to `modelBreakdown` JSONB via Postgres `jsonb_set`. Separately, an hourly cron (`npm run rollup:usage-costs`) expands that JSONB into `usage_costs` rows keyed by `(clientId, model, date, period)`, multiplying by the hardcoded rate in `MODEL_COSTS` (`src/lib/model-costs.ts`). The result is upserted — so the same row writes twice in a day, but the second write carries the latest totals. Dashboard widgets, the `/api/clients/[id]/costs` route, and the cost card all read **stored** cost, never recompute. When OpenAI or DeepSeek changes rates, only post-change rows pick up the new prices; historic rows stay frozen at their original rate. The forecast widget fits least-squares on the last 30 days of `totalTokens` and projects 7 days forward, clamped to `[0, 2×historicalMax]` so a single outlier can't blow up the projection.

Supported models today:

| Model name (in `MODEL_COSTS`) | Display | Input / 1M | Output / 1M |
| ----------------------------- | ------------- | ---------: | --------------------: || `gpt-4o` | GPT-4o | $5.00 | $15.00 |
| `gpt-4o-mini` | GPT-4o mini | $0.15 |                 $0.60 |
| `gpt-4-turbo` | GPT-4 Turbo | $10.00 |                $30.00 |
| `gpt-3.5-turbo` | GPT-3.5 Turbo | $0.50 |                 $1.50 |
| `deepseek-chat` | DeepSeek-V3 | $0.14 |                 $0.28 |
| `hermes-3` | Hermes-3 | $0.00 | $0.00 _(self-hosted)_ |

Unknown model keys default to `$0.00` (`UNKNOWN_MODEL`) on purpose — rule #77.

---

## Deployment

### Recommended topology

```
   ┌──────────────────┐                 ┌──────────────────┐
   │  Cloudflare /    │   HTTPS         │  Vercel          │
   │  any CDN/WAF     │ ───────────────▶│  Next.js app     │
   │  (TLS + IP rules │                 │  (serverless)    │
   │   for /api/      │                 │                  │
   │   internal/*)    │                 └────────┬─────────┘
   └──────────────────┘                          │
                                                 │ DATABASE_URL
                                                 │ REDIS_URL
                                                 ▼
                                       ┌──────────────────────┐
                                       │  Managed Postgres    │
                                       │  + Managed Redis     │
                                       └──────────────────────┘

   ┌──────────────────┐   (separate VM/bare-metal — needs Docker socket)
   │  Docker host     │
   │  orchestrating   │
   │  Hermes          │
   │  containers      │
   └──────────────────┘
```

The Next.js app **does not** need to live on a Docker host — Vercel or any Node host works. The Hermes containers need a Docker daemon accessible via `DOCKER_SOCKET`. If you co-locate, both can run on one VM.

### Environment-specific notes

| Environment      | Change                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Local dev**    | `npm run dev` + `docker compose up -d postgres` + the two `db:apply-*` scripts                                                                                                                                                                                                                                                                                                                                             |
| **Staging**      | Set `INTERNAL_METRICS_SECRET` (don't expose metrics publicly). Tighten `INTERNAL_ROUTE_ALLOWED_IPS` to your CI / scheduler IP range. Set `DATABASE_URL` to a managed Postgres with SSL.                                                                                                                                                                                                                                    |
| **Production**   | Same as staging **plus**: rotate `WEBHOOK_SECRET` and `NEXTAUTH_SECRET` per env. Configure `WEBHOOK_EVENTS_RETENTION_DAYS` (90 d default) to match your audit-log retention policy. Pin `HERMES_IMAGE` to an immutable tag (not `:latest`). Run **one** rollup cron entry per env — Hourly is the recommended cadence. Configure the webhook reprocessor on a 1-minute cron (`processPendingWebhooks({ batchSize: 50 })`). |
| **Multi-tenant** | The data model is already multi-tenant (`clientId` on every scoped row). To deploy to multiple customers, provision a separate `HermesInstance` per customer (`POST /api/clients/[id]/instance/provision`) and a per-tenant API key.                                                                                                                                                                                       |

### Cron / scheduler

Next.js 16 has no guaranteed long-lived process, so both `npm run rollup:usage-costs` and `npm run reprocess:webhooks` are single-shot CLIs. Wire them into your scheduler of choice:

```bash
# /etc/cron.d/agent-gateway
# Hourly cost rollup — catches stragglers from the previous day
0 * * * * cd /opt/agent-gateway && /usr/bin/npm run rollup:usage-costs >> /var/log/agw/rollup.log 2>&1

# Every minute: webhook retry dispatcher
* * * * * cd /opt/agent-gateway && /usr/bin/npm run reprocess:webhooks >> /var/log/agw/reprocess.log 2>&1
```

Or trigger via the internal HTTP endpoint from Vercel Cron / k8s CronJob / GitHub Actions:

```bash
curl -X POST https://your-app/api/internal/webhooks/reprocess \
  -H "Authorization: Bearer $INTERNAL_CRON_SECRET"
```

---

## Adding a new LLM model

1. Edit `agent-gateway/src/lib/model-costs.ts` — add `modelName → { displayName, inputPer1M, outputPer1M }`.
2. Document the cache-hit/cache-miss decision and any rate-override nuance in a JSDoc above the entry.
3. Add a rule to `AGENTS.md` covering provider configuration (per-Hermes `baseURL`, `modelProvider`, etc.).

The `model` field Hermes returns in its chat-completion response is the JSONB key (`model`), so whatever literal string the upstream API hands back is what gets looked up. No schema change required — `modelBreakdown` is a free-form JSONB.

---

## Further reading

- [`AGENTS.md`](./AGENTS.md) — full rule book for AI assistants, mandatory patterns, file-key map
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — system architecture (in progress)
- [`SCHEMA.md`](./SCHEMA.md) — data model documentation
- [`PRD.md`](./PRD.md) — product requirements and scope
- [`TASKS.md`](./TASKS.md) — phase-by-phase implementation checklist
- [`SKILLS_SPEC.md`](./SKILLS_SPEC.md) — skill template + lifecycle

---

## Status

**Phases 0–15 ✓ DONE.** The product is feature-complete for the planned-first-half scope; see `AGENTS.md § Phase 16+ / Production Hardening — Open TODOs` for the deferred-item backlog (real-time UI retries, budget alerts, etc.).

`npm run typecheck` and `npm run lint` are clean on the current source tree.
