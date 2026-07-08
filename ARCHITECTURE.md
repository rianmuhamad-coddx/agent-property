# ARCHITECTURE.md: Agent Gateway System Architecture

> **Stack:** Next.js 15 (App Router) + Prisma ORM + Dockerode + PostgreSQL  
> **Last Updated:** 2026-07-08

---

## 1. Technical Stack Decision

### Recommended Stack: Next.js Full-Stack (App Router)

| Layer | Technology | Justification |
|-------|-----------|---------------|
| **Framework** | Next.js 15 (App Router) | Single TypeScript codebase for API gateway + internal dashboard; server components reduce client-side JS; excellent DX |
| **ORM** | Prisma | Type-safe database access; auto-generated TypeScript types shared between API and dashboard; excellent migration system |
| **Database** | PostgreSQL 16 | Battle-tested relational DB; JSONB for flexible webhook payloads; full-text search for conversation logs |
| **Docker SDK** | Dockerode | Mature Node.js Docker API client; supports all container lifecycle operations; streaming logs |
| **HTTP Proxy** | http-proxy (or built-in Node http) | Lightweight reverse proxy for routing API calls to Hermes containers |
| **UI** | TailwindCSS + shadcn/ui | Rapid dashboard development; accessible components; dark mode support |
| **Auth** | NextAuth.js v5 (Auth.js) | Flexible auth for internal dashboard; supports credentials + OAuth providers |
| **Validation** | Zod | Request/response validation for API routes; shared types with Prisma |
| **Background Jobs** | Inngest or BullMQ | For async tasks: container provisioning, webhook processing |

### Why Not Python/FastAPI?
- A two-language codebase (Python backend + React frontend) adds deployment complexity, duplicated types, and CORS overhead for an **internal** tool.
- Hermes Agent itself handles all AI/ML logic inside Docker containers. The gateway is pure HTTP routing + CRUD + Docker orchestration — tasks at which TypeScript/Node.js excels.
- Next.js allows sharing Prisma-generated types directly between API routes and React components, eliminating an entire class of bugs.

### Why Not Go?
- While Go would offer better raw performance for proxying, the MVP requires rapid iteration on dashboard features. Next.js + Prisma provides unmatched velocity for CRUD-heavy internal tools.

---

## 2. Three-Layer Architecture

```
┌────────────────────────────────────────────────────────────────────┐
│                        LAYER 1: CLIENT LAYER                        │
│                                                                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐   │
│  │ WhatsApp │  │Web Chat  │  │  Custom  │  │  External API    │   │
│  │  Users   │  │ Widget   │  │  Apps    │  │  Consumers       │   │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────────┬─────────┘   │
│       │             │             │                  │              │
│       │             │             │    Authorization: Bearer <key> │
└───────┼─────────────┼─────────────┼──────────────────┼─────────────┘
        │             │             │                  │
        ▼             ▼             ▼                  ▼
┌────────────────────────────────────────────────────────────────────┐
│                    LAYER 2: AGENT GATEWAY (Next.js)                 │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │                    API Routes (App Router)                    │  │
│  │                                                              │  │
│  │  POST /api/gateway/v1/chat/completions    ← OpenAI-compat    │  │
│  │  POST /api/webhooks/hermes                ← Hermes webhooks  │  │
│  │  GET  /api/clients                        ← Dashboard CRUD   │  │
│  │  POST /api/clients/:id/instance/start     ← Container mgmt   │  │
│  │  GET  /api/conversations                  ← Log viewer       │  │
│  │  GET  /api/skills                         ← Skill library    │  │
│  └──────────────────────────────────────────────────────────────┘  │
│                                                                     │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────────┐  │
│  │  Auth    │ │  Router  │ │ Webhook  │ │  Docker Manager      │  │
│  │ Middleware│ │(proxy to │ │ Receiver │ │  (dockerode)         │  │
│  │          │ │container)│ │          │ │  - create container   │  │
│  │ API key  │ │client_id │ │Validate  │ │  - start/stop/restart │  │
│  │ → client │ │→ host:port│ │→ store   │ │  - health checks     │  │
│  └──────────┘ └──────────┘ └──────────┘ └──────────────────────┘  │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │                   Internal Dashboard                          │  │
│  │  /dashboard          → Overview (metrics, health)             │  │
│  │  /dashboard/clients  → Client list + CRUD                     │  │
│  │  /dashboard/clients/[id] → Detail: instance, conversations    │  │
│  │  /dashboard/skills   → Skill library                          │  │
│  │  /dashboard/conversations → Global conversation search        │  │
│  └──────────────────────────────────────────────────────────────┘  │
│                                                                     │
│                        ┌──────────────┐                             │
│                        │  PostgreSQL   │                             │
│                        │  Database     │                             │
│                        └──────────────┘                             │
└────────────────────────────────────────────────────────────────────┘
        │                                              ▲
        │  HTTP proxy (dockerode / http-proxy)         │
        │  to container host:port                      │ Webhooks
        ▼                                              │
┌────────────────────────────────────────────────────────────────────┐
│               LAYER 3: PER-CLIENT HERMES INSTANCES                  │
│                                                                     │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐    │
│  │ Client A        │  │ Client B        │  │ Client C        │    │
│  │ Container:       │  │ Container:       │  │ Container:       │    │
│  │ hermes-client-a  │  │ hermes-client-b  │  │ hermes-client-c  │    │
│  │ Port: 3001       │  │ Port: 3002       │  │ Port: 3003       │    │
│  │                  │  │                  │  │                  │    │
│  │ ┌──────────────┐ │  │ ┌──────────────┐ │  │ ┌──────────────┐ │   │
│  │ │ Hermes Agent │ │  │ │ Hermes Agent │ │  │ │ Hermes Agent │ │   │
│  │ │ Runtime      │ │  │ │ Runtime      │ │  │ │ Runtime      │ │   │
│  │ └──────┬───────┘ │  │ └──────┬───────┘ │  │ └──────┬───────┘ │   │
│  │        │         │  │        │         │  │        │         │   │
│  │ ┌──────┴───────┐ │  │ ┌──────┴───────┐ │  │ ┌──────┴───────┐ │   │
│  │ │ MCP Servers  │ │  │ │ MCP Servers  │ │  │ │ MCP Servers  │ │   │
│  │ │ - DB (per    │ │  │ │ - Calendar   │ │  │ │ - CRM        │ │   │
│  │ │   client)    │ │  │ │ - Email      │ │  │ │ - Payment    │ │   │
│  │ └──────────────┘ │  │ └──────────────┘ │  │ └──────────────┘ │   │
│  │                  │  │                  │  │                  │   │
│  │ ┌──────────────┐ │  │ ┌──────────────┐ │  │ ┌──────────────┐ │   │
│  │ │ Skills       │ │  │ │ Skills       │ │  │ │ Skills       │ │   │
│  │ │ - FAQ        │ │  │ │ - FAQ        │ │  │ │ - Lead Qual  │ │   │
│  │ │ - Scheduling │ │  │ │ - Support    │ │  │ │ - Follow-up  │ │   │
│  │ └──────────────┘ │  │ └──────────────┘ │  │ └──────────────┘ │   │
│  │                  │  │                  │  │                  │   │
│  │ ┌──────────────┐ │  │ ┌──────────────┐ │  │ ┌──────────────┐ │   │
│  │ │ Model        │ │  │ │ Model        │ │  │ │ Model        │ │   │
│  │ │ Provider     │ │  │ │ Provider     │ │  │ │ Provider     │ │   │
│  │ │ (OpenRouter) │ │  │ │ (Nous Portal)│ │  │ │ (Own API key)│ │   │
│  │ └──────────────┘ │  │ └──────────────┘ │  │ └──────────────┘ │   │
│  └─────────────────┘  └─────────────────┘  └─────────────────┘    │
│                                                                     │
│              Docker Network: agent-gateway-net (bridge)              │
└────────────────────────────────────────────────────────────────────┘
```

---

## 3. Layer Details

### 3.1 Client Layer

The client layer encompasses all touchpoints where end-users interact with the AI agent:

- **WhatsApp:** End-users message the client's WhatsApp Business number. Hermes's built-in messaging gateway handles WhatsApp connectivity via the WhatsApp Business API or Baileys (open-source WhatsApp Web client). The gateway connects directly to Hermes — the Agent Gateway does not intermediate WhatsApp traffic.
- **Web Chat Widget:** A simple embeddable chat widget that calls the Agent Gateway's `/v1/chat/completions` endpoint with the client's API key.
- **Custom Applications:** Clients can build their own frontends that consume the OpenAI-compatible API.
- **External API Consumers:** Third-party tools (Zapier, Make, custom scripts) that interact with the agent programmatically.

**Authentication flow:** All requests to the Agent Gateway must include `Authorization: Bearer <api_key>`. The gateway resolves the API key to a `client_id` and routes to the appropriate Hermes container.

### 3.2 Agent Gateway Layer (Next.js)

This is the **custom-built orchestration layer** — the primary deliverable of this project.

#### 3.2.1 API Routing Engine

The core routing function:

```
1. Request arrives at POST /api/gateway/v1/chat/completions
2. Extract API key from Authorization header
3. Lookup client_id from api_keys table (hashed comparison)
4. Lookup hermes_instances for this client_id → get container host:port
5. Validate container is running (health check or DB status)
6. Proxy the request to http://{host}:{port}/v1/chat/completions
7. Stream or return the response to the caller
8. Log the interaction (conversations, messages, usage_logs)
```

#### 3.2.2 Docker Manager (dockerode)

The gateway manages Hermes containers through Docker's API:

```typescript
// Key operations (pseudocode)
DockerManager.createInstance(clientId, config)  // docker.createContainer()
DockerManager.startInstance(instanceId)          // container.start()
DockerManager.stopInstance(instanceId)           // container.stop()
DockerManager.removeInstance(instanceId)         // container.remove()
DockerManager.getLogs(instanceId)                // container.logs()
DockerManager.healthCheck(instanceId)            // container.inspect()
```

**Container configuration per client:**
- Base image: `nousresearch/hermes-agent:latest`
- Volume mount: `./data/{client_id}:/opt/data` (persistent storage for skills, memory, config)
- Port mapping: dynamically assigned port → container port 8642 (API) and optionally container port for the messaging gateway
- Environment variables: `API_SERVER_ENABLED=true`, `API_SERVER_KEY=<generated>`, model provider credentials
- Network: all containers on a shared Docker bridge network for communication

#### 3.2.3 Webhook Receiver

Hermes instances can be configured to send webhooks to the Agent Gateway:

- **Endpoint:** `POST /api/webhooks/hermes`
- **Payload signature:** HMAC verification using a shared secret
- **Events:** message.sent, message.received, tool.called, error.occurred
- **Processing:** Store raw payload in `webhook_events` table, then normalize into `conversations` and `messages` tables

#### 3.2.4 Internal Dashboard

The dashboard is built as Next.js pages within the same app, using:

- **Layout:** Sidebar navigation + main content area
- **Auth:** NextAuth.js with credentials provider (email/password for agency staff)
- **Data access:** Prisma client in server components and API routes; React Query (TanStack Query) for client-side data fetching
- **Real-time updates:** Polling (MVP) or Server-Sent Events for container status

### 3.3 Per-Client Hermes Instance Layer

Each client gets a dedicated Hermes Agent container:

#### Isolation Model
- **One container per client** — no shared state between clients
- Each container has its own:
  - Persistent volume (`/opt/data`) for skills, memory, conversation history
  - Model provider configuration (different tiers can use different providers)
  - MCP server connections (different clients need different tools)
  - Skill set (selected from the agency's skill library)
  - WhatsApp/messaging gateway configuration

#### MCP Integration
Hermes connects to MCP (Model Context Protocol) servers for external tool access:
- **Database MCP:** Client-specific database (e.g., property listings for a real estate agent)
- **Calendar MCP:** Google Calendar / Cal.com for appointment scheduling
- **CRM MCP:** HubSpot / Salesforce for lead management
- **Custom MCPs:** Agency-built MCP servers for industry-specific needs

MCP servers can be shared across clients (with appropriate data isolation) or deployed per-client depending on the use case.

#### Model Provider Flexibility
Each Hermes instance can be configured to use a different LLM provider:
- **Basic tier:** OpenRouter with cost-optimized models (e.g., Llama 3, Mistral)
- **Pro tier:** Nous Portal or higher-capability models
- **Enterprise tier:** Client's own API key for their preferred provider

---

## 4. Key Technical Decisions

### 4.1 Docker per Client vs. Multi-Tenant Hermes

| Approach | Pros | Cons | Verdict |
|----------|------|------|---------|
| **One container per client** | Strong isolation; independent scaling; different configs/models per client; easy to destroy/rebuild | Higher resource overhead; more complex orchestration | ✅ **Chosen** — isolation and flexibility are critical for an agency model |
| **Multi-tenant (profiles within single Hermes)** | Lower resource usage; simpler deployment | Weaker isolation; single point of failure; harder to customize per client | Not chosen — risk of cross-client data leakage is unacceptable |

### 4.2 Webhook-Based Conversation Logging

Hermes can be configured to fire webhooks on conversation events. The Agent Gateway captures these for centralized logging.

**Alternative considered:** Direct database logging within Hermes → rejected because it violates the "Hermes is a black box" principle. The gateway should not reach into Hermes internals.

**Configuration per container:** Hermes `config.yaml`:
```yaml
hooks:
  - name: conversation-logger
    type: webhook
    url: "https://gateway.example.com/api/webhooks/hermes"
    events: [message.sent, message.received, tool.called]
    secret: "${WEBHOOK_SECRET}"
```

### 4.3 MCP for External Data

MCP servers are the bridge between Hermes and client-specific external systems:

- **Standard MCPs:** Agency maintains a library of reusable MCP servers (database, calendar, CRM, email)
- **Custom MCPs:** Built per-client for industry-specific integrations
- **Configuration:** MCP server endpoints are configured in each Hermes container's `config.yaml`

### 4.4 Skill Deployment Flow

```
Agency Developer creates skill
        │
        ▼
Skill stored in skills table (SKILL.md + references/*)
        │
        ▼
Skill assigned to client via client_skills table
        │
        ▼
Docker provisioning script copies skill files
into container's /opt/data/skills/ directory
        │
        ▼
Hermes loads skills on startup
```

---

## 5. Network Topology

```
Internet
   │
   ▼
┌──────────────────────┐
│   Nginx / Caddy      │  ← Reverse proxy (TLS termination)
│   (or Cloudflare)    │
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│   Next.js App        │  ← Agent Gateway (port 3000)
│   - API Routes       │
│   - Dashboard        │
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│   Docker Bridge      │  ← agent-gateway-net (172.20.0.0/16)
│   Network            │
│                      │
│  ┌────────────────┐  │
│  │ Hermes Client A │  │  ← 172.20.0.10:8642
│  └────────────────┘  │
│  ┌────────────────┐  │
│  │ Hermes Client B │  │  ← 172.20.0.11:8642
│  └────────────────┘  │
│  ┌────────────────┐  │
│  │ Hermes Client C │  │  ← 172.20.0.12:8642
│  └────────────────┘  │
│  ┌────────────────┐  │
│  │ PostgreSQL     │  │  ← 172.20.0.2:5432
│  └────────────────┘  │
└──────────────────────┘
```

All service-to-service communication happens within the Docker bridge network. Only the Next.js app is exposed to the outside world via the reverse proxy.

---

## 6. Deployment Architecture

### MVP: Single VPS

```
VPS (8GB RAM, 4 vCPU)
├── Nginx (reverse proxy + TLS)
├── Next.js App (Agent Gateway)
├── PostgreSQL (Docker container)
└── Hermes Containers (1 per client, ~500MB RAM each)
    └── Estimated capacity: ~10-12 clients on 8GB
```

### Scale-Up Path

```
Phase 2: Multiple VPS
├── VPS 1: Agent Gateway + PostgreSQL + small clients
├── VPS 2: Hermes containers for medium/large clients
└── Managed PostgreSQL (AWS RDS / Supabase) for production DB

Phase 3: Orchestrated
├── Docker Swarm or Nomad for container orchestration
├── Managed PostgreSQL with read replicas
├── Redis for caching and rate limiting
└── Prometheus + Grafana for monitoring
```

---

## 7. Security Model

| Concern | Approach |
|---------|----------|
| **API authentication** | Hashed API keys (SHA-256) stored in DB; constant-time comparison |
| **Dashboard authentication** | NextAuth.js with credentials provider; session-based auth |
| **Container isolation** | Docker bridge network; no inter-container communication allowed unless explicitly permitted |
| **Webhook verification** | HMAC-SHA256 signature validation using per-client shared secret |
| **HTTPS** | TLS termination at reverse proxy (Nginx/Caddy/Cloudflare) |
| **Secrets management** | Environment variables for Docker host; `.env` files (never committed) |
| **Database access** | PostgreSQL with password auth; only accessible from Docker network |
