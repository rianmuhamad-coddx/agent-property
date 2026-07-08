# TASKS.md: Technical Implementation Checklist

> **Stack:** Next.js 15 (App Router) + Prisma + Dockerode + PostgreSQL  
> **Last Updated:** 2026-07-08

---

## Phase 0: Repository & Environment Setup

- [ ] **T0.1** Initialize Next.js project with TypeScript
  ```bash
  npx create-next-app@latest agent-gateway --typescript --tailwind --eslint --app --src-dir
  ```
- [ ] **T0.2** Install core dependencies
  ```bash
  npm install prisma @prisma/client dockerode zod next-auth@beta bcryptjs
  npm install http-proxy @types/http-proxy
  npm install @tailwindcss/forms @tailwindcss/typography
  ```
- [ ] **T0.3** Install UI dependencies
  ```bash
  npx shadcn@latest init
  npx shadcn@latest add button card input table dialog dropdown-menu sheet badge separator skeleton toast tabs form select textarea
  ```
- [ ] **T0.4** Install dev dependencies
  ```bash
  npm install -D @types/dockerode @types/bcryptjs tsx
  ```
- [ ] **T0.5** Set up Prisma with PostgreSQL provider
  ```bash
  npx prisma init --datasource-provider postgresql
  ```
- [ ] **T0.6** Create `.env.local` with required variables:
  ```env
  DATABASE_URL=postgresql://agent_gateway:password@localhost:5432/agent_gateway
  NEXTAUTH_SECRET=<generated>
  NEXTAUTH_URL=http://localhost:3000
  DOCKER_SOCKET=/var/run/docker.sock
  HERMES_IMAGE=nousresearch/hermes-agent:latest
  WEBHOOK_SECRET=<generated>
  ```
- [ ] **T0.7** Create `docker-compose.yml` for local dev (PostgreSQL + sample Hermes instance)
- [ ] **T0.8** Set up ESLint + Prettier config, add lint scripts to `package.json`
- [ ] **T0.9** Create project directory structure:
  ```
  src/
  ├── app/
  │   ├── api/
  │   │   ├── gateway/v1/chat/completions/
  │   │   ├── webhooks/hermes/
  │   │   ├── clients/
  │   │   ├── instances/
  │   │   ├── skills/
  │   │   ├── conversations/
  │   │   └── auth/
  │   └── dashboard/
  │       ├── layout.tsx
  │       ├── page.tsx
  │       ├── clients/
  │       ├── skills/
  │       └── conversations/
  ├── lib/
  │   ├── db.ts              # Prisma client singleton
  │   ├── auth.ts            # NextAuth config
  │   ├── docker.ts          # Dockerode manager
  │   ├── proxy.ts           # HTTP proxy to Hermes
  │   ├── webhook.ts         # Webhook verification & processing
  │   └── utils.ts           # Shared utilities
  ├── components/
  │   ├── ui/                # shadcn/ui components
  │   ├── dashboard/         # Dashboard-specific components
  │   └── shared/            # Shared components
  └── types/
      └── index.ts           # Shared TypeScript types
  ```

- [ ] **T0.10** Verify dev environment: `npm run dev` starts without errors

---

## Phase 1: Database & Prisma Schema

- [ ] **T1.1** Write complete Prisma schema in `prisma/schema.prisma` based on SCHEMA.md
- [ ] **T1.2** Define all enums: `Tier`, `ClientStatus`, `InstanceStatus`, `MessageRole`, `UsagePeriod`, `UserRole`
- [ ] **T1.3** Run initial migration:
  ```bash
  npx prisma migrate dev --name init
  ```
- [ ] **T1.4** Verify migration: `npx prisma studio` and confirm all tables exist
- [ ] **T1.5** Write seed file (`prisma/seed.ts`) with:
  - 1 admin user (email: admin@agency.com)
  - 2 sample clients (different industries)
  - 2 sample API keys
  - 3 sample skills (FAQ, scheduling, lead qualification)
  - Skill-client assignments
- [ ] **T1.6** Run seed and verify data in Prisma Studio
- [ ] **T1.7** Add `prisma:seed` script to `package.json`

---

## Phase 2: Authentication & Authorization

- [ ] **T2.1** Configure NextAuth.js with credentials provider
- [ ] **T2.2** Create login page (`/login`)
- [ ] **T2.3** Implement password hashing (bcrypt) in seed + registration flow
- [ ] **T2.4** Add middleware for protected routes (`/dashboard/*`)
- [ ] **T2.5** Implement API key authentication middleware for gateway routes
  - Extract `Authorization: Bearer <key>` header
  - Hash key and compare against `api_keys.key_hash`
  - Attach `client_id` and `tier` to request context
- [ ] **T2.6** Add role-based access control (admin vs. developer vs. support) for dashboard pages
- [ ] **T2.7** Test: can't access dashboard without login; can't access gateway without valid API key

---

## Phase 3: Client Management API

- [ ] **T3.1** `GET /api/clients` — list all clients (with search, filter, pagination)
- [ ] **T3.2** `POST /api/clients` — create new client
- [ ] **T3.3** `GET /api/clients/[id]` — get client detail
- [ ] **T3.4** `PATCH /api/clients/[id]` — update client
- [ ] **T3.5** `DELETE /api/clients/[id]` — archive client (soft delete)
- [ ] **T3.6** Zod validation schemas for all client endpoints
- [ ] **T3.7** Test all endpoints with curl or Postman

---

## Phase 4: Docker Container Manager (dockerode)

- [ ] **T4.1** Implement `DockerManager` class in `src/lib/docker.ts`:
  ```
  createInstance(clientConfig) → container
  startInstance(containerId)
  stopInstance(containerId)
  restartInstance(containerId)
  removeInstance(containerId)
  getInstanceLogs(containerId, tail?)
  healthCheck(containerId) → status
  listContainers(filter?)
  ```
- [ ] **T4.2** Implement Hermes container configuration generator:
  - Generate `config.yaml` from client settings (model, skills, webhook URL)
  - Set environment variables (API key, model provider creds)
  - Mount volume: `./data/{client_slug}:/opt/data`
  - Assign available port from pool
- [ ] **T4.3** Implement port pool management (allocate/deallocate ports)
- [ ] **T4.4** Implement container health check (poll `/health` on Hermes API)
- [ ] **T4.5** `POST /api/clients/[id]/instance/provision` — provision a new Hermes container
- [ ] **T4.6** `POST /api/clients/[id]/instance/start` — start container
- [ ] **T4.7** `POST /api/clients/[id]/instance/stop` — stop container
- [ ] **T4.8** `POST /api/clients/[id]/instance/restart` — restart container
- [ ] **T4.9** `GET /api/clients/[id]/instance` — get instance status
- [ ] **T4.10** Test full lifecycle: create → provision → start → stop → restart → remove

---

## Phase 5: API Gateway Routing

- [ ] **T5.1** Implement `ProxyManager` in `src/lib/proxy.ts`:
  ```
  routeRequest(apiKey, requestBody) → Hermes response
  ```
- [ ] **T5.2** `POST /api/gateway/v1/chat/completions` route handler:
  1. Authenticate API key → get `client_id`
  2. Look up `hermes_instances` for this client → get `host:port`
  3. Verify container status is `running`
  4. Proxy the request body (OpenAI chat completions format) to Hermes
  5. Stream or return the response
  6. Log usage (increment `usage_logs`)
- [ ] **T5.3** Implement streaming support (SSE passthrough from Hermes)
- [ ] **T5.4** Implement rate limiting middleware (per-client, based on tier)
- [ ] **T5.5** Implement error handling: container down, timeout, Hermes returns error
- [ ] **T5.6** Test with curl: send chat completion request → verify response from Hermes

---

## Phase 6: Webhook Integration

- [ ] **T6.1** `POST /api/webhooks/hermes` route handler:
  1. Verify HMAC signature
  2. Store raw payload in `webhook_events`
  3. Process event based on `event_type`:
     - `message.sent` / `message.received` → upsert into `conversations` + `messages`
     - `tool.called` → update message with `tool_calls` / `tool_results`
     - `error.occurred` → log and alert
  4. Mark event as `processed`
- [ ] **T6.2** Implement HMAC signature verification utility
- [ ] **T6.3** Implement webhook event processor (async background job via Inngest or simple async handler)
- [ ] **T6.4** Configure webhook URL in Hermes `config.yaml` template (during container provisioning)
- [ ] **T6.5** Test end-to-end: send message to Hermes → webhook fires → gateway stores conversation

---

## Phase 7: Conversation & Message APIs

- [ ] **T7.1** `GET /api/conversations` — list conversations (with pagination, client filter, date range, status filter)
- [ ] **T7.2** `GET /api/conversations/[id]` — get conversation detail with all messages
- [ ] **T7.3** `GET /api/conversations/[id]/messages` — get messages for a conversation
- [ ] **T7.4** Implement full-text search across conversations and messages
- [ ] **T7.5** Test message retrieval and search with webhook-generated data

---

## Phase 8: Skill Management API

- [ ] **T8.1** `GET /api/skills` — list all skills (with filter by category, industry)
- [ ] **T8.2** `POST /api/skills` — create new skill (upload SKILL.md content + reference files)
- [ ] **T8.3** `GET /api/skills/[id]` — get skill detail
- [ ] **T8.4** `PATCH /api/skills/[id]` — update skill (version bump)
- [ ] **T8.5** `DELETE /api/skills/[id]` — delete skill (only if not assigned to any active client)
- [ ] **T8.6** `POST /api/clients/[id]/skills` — assign skill to client
- [ ] **T8.7** `DELETE /api/clients/[id]/skills/[skillId]` — remove skill from client
- [ ] **T8.8** `GET /api/clients/[id]/skills` — list skills assigned to a client
- [ ] **T8.9** Test skill CRUD and assignment flow

---

## Phase 9: Internal Dashboard — Core Pages

- [ ] **T9.1** Dashboard layout with sidebar navigation
  - Navigation items: Overview, Clients, Skills, Conversations, Settings
  - User avatar + role display + logout
- [ ] **T9.2** Overview page (`/dashboard`)
  - Stats cards: total clients, active instances, conversations today, total tokens
  - Container health summary (green/yellow/red indicators)
  - Recent conversations feed
- [ ] **T9.3** Client list page (`/dashboard/clients`)
  - Table with columns: name, industry, tier, instance status, last active
  - Search bar, industry filter, tier filter
  - "New Client" button → create client form (modal or slide-over)
- [ ] **T9.4** Client detail page (`/dashboard/clients/[id]`)
  - Client info section (name, industry, contact, tier)
  - Instance control panel (provision, start, stop, restart buttons + status badge + logs)
  - Assigned skills list with add/remove
  - Recent conversations list (last 10)
  - Usage stats summary (tokens, requests, cost)
- [ ] **T9.5** Skill library page (`/dashboard/skills`)
  - Card grid or table of all skills
  - Filter by category, industry
  - Create new skill button → form with SKILL.md editor (Monaco or textarea)
  - Click skill → detail view with full SKILL.md content
- [ ] **T9.6** Conversation viewer (`/dashboard/conversations`)
  - Global search across all conversations
  - Filter by client, channel, date range, status
  - Click conversation → message thread view (chat-style UI)
  - Message bubbles: user (left) / assistant (right), timestamps, token usage

---

## Phase 10: Internal Dashboard — Interactions & Polish

- [ ] **T10.1** Implement loading states (skeletons) for all data-dependent components
- [ ] **T10.2** Implement error states (error cards with retry) for failed API calls
- [ ] **T10.3** Implement empty states (illustrations + CTA) for empty lists
- [ ] **T10.4** Add toast notifications for actions (client created, instance started, skill assigned)
- [ ] **T10.5** Add confirmation dialogs for destructive actions (stop instance, archive client)
- [ ] **T10.6** Implement real-time container status polling (every 10 seconds)
- [ ] **T10.7** Add dark mode toggle (Tailwind dark mode class strategy)
- [ ] **T10.8** Responsive design: mobile-friendly sidebar (collapsible), tables → cards on small screens

---

## Phase 11: Usage Tracking & Logging

- [ ] **T11.1** Implement usage aggregation job (runs hourly/daily):
  - Aggregate `messages` token usage → `usage_logs`
  - Calculate estimated costs based on model pricing
- [ ] **T11.2** `GET /api/usage` — get usage summary (with client filter, date range)
- [ ] **T11.3** `GET /api/usage/[clientId]` — get usage detail for a specific client
- [ ] **T11.4** Add usage chart to client detail page (simple bar chart showing daily tokens)
- [ ] **T11.5** Add global usage to overview page

---

## Phase 12: API Keys Management

- [ ] **T12.1** `POST /api/clients/[id]/keys` — generate new API key (return full key only once)
- [ ] **T12.2** `GET /api/clients/[id]/keys` — list keys for a client (only show prefix, not full key)
- [ ] **T12.3** `PATCH /api/clients/[id]/keys/[keyId]` — update key (name, scopes, rate limit, active/inactive)
- [ ] **T12.4** `DELETE /api/clients/[id]/keys/[keyId]` — revoke key
- [ ] **T12.5** API key generation: format `agw_` + 32 random hex chars; hash before storage
- [ ] **T12.6** Add API key management UI to client detail page

---

## Phase 13: Monitoring & Observability

- [ ] **T13.1** Structured logging with `pino` or `winston` (JSON format)
- [ ] **T13.2** Health check endpoint: `GET /api/health` (returns DB status, Docker socket status, uptime)
- [ ] **T13.3** Prometheus metrics endpoint: `GET /api/metrics` (request count, latency, error rate, active containers)
- [ ] **T13.4** Error tracking: integrate Sentry or similar (optional for MVP)
- [ ] **T13.5** Docker container log streaming to dashboard (read-only, last N lines)

---

## Phase 14: Deployment

- [ ] **T14.1** Create production `Dockerfile` for the Next.js app
- [ ] **T14.2** Create production `docker-compose.yml` (Next.js + PostgreSQL + optional Redis)
- [ ] **T14.3** Set up Nginx reverse proxy config for TLS + routing
- [ ] **T14.4** Set up CI/CD pipeline (GitHub Actions):
  - Lint + type check on PR
  - Run migrations on merge to main
  - Build and deploy Docker image
- [ ] **T14.5** Write deployment docs (`DEPLOYMENT.md`)
- [ ] **T14.6** Set up database backup cron job
- [ ] **T14.7** Production checklist: env vars, secrets, firewall rules, swap file, monitoring alerts

---

## Phase 15: Testing & Documentation

- [ ] **T15.1** Unit tests: `DockerManager`, `ProxyManager`, auth middleware, webhook verification
- [ ] **T15.2** Integration tests: API endpoints (client CRUD, instance lifecycle)
- [ ] **T15.3** E2E test (optional for MVP): provision client → send chat request → verify conversation logged
- [ ] **T15.4** API documentation: document all endpoints (OpenAPI/Swagger or markdown)
- [ ] **T15.5** README.md with setup instructions, architecture overview, and links to all docs
- [ ] **T15.6** Update AGENTS.md with current build phase

---

## Dependency Graph (Simplified)

```
Phase 0 (Setup)
  └─▶ Phase 1 (DB Schema)
        ├─▶ Phase 2 (Auth)
        │     ├─▶ Phase 3 (Client API)
        │     │     └─▶ Phase 9 (Dashboard Pages)
        │     ├─▶ Phase 4 (Docker Manager)
        │     │     └─▶ Phase 5 (Gateway Routing)
        │     │           └─▶ Phase 6 (Webhooks)
        │     │                 └─▶ Phase 7 (Conversations API)
        │     │                       └─▶ Phase 9 (Dashboard Pages, cont.)
        │     └─▶ Phase 8 (Skills API)
        │           └─▶ Phase 9 (Dashboard Pages, cont.)
        └─▶ Phase 11 (Usage Logging)
              └─▶ Phase 12 (API Keys)

Phase 10 (Dashboard Polish) ← can start after Phase 9
Phase 13 (Monitoring) ← can start anytime
Phase 14 (Deployment) ← can start after Phase 5
Phase 15 (Testing) ← ongoing
```

---

## Work Estimation

| Phase | Estimated Effort | Priority |
|-------|-----------------|----------|
| Phase 0: Setup | 0.5 day | P0 |
| Phase 1: Database | 1 day | P0 |
| Phase 2: Auth | 1 day | P0 |
| Phase 3: Client API | 1 day | P0 |
| Phase 4: Docker Manager | 1.5 days | P0 |
| Phase 5: Gateway Routing | 1 day | P0 |
| Phase 6: Webhooks | 1 day | P0 |
| Phase 7: Conversations API | 0.5 day | P1 |
| Phase 8: Skills API | 0.5 day | P1 |
| Phase 9: Dashboard Core | 2 days | P0 |
| Phase 10: Dashboard Polish | 1 day | P1 |
| Phase 11: Usage Tracking | 0.5 day | P1 |
| Phase 12: API Keys | 0.5 day | P1 |
| Phase 13: Monitoring | 0.5 day | P2 |
| Phase 14: Deployment | 1 day | P0 |
| Phase 15: Testing & Docs | 1 day | P1 |
| **Total** | **~14 days** | |

---

## How to Use This Checklist

1. Work phase-by-phase in order
2. Check off items as completed
3. Commit after each completed task or logical group
4. Update the `Current Build Phase` in `AGENTS.md` after completing each phase
5. When starting a new coding session, read `TASKS.md` first to know where to continue
