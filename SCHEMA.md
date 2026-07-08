# SCHEMA.md: Agent Gateway Database Schema

> **Database:** PostgreSQL 16  
> **ORM:** Prisma  
> **Last Updated:** 2026-07-08

---

## Entity Relationship Diagram

```
┌──────────────┐       ┌──────────────────┐       ┌──────────────┐
│   clients    │──────▶│ hermes_instances  │       │    skills    │
│              │       │                  │       │              │
│ id (PK)      │       │ id (PK)          │       │ id (PK)      │
│ name         │       │ client_id (FK)   │       │ name         │
│ industry     │       │ container_id     │       │ version      │
│ tier         │       │ port             │       │ description  │
│ ...          │       │ status           │       │ skill_md     │
└──────┬───────┘       │ ...              │       │ ...          │
       │               └──────────────────┘       └──────┬───────┘
       │                                                 │
       │               ┌──────────────────┐              │
       ├──────────────▶│    api_keys      │              │
       │               │                  │              │
       │               │ id (PK)          │              │
       │               │ client_id (FK)   │              │
       │               │ key_hash         │              │
       │               │ ...              │              │
       │               └──────────────────┘              │
       │                                                 │
       │               ┌──────────────────┐              │
       ├──────────────▶│  conversations   │              │
       │               │                  │              │
       │               │ id (PK)          │              │
       │               │ client_id (FK)   │              │
       │               │ external_id      │              │
       │               │ channel          │              │
       │               │ ...              │              │
       │               └────────┬─────────┘              │
       │                        │                        │
       │               ┌────────▼─────────┐              │
       │               │    messages      │              │
       │               │                  │              │
       │               │ id (PK)          │              │
       │               │ conversation(FK) │              │
       │               │ role             │              │
       │               │ content          │              │
       │               │ ...              │              │
       │               └──────────────────┘              │
       │                                                 │
       │               ┌──────────────────┐              │
       ├──────────────▶│   usage_logs     │              │
       │               │                  │              │
       │               │ id (PK)          │              │
       │               │ client_id (FK)   │              │
       │               │ tokens_in        │              │
       │               │ tokens_out       │              │
       │               │ model            │              │
       │               │ ...              │              │
       │               └──────────────────┘              │
       │                                                 │
       │               ┌──────────────────┐              │
       └──────────────▶│  client_skills   │◀─────────────┘
                       │                  │
                       │ id (PK)          │
                       │ client_id (FK)   │
                       │ skill_id (FK)    │
                       │ assigned_at      │
                       └──────────────────┘
```

---

## Table Definitions

### 1. `clients`

Core table representing each client business.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique client identifier |
| `name` | `VARCHAR(255)` | NOT NULL | Business/company name |
| `slug` | `VARCHAR(100)` | NOT NULL, UNIQUE | URL-safe identifier for routing |
| `industry` | `VARCHAR(100)` | NOT NULL | Primary industry (real_estate, healthcare, legal, etc.) |
| `tier` | `ENUM('basic','pro','enterprise')` | NOT NULL, default `'basic'` | Service tier |
| `status` | `ENUM('active','inactive','suspended','archived')` | NOT NULL, default `'active'` | Account status |
| `contact_name` | `VARCHAR(255)` | | Primary contact person |
| `contact_email` | `VARCHAR(255)` | | Contact email |
| `contact_phone` | `VARCHAR(50)` | | Contact phone number |
| `timezone` | `VARCHAR(50)` | default `'UTC'` | Client timezone |
| `metadata` | `JSONB` | default `'{}'` | Flexible key-value data (custom fields) |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Record creation time |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Last update time |

**Indexes:**
- `idx_clients_slug` on `slug` (unique lookup for routing)
- `idx_clients_status` on `status` (filter active clients)
- `idx_clients_industry` on `industry` (industry grouping)

---

### 2. `hermes_instances`

Tracks the Docker container running Hermes Agent for each client.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique instance identifier |
| `client_id` | `UUID` | FK → `clients.id`, NOT NULL, UNIQUE | Associated client (one-to-one) |
| `container_id` | `VARCHAR(64)` | | Docker container ID |
| `container_name` | `VARCHAR(255)` | NOT NULL, UNIQUE | Docker container name (`hermes-{slug}`) |
| `port` | `INTEGER` | NOT NULL, UNIQUE | Host port mapped to container |
| `internal_ip` | `INET` | | Container IP on Docker bridge network |
| `image_tag` | `VARCHAR(100)` | NOT NULL, default `'latest'` | Hermes Agent Docker image version |
| `status` | `ENUM('provisioning','running','stopped','error','destroyed')` | NOT NULL, default `'provisioning'` | Container lifecycle status |
| `model_provider` | `VARCHAR(50)` | NOT NULL | Provider: openrouter, nous_portal, custom |
| `model_name` | `VARCHAR(100)` | NOT NULL | Model identifier (e.g., `meta-llama/llama-3.1-70b-instruct`) |
| `config_yaml` | `TEXT` | | Hermes config.yaml content (template with variables) |
| `last_health_check` | `TIMESTAMPTZ` | | Last successful health check |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Provisioning time |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Last update time |

**Indexes:**
- `idx_instances_client` on `client_id`
- `idx_instances_status` on `status`
- `idx_instances_port` on `port` (unique)

---

### 3. `api_keys`

API keys for authenticating requests to the Agent Gateway.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique key identifier |
| `client_id` | `UUID` | FK → `clients.id`, NOT NULL | Associated client |
| `name` | `VARCHAR(255)` | NOT NULL | Human-readable label (e.g., "Production Web Chat") |
| `key_prefix` | `VARCHAR(12)` | NOT NULL | First 8 chars of API key for display (`agw_xxxx...`) |
| `key_hash` | `VARCHAR(64)` | NOT NULL, UNIQUE | SHA-256 hash of the full API key |
| `scopes` | `JSONB` | default `'["chat"]'` | Allowed scopes: chat, admin, read_only |
| `rate_limit_rpm` | `INTEGER` | default `60` | Max requests per minute |
| `is_active` | `BOOLEAN` | NOT NULL, default `true` | Whether key is active |
| `last_used_at` | `TIMESTAMPTZ` | | Last time key was used |
| `expires_at` | `TIMESTAMPTZ` | | Key expiration (null = never) |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Creation time |

**Indexes:**
- `idx_api_keys_client` on `client_id`
- `idx_api_keys_hash` on `key_hash` (lookup during auth)

---

### 4. `skills`

Reusable skill templates following agentskills.io format.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique skill identifier |
| `name` | `VARCHAR(100)` | NOT NULL | Skill name (lowercase, hyphens, matches directory) |
| `display_name` | `VARCHAR(255)` | NOT NULL | Human-readable skill name |
| `version` | `VARCHAR(20)` | NOT NULL | Semantic version (e.g., `1.0.0`) |
| `description` | `TEXT` | NOT NULL | What the skill does and when to use it (max 1024 chars) |
| `industry` | `VARCHAR(100)` | | Industry this skill targets (null = generic/cross-industry) |
| `category` | `VARCHAR(100)` | NOT NULL | Category: faq, scheduling, qualification, follow_up, custom |
| `skill_md` | `TEXT` | NOT NULL | Full SKILL.md content (YAML frontmatter + markdown body) |
| `reference_files` | `JSONB` | default `'[]'` | Array of reference file paths and content summaries |
| `script_files` | `JSONB` | default `'[]'` | Array of script file paths and content summaries |
| `license` | `VARCHAR(100)` | | License name |
| `compatibility` | `VARCHAR(500)` | | Runtime requirements |
| `is_published` | `BOOLEAN` | NOT NULL, default `false` | Ready for client assignment |
| `changelog` | `TEXT` | | Version changelog |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Creation time |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Last update time |

**Indexes:**
- `idx_skills_name_version` on `(name, version)` UNIQUE
- `idx_skills_category` on `category`
- `idx_skills_industry` on `industry`

---

### 5. `client_skills`

Junction table: which skills are assigned to which clients.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique assignment identifier |
| `client_id` | `UUID` | FK → `clients.id`, NOT NULL | Client receiving the skill |
| `skill_id` | `UUID` | FK → `skills.id`, NOT NULL | Skill being assigned |
| `config` | `JSONB` | default `'{}'` | Per-client skill configuration overrides |
| `is_active` | `BOOLEAN` | NOT NULL, default `true` | Whether skill is currently active for this client |
| `assigned_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Assignment time |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Last update time |

**Constraints:**
- UNIQUE on `(client_id, skill_id)` — cannot assign same skill twice

**Indexes:**
- `idx_client_skills_client` on `client_id`
- `idx_client_skills_skill` on `skill_id`

---

### 6. `conversations`

Top-level conversation records.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique conversation identifier |
| `client_id` | `UUID` | FK → `clients.id`, NOT NULL | Client this conversation belongs to |
| `external_id` | `VARCHAR(255)` | | Conversation ID from Hermes (for deduplication) |
| `channel` | `VARCHAR(50)` | NOT NULL | Channel: whatsapp, web_chat, api, telegram |
| `end_user_id` | `VARCHAR(255)` | | Identifier for the end-user (phone number, session ID) |
| `end_user_name` | `VARCHAR(255)` | | Display name of the end-user |
| `status` | `ENUM('active','waiting','closed')` | NOT NULL, default `'active'` | Conversation status |
| `metadata` | `JSONB` | default `'{}'` | Extra data (source, campaign, etc.) |
| `message_count` | `INTEGER` | NOT NULL, default `0` | Cached count of messages (denormalized) |
| `first_message_at` | `TIMESTAMPTZ` | | Timestamp of first message |
| `last_message_at` | `TIMESTAMPTZ` | | Timestamp of most recent message |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Record creation time |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Last update time |

**Indexes:**
- `idx_conversations_client` on `client_id`
- `idx_conversations_external` on `(client_id, external_id)` UNIQUE (deduplication)
- `idx_conversations_status` on `status`
- `idx_conversations_last_msg` on `last_message_at DESC` (recent conversations)
- `idx_conversations_channel` on `channel`

---

### 7. `messages`

Individual messages within a conversation.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique message identifier |
| `conversation_id` | `UUID` | FK → `conversations.id`, NOT NULL | Parent conversation |
| `external_id` | `VARCHAR(255)` | | Message ID from Hermes (for deduplication) |
| `role` | `ENUM('user','assistant','system','tool')` | NOT NULL | Message role |
| `content` | `TEXT` | NOT NULL | Message text content |
| `content_type` | `VARCHAR(50)` | default `'text'` | Content type: text, image, audio, document |
| `tool_calls` | `JSONB` | | Tool calls made by the assistant (OpenAI format) |
| `tool_results` | `JSONB` | | Results from tool executions |
| `tokens_in` | `INTEGER` | | Input tokens for this message |
| `tokens_out` | `INTEGER` | | Output tokens for this message |
| `model` | `VARCHAR(100)` | | Model used to generate this message |
| `latency_ms` | `INTEGER` | | Response latency in milliseconds |
| `error` | `TEXT` | | Error message if message generation failed |
| `metadata` | `JSONB` | default `'{}'` | Extra data |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Message timestamp |

**Indexes:**
- `idx_messages_conversation` on `conversation_id`
- `idx_messages_external` on `(conversation_id, external_id)` UNIQUE
- `idx_messages_created` on `created_at`
- `idx_messages_role` on `role`

---

### 8. `usage_logs`

Aggregated usage records for billing and analytics.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique log entry |
| `client_id` | `UUID` | FK → `clients.id`, NOT NULL | Client this usage belongs to |
| `date` | `DATE` | NOT NULL | Date of usage |
| `period` | `ENUM('hourly','daily','monthly')` | NOT NULL, default `'daily'` | Aggregation period |
| `request_count` | `INTEGER` | NOT NULL, default `0` | Total API requests |
| `tokens_in` | `BIGINT` | NOT NULL, default `0` | Total input tokens |
| `tokens_out` | `BIGINT` | NOT NULL, default `0` | Total output tokens |
| `total_tokens` | `BIGINT` | NOT NULL, default `0` | tokens_in + tokens_out |
| `estimated_cost_cents` | `INTEGER` | NOT NULL, default `0` | Estimated cost in cents (USD) |
| `model_breakdown` | `JSONB` | default `'{}'` | Token usage per model: `{"model_name": {"in": N, "out": M}}` |
| `conversations_total` | `INTEGER` | NOT NULL, default `0` | Total conversations in period |
| `errors_total` | `INTEGER` | NOT NULL, default `0` | Total errors in period |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Record creation time |

**Constraints:**
- UNIQUE on `(client_id, date, period)` — one record per client per period

**Indexes:**
- `idx_usage_logs_client` on `client_id`
- `idx_usage_logs_date` on `date`
- `idx_usage_logs_period` on `period`

---

### 9. `webhook_events`

Raw webhook payloads from Hermes instances.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique event identifier |
| `client_id` | `UUID` | FK → `clients.id`, NOT NULL | Client the webhook is from |
| `instance_id` | `UUID` | FK → `hermes_instances.id` | Hermes instance that sent the webhook |
| `event_type` | `VARCHAR(100)` | NOT NULL | Event type: message.sent, message.received, tool.called, error |
| `payload` | `JSONB` | NOT NULL | Full webhook payload |
| `signature_valid` | `BOOLEAN` | | Whether HMAC signature was valid |
| `processed` | `BOOLEAN` | NOT NULL, default `false` | Whether event has been processed into conversations/messages |
| `received_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | When webhook was received |

**Indexes:**
- `idx_webhooks_client` on `client_id`
- `idx_webhooks_event_type` on `event_type`
- `idx_webhooks_processed` on `processed` (find unprocessed events)
- `idx_webhooks_received` on `received_at DESC`

---

### 10. `users`

Agency staff users for internal dashboard access.

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | `UUID` | PK, default `gen_random_uuid()` | Unique user identifier |
| `email` | `VARCHAR(255)` | NOT NULL, UNIQUE | Staff email (login) |
| `name` | `VARCHAR(255)` | NOT NULL | Display name |
| `password_hash` | `VARCHAR(255)` | NOT NULL | Hashed password (bcrypt) |
| `role` | `ENUM('admin','developer','support')` | NOT NULL, default `'support'` | Staff role |
| `is_active` | `BOOLEAN` | NOT NULL, default `true` | Whether account is active |
| `last_login_at` | `TIMESTAMPTZ` | | Last login timestamp |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Account creation time |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | Last update time |

**Indexes:**
- `idx_users_email` on `email` (unique)

---

## Prisma Schema Notes

The Prisma schema should use:
- `uuid` as the default ID type for all tables
- `@map` and `@@map` for snake_case column and table names (PostgreSQL convention)
- `@updatedAt` for automatic `updated_at` timestamps
- Enums defined as Prisma enums
- Relations must be defined bidirectionally where needed

Example snippet:
```prisma
model Client {
  id        String   @id @default(uuid()) @db.Uuid
  name      String   @db.VarChar(255)
  slug      String   @unique @db.VarChar(100)
  industry  String   @db.VarChar(100)
  tier      Tier     @default(basic)
  status    ClientStatus @default(active)

  instances     HermesInstance[]
  apiKeys       ApiKey[]
  conversations Conversation[]
  usageLogs     UsageLog[]
  clientSkills  ClientSkill[]
  webhookEvents WebhookEvent[]

  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz()
  updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz()

  @@map("clients")
}
```

---

## Migration Strategy

1. Use Prisma Migrate (`prisma migrate dev`) for development
2. Production: `prisma migrate deploy` in CI/CD pipeline
3. Never edit migration files manually
4. All schema changes must be backward-compatible (additive only) during MVP
5. Seed file (`prisma/seed.ts`) for development data: sample clients, test API keys, default skills
