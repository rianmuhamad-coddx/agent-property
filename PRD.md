# PRD: Agent Gateway — Agency AI Agent Provisioning Platform

> **Version:** 1.0 — MVP  
> **Status:** Planning  
> **Last Updated:** 2026-07-08

---

## 1. Problem Statement

An agency providing AI agent development services for SMEs and startups needs to provision, manage, and monitor AI agents for **multiple clients simultaneously**. Each client may operate in a different industry (real estate, healthcare, legal, e-commerce, etc.) and requires different agent behaviors — FAQ answering, lead qualification, appointment scheduling, automated follow-up, and escalation to human operators.

Today, building and deploying a dedicated AI agent per client involves significant manual toil: spinning up infrastructure, configuring messaging channels (especially WhatsApp), wiring up tools and integrations, monitoring conversations, and tracking usage for billing. Without a centralized provisioning platform, this overhead scales linearly with client count and becomes unsustainable.

**The Agent Gateway platform solves this** by providing a thin, centralized orchestration layer that:

- Provisions isolated Hermes Agent containers per client
- Routes API calls and webhooks to the correct agent instance
- Logs conversations for monitoring and billing
- Provides an internal dashboard for agency staff to manage clients, skills, and usage

---

## 2. Target Users

### Primary: Internal Agency Staff
| Role | Needs |
|------|-------|
| **Agency Admin** | Provision new clients, assign service tiers, view billing/usage across all clients |
| **Agent Developer** | Create and manage reusable skill packages, map skills to clients, monitor agent performance |
| **Support / Ops** | View conversation logs, troubleshoot client issues, handle escalations |

### Secondary: Client End-Users (Phase 2+)
- Business owners who interact with their AI agent via WhatsApp or web chat
- (Note: client-facing self-service portal is explicitly out of MVP scope)

---

## 3. MVP Features

### 3.1 Client Management
- Create, read, update, archive client records
- Assign service tier (Basic / Pro / Enterprise)
- Store client metadata (business name, industry, timezone, contact info)

### 3.2 Hermes Instance Provisioning
- **One-click provisioning:** Spin up a new Hermes Agent Docker container for a client
- Automated port assignment and container lifecycle management
- Per-client environment configuration (model provider, API keys, skill set)
- Container health monitoring (status: running / stopped / error)

### 3.3 API Gateway (Core Routing Layer)
- OpenAI-compatible API endpoint (`/v1/chat/completions`) that accepts requests from client-facing apps
- Per-client API key authentication
- Route incoming requests to the correct Hermes instance based on `client_id` → container mapping
- Rate limiting per client based on service tier

### 3.4 Webhook Reception
- Receive webhooks from Hermes instances (conversation events, tool calls, errors)
- Store webhook payloads for logging and monitoring
- Forward relevant events to internal notification channels (Slack, email)

### 3.5 Conversation Logging & Monitoring
- Log all messages exchanged between end-users and Hermes agents
- Store metadata: client, timestamp, message direction (inbound/outbound), channel (WhatsApp/web)
- Basic search and filter for support staff to review conversations

### 3.6 Skill Management
- CRUD for reusable skill templates (following agentskills.io format)
- Assign/unassign skills to specific clients
- Skill version tracking

### 3.7 Internal Dashboard
- Overview page: active clients, total conversations today, container health
- Client detail page: instance status, recent conversations, assigned skills, usage stats
- Simple conversation viewer with search and filter
- Provisioning interface (create client → deploy instance)

---

## 4. Out of Scope (MVP)

| Item | Rationale |
|------|-----------|
| Client-facing self-service portal | Phase 2 — MVP is internal dashboard only |
| Automated billing/invoicing | Phase 2 — MVP tracks usage logs; billing is manual |
| Multi-region deployment | MVP runs on a single VPS |
| Custom model fine-tuning interface | Use Nous Portal / OpenRouter for now |
| Client-facing analytics dashboards | Phase 2 |
| SSO / OAuth for agency staff | MVP uses simple email/password or API key auth |
| Automated A/B testing of agent behaviors | Future |
| WhatsApp Business API direct integration | Delegated to Hermes's built-in messaging gateway |

---

## 5. Functional Requirements

### FR-1: Client Provisioning
- Agency admin can create a new client with name, industry, service tier
- System automatically provisions a Hermes Agent Docker container
- System generates a unique API key for the client
- Admin can start, stop, restart, or destroy a client's Hermes instance

### FR-2: API Routing
- External requests arrive at `POST /api/gateway/v1/chat/completions` with `Authorization: Bearer <api_key>`
- Gateway validates API key, resolves to client → container
- Gateway proxies the request to the appropriate Hermes instance
- Gateway returns the Hermes response to the caller

### FR-3: Webhook Handling
- Gateway exposes `POST /api/webhooks/hermes` endpoint
- Hermes instances send conversation events (message sent/received, tool calls) to this endpoint
- Gateway stores all webhook payloads in the database
- Gateway enriches webhook data with client context

### FR-4: Conversation Logging
- Every message is logged with: client_id, conversation_id, sender, content, timestamp, channel
- Support staff can search conversations by client, date range, or keyword
- Support staff can view full conversation threads

### FR-5: Skill Management
- Admin/developer can upload skill packages (SKILL.md + references/ + scripts/)
- Skills are stored in a versioned repository structure
- Skills can be assigned to one or more clients
- Hermes instance loads assigned skills on startup

### FR-6: Dashboard
- Summary dashboard with key metrics (active clients, message volume, errors)
- Client list with search and filter
- Client detail view with instance controls and conversation viewer
- Skill library browser

---

## 6. Non-Functional Requirements

| Category | Requirement |
|----------|-------------|
| **Performance** | Gateway routing latency < 50ms overhead (excluding Hermes response time) |
| **Availability** | Gateway uptime ≥ 99.5% during business hours |
| **Security** | All API communication over HTTPS; API keys stored hashed; Docker containers on isolated network |
| **Scalability** | Support up to 50 concurrent Hermes instances on a single 8GB VPS |
| **Data Retention** | Conversation logs retained for 90 days by default (configurable per client) |
| **Observability** | Structured logging (JSON); health check endpoints; Prometheus metrics endpoint |
| **Recoverability** | Database backups daily; container state stored in DB for recovery |

---

## 7. System Architecture (High-Level)

```
┌─────────────────────────────────────────────────┐
│                CLIENT LAYER                      │
│  WhatsApp │ Web Chat │ Custom Apps │ API Clients │
└──────────────────────┬──────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────┐
│              AGENT GATEWAY (Next.js)             │
│  ┌──────────┐ ┌──────────┐ ┌──────────────────┐ │
│  │ API Auth │ │  Router  │ │ Internal Dashboard│ │
│  │  & Rate  │ │(proxy to │ │    (React SPA)    │ │
│  │ Limiting │ │containers)│ │                   │ │
│  └──────────┘ └──────────┘ └──────────────────┘ │
│  ┌──────────┐ ┌──────────┐ ┌──────────────────┐ │
│  │ Webhook  │ │Conversatn│ │   Docker Mgmt    │ │
│  │ Receiver │ │  Logger  │ │   (dockerode)    │ │
│  └──────────┘ └──────────┘ └──────────────────┘ │
│              PostgreSQL Database                 │
└──────────────────────┬──────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────┐
│          PER-CLIENT HERMES INSTANCES             │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐       │
│  │ Client A │  │ Client B │  │ Client C │  ...  │
│  │ :3001    │  │ :3002    │  │ :3003    │       │
│  │ MCP +    │  │ MCP +    │  │ MCP +    │       │
│  │ Skills   │  │ Skills   │  │ Skills   │       │
│  └──────────┘  └──────────┘  └──────────┘       │
└─────────────────────────────────────────────────┘
```

---

## 8. Milestones

| Phase | Duration | Deliverables |
|-------|----------|--------------|
| **M0: Foundation** | Week 1 | Repo setup, Docker Compose dev env, Prisma schema, database migrations, basic auth |
| **M1: Core Gateway** | Week 2 | Client CRUD API, API key auth, Docker provisioning (dockerode), routing proxy |
| **M2: Logging & Webhooks** | Week 3 | Webhook receiver, conversation logging, message storage and retrieval |
| **M3: Dashboard MVP** | Week 4-5 | Internal dashboard with client list, client detail, conversation viewer, provisioning UI |
| **M4: Skills & Polish** | Week 6 | Skill CRUD, skill-to-client assignment, monitoring, error handling, deployment docs |
| **M5: Pilot** | Week 7 | Deploy to production VPS, onboard 2-3 pilot clients, gather feedback |

---

## 9. Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Hermes Agent API changes break integration | Medium | High | Pin Hermes version per client; integration tests in CI |
| Docker resource exhaustion with many containers | Medium | High | Resource limits per container; monitoring alerts; horizontal scaling plan |
| WhatsApp Business API policy changes | Low | Medium | Hermes abstracts the messaging layer; monitor their changelog |
| Client data leakage between containers | Low | Critical | Isolated Docker networks per client; API key scoping; audit logging |
| Single VPS becomes bottleneck | Medium | Medium | Design for horizontal scaling from day 1 (container registry, DB on managed service) |
