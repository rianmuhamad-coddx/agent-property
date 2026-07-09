# Setup Guide: Redis & PostgreSQL for Agent Gateway

> **Audience:** Developers running the **Agent Gateway** locally (Next.js 16 + Prisma 7 + Docker).
> **Last updated:** 2026 — reflects current stable releases and recommended Docker tags.
> **Scope:** Two services only — **PostgreSQL** (authoritative data store) and **Redis** (rate limiter + cache).

---

## Table of Contents

1. [Why these two services?](#1-why-these-two-services)
2. [Versions covered (2026)](#2-versions-covered-2026)
3. [Prerequisites](#3-prerequisites)
4. [TL;DR — 90-second setup](#4-tldr--90-second-setup)
5. [PostgreSQL — Setup](#5-postgresql--setup)
   - 5.1 [Option A: Docker (recommended)](#51-option-a-docker-recommended)
   - 5.2 [Option B: Native install](#52-option-b-native-install)
   - 5.3 [Configuration tuning for a small SaaS](#53-configuration-tuning-for-a-small-saas)
   - 5.4 [Verification with `psql`](#54-verification-with-psql)
   - 5.5 [Backups & restores](#55-backups--restores)
6. [Redis — Setup](#6-redis--setup)
   - 6.1 [Option A: Docker (recommended)](#61-option-a-docker-recommended)
   - 6.2 [Option B: Native install](#62-option-b-native-install)
   - 6.3 [Configuration for rate-limiting + cache](#63-configuration-for-rate-limiting--cache)
   - 6.4 [Verification with `redis-cli`](#64-verification-with-redis-cli)
   - 6.5 [Hardening (auth + dangerous-command rename)](#65-hardening-auth--dangerous-command-rename)
7. [Wiring it into Agent Gateway](#7-wiring-it-into-agent-gateway)
   - 7.1 [Add Redis to `docker-compose.yml`](#71-add-redis-to-docker-composeyml)
   - 7.2 [Update `.env`](#72-update-env)
   - 7.3 [Apply the schema](#73-apply-the-schema)
   - 7.4 [Smoke test from the app](#74-smoke-test-from-the-app)
8. [Troubleshooting](#8-troubleshooting)
9. [Production notes (managed services)](#9-production-notes-managed-services)
10. [Further reading](#10-further-reading)

---

## 1. Why these two services?

| Service        | Role in Agent Gateway                                                                                                                                                                                                                                                          | Driven by                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **PostgreSQL** | Source of truth: clients, API keys, Hermes containers, conversations, messages, usage logs, webhook events, dashboard users.                                                                                                                                                   | `prisma/schema.prisma` (`datasource db { provider = "postgresql" }`), `npm run db:push`, `npm run db:seed`, `npm run rollup:usage-costs`. |
| **Redis**      | **Distributed rate limiter** for `/api/gateway/v1/chat/completions` (Replaces the in-memory limiter when more than one Node instance is running). Optional — if `REDIS_URL` is unset, the gateway falls back to the per-process `InMemoryRateLimiter` (`src/lib/rate-limit/`). | `ioredis` via `src/lib/rate-limit/redis.ts`. Health-probed with `PING` over a raw TCP `net.Socket` (`src/app/api/health/ready/route.ts`). |

Anything else (Docker, Next.js, NextAuth, webhook secrets) is configured at the **application** layer, not at the database layer — see [`README.md`](../README.md).

---

## 2. Versions covered (2026)

| Service        | Latest stable | Recommended Docker tag | Notes                                                                                                                                                |
| -------------- | ------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PostgreSQL** | 18.4          | `postgres:18-alpine`   | `-alpine` keeps the image lean. The project currently ships `postgres:16-alpine` in `docker-compose.yml` — both work; 18 is the recommended upgrade. |
| **Redis**      | 8.8           | `redis:8-alpine`       | Volatile-prefixed eviction policy (`volatile-lru`) is critical when Redis is shared between **cache** and **rate-limit** keys.                       |

> **Why `-alpine`?** Smaller image, faster pull, identical SQL/protocol surface. Verify your Prisma client + `node-postgres` driver supports the server version before pinning.

---

## 3. Prerequisites

| Tool                           | Min version | Install check                                                     |
| ------------------------------ | ----------- | ----------------------------------------------------------------- |
| **Docker Engine** + Compose v2 | 24.0+       | `docker --version && docker compose version`                      |
| **PostgreSQL client** (`psql`) | 16+         | `psql --version` (optional but recommended for verification)      |
| **Redis client** (`redis-cli`) | 7+          | `redis-cli --version` (optional but recommended for verification) |

If you'd rather skip the clients — Docker works fine for everything; both services expose a CLI inside their containers via `docker exec`.

---

## 4. TL;DR — 90-second setup

If you already have Docker and just want both services running locally:

```bash
# from the repo root
cd agent-gateway

# Add a `redis` service to docker-compose.yml (paste snippet in §7.1 first)
# then:
docker compose up -d

# verify
curl -sf http://localhost:5432 || true           # postgres announce; will be refused but proves the listener is up
docker exec agent-gateway-postgres pg_isready -U agent_gateway -d agent_gateway
docker exec agent-gateway-redis    redis-cli PING     # → PONG

# wire the app
echo 'REDIS_URL="redis://localhost:6379"' >> .env
npm run db:push
npm run dev
```

That's the whole loop. Everything below is the "if any of that broke, here's how" version.

---

## 5. PostgreSQL — Setup

### 5.1 Option A: Docker (recommended)

The project already ships a service definition at `agent-gateway/docker-compose.yml`:

```yaml
services:
  postgres:
    image: postgres:16-alpine # upgrade to postgres:18-alpine in 2026
    restart: unless-stopped
    container_name: agent-gateway-postgres
    environment:
      POSTGRES_USER: agent_gateway
      POSTGRES_PASSWORD: agent_gateway
      POSTGRES_DB: agent_gateway
    ports:
      - "5432:5432"
    volumes:
      - agent-gateway-pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U agent_gateway -d agent_gateway"]
      interval: 5s
      timeout: 5s
      retries: 10

volumes:
  agent-gateway-pgdata:
```

To upgrade to the recommended 2026 tag, change line 2 to:

```yaml
image: postgres:18-alpine
```

Commands:

```bash
# Start (postgres only — Hermes is excluded by default profile)
npm run docker:up
# or equivalently:
docker compose up -d postgres

# Tail logs
docker logs -f agent-gateway-postgres

# Stop + remove container (keeps volume)
npm run docker:down
# or:
docker compose down

# Wipe data + restart fresh
docker compose down -v && docker compose up -d postgres
```

The `agent-gateway-pgdata` **named volume** survives container removal — your data is safe across rebuilds. Use `docker volume rm agent-gateway_agent-gateway-pgdata` only when you want a clean slate.

### 5.2 Option B: Native install

Skip Docker if you have an existing PostgreSQL installation or your team standardizes on native installs.

**macOS (Homebrew — Apple silicon & Intel):**

```bash
brew install postgresql@18
brew services start postgresql@18
# create the role + DB the app expects
createuser -s agent_gateway || true
psql -d postgres -c "ALTER USER agent_gateway WITH PASSWORD 'agent_gateway';"
createdb -O agent_gateway agent_gateway
```

**Debian / Ubuntu (24.04+, using PGDG apt repo):**

```bash
# add the official PostgreSQL repo for v18
sudo install -d /usr/share/postgresql-common/pgdg
sudo curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] \
  https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" \
  | sudo tee /etc/apt/sources.list.d/pgdg.list
sudo apt update
sudo apt install -y postgresql-18

# create role + DB
sudo -u postgres createuser -s agent_gateway
sudo -u postgres psql -c "ALTER USER agent_gateway WITH PASSWORD 'agent_gateway';"
sudo -u postgres createdb -O agent_gateway agent_gateway
```

**Windows (use the official installer):**

Download the **PostgreSQL 18.x** installer from <https://www.postgresql.org/download/windows/>. During install:

- Set the listen port to `5432` (default — matches the project).
- Pick a password for the `postgres` superuser (you'll use it once, then create the `agent_gateway` role).
- Keep the default `C:\Program Files\PostgreSQL\18\data` data directory, **OR** put it under WSL2 `/var/lib/postgresql/18/main` for better Docker interop.

Then in `psql` (start menu → "SQL Shell"):

```sql
CREATE USER agent_gateway WITH SUPERUSER PASSWORD 'agent_gateway';
CREATE DATABASE agent_gateway OWNER agent_gateway;
```

> ⚠️ The values above are the **dev defaults** baked into the project's `docker-compose.yml` and `prisma/.env.example`. Change them in **all three places** (compose, `.env`, role creation) if you use different secrets.

### 5.3 Configuration tuning for a small SaaS

Starting points for a single-host instance with ~4 GB RAM and a low-concurrency Node.js front end. **Tune, don't copy:**

| `postgresql.conf` parameter | Dev default | Small-SaaS starting value                                                                                            | Why                                                                              |
| --------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `shared_buffers`            | 128 MB      | **1 GB** (25% of 4 GB RAM)                                                                                           | Caches hot pages; biggest single perf win.                                       |
| `work_mem`                  | 4 MB        | **8 MB**                                                                                                             | Per-operation sort/hash memory. Increase per-session for heavy reports.          |
| `max_connections`           | 100         | **100**                                                                                                              | Don't raise this — use **PgBouncer** instead if you have a high-concurrency app. |
| `effective_cache_size`      | varies      | **3 GB** (75% of 4 GB RAM)                                                                                           | Hint to the planner; doesn't allocate memory.                                    |
| `maintenance_work_mem`      | 64 MB       | **256 MB**                                                                                                           | Speeds up `VACUUM`, `CREATE INDEX`, autovacuum.                                  |
| `random_page_cost`          | 4.0         | **1.1**                                                                                                              | SSD storage — flat cost makes the planner prefer index scans.                    |
| `wal_compression`           | off         | **on** (zstd)                                                                                                        | Cheaper WAL writes on SSDs.                                                      |
| `autovacuum`                | on          | **on** + lowered `autovacuum_vacuum_scale_factor = 0.05` for hot tables (`usage_logs`, `webhook_events`, `messages`) | Prevents table bloat on append-heavy tables.                                     |

**Apply via Docker (one-shot):**

```bash
docker exec -u postgres agent-gateway-postgres \
  sh -c 'cat >> /var/lib/postgresql/data/postgresql.conf <<EOF
shared_buffers = 1GB
work_mem = 8MB
effective_cache_size = 3GB
maintenance_work_mem = 256MB
random_page_cost = 1.1
wal_compression = on
EOF'
docker restart agent-gateway-postgres
```

**For production:** tune based on `pg_stat_statements` output and `EXPLAIN ANALYZE` of your slowest queries. Don't trust copy-paste values.

### 5.4 Verification with `psql`

From the host (native install):

```bash
PGPASSWORD=agent_gateway psql -h localhost -p 5432 -U agent_gateway -d agent_gateway -c '\conninfo'
```

From inside the Docker container:

```bash
docker exec -u agent_gateway agent-gateway-postgres \
  psql -d agent_gateway -c 'SELECT version();'
```

Expected output (truncated):

```
                                                 version
---------------------------------------------------------------------------------------------------------
 PostgreSQL 18.4 on x86_64-pc-linux-musl, compiled by gcc ... (Alpine ...)
(1 row)
```

Create a test table to confirm write access:

```sql
CREATE TABLE _setup_check (id serial PRIMARY KEY, note text);
INSERT INTO _setup_check (note) VALUES ('agent-gateway up');
SELECT * FROM _setup_check;
DROP TABLE _setup_check;
```

### 5.5 Backups & restores

**Logical backup (recommended for dev + small prod):**

```bash
# dump
docker exec -u postgres agent-gateway-postgres \
  pg_dump -U agent_gateway -d agent_gateway --no-owner --format=custom \
  -f /tmp/agent-gateway.dump
docker cp agent-gateway-postgres:/tmp/agent-gateway.dump ./agent-gateway.dump

# restore (into a fresh DB)
createdb -O agent_gateway agent_gateway_restore
pg_restore -d agent_gateway_restore --no-owner --jobs=4 ./agent-gateway.dump
```

**Production:** schedule `pg_dump` to S3 (or use WAL-G + continuous archiving to S3). Use `pg_basebackup` for full images, then `pgbackrest` or `barman` if you need PITR.

---

## 6. Redis — Setup

### 6.1 Option A: Docker (recommended)

The project **does not** ship a Redis service today — you'll add it (see [§7.1](#71-add-redis-to-docker-composeyml)). Once added:

```bash
docker compose up -d redis
docker logs -f agent-gateway-redis
docker exec agent-gateway-redis redis-cli PING       # → PONG
```

### 6.2 Option B: Native install

**macOS (Homebrew):**

```bash
brew install redis
brew services start redis
# or run in foreground:  redis-server /opt/homebrew/etc/redis.conf
```

**Debian / Ubuntu:**

```bash
curl -fsSL https://packages.redis.io/gpg | sudo gpg --dearmor -o /usr/share/keyrings/redis-archive-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/redis-archive-keyring.gpg] https://packages.redis.io/deb $(lsb_release -cs) main" \
  | sudo tee /etc/apt/sources.list.d/redis.list
sudo apt update
sudo apt install -y redis
sudo systemctl enable --now redis-server
```

**Windows:**

Use **Memurai** (<https://www.memurai.com/>) — a Windows port of Redis 8 — or run Redis inside WSL2 (`sudo apt install redis` above).

### 6.3 Configuration for rate-limiting + cache

When Redis is shared between **rate-limit keys** (TTL-bound, lose-OK) and **cache entries** (potentially durable), the eviction policy matters.

**Recommended `redis.conf` for an Agent Gateway Redis instance:**

```conf
# --- Networking ---
bind 127.0.0.1 -::1                          # or 0.0.0.0 if behind a private bridge
protected-mode yes
port 6379
tcp-keepalive 60
timeout 0

# --- Memory ---
maxmemory 768mb                              # ~75% of container memory limit
maxmemory-policy volatile-lru                # KEEP rate-limit keys; evict cache first

# --- Persistence (rate-limiter rebuilds on restart, so this is safe) ---
appendonly yes
appendfsync everysec                         # lose <1s of writes on crash
appendfilename "appendonly.aof"

# RDB snapshot (secondary safety net + faster restarts)
save 900 1                                   # snapshot at least 1 key change in 15 min
save 300 10                                  # 10 keys in 5 min
save 60 10000                                # 10k keys in 1 min

# --- Slow log ---
slowlog-log-slower-than 10000
slowlog-max-len 128
```

**Why `volatile-lru` and not `allkeys-lru`?**
Rate-limit keys have a TTL (`PEXPIRE` ~60s). Cache keys (if you add any later) can also be TTL-bound. **Both** get eviction candidates under memory pressure, but `volatile-lru` is safer than `allkeys-lru` if you ever switch to a non-TTL-bound key (e.g. an unbounded session token) — it will not be silently evicted.

> 📌 The project's in-process `InMemoryRateLimiter` is what runs when `REDIS_URL` is unset. With Redis configured, the **distributed** `RedisRateLimiter` (`src/lib/rate-limit/redis.ts`) takes over and is what you want behind a load balancer.

### 6.4 Verification with `redis-cli`

```bash
# from host
redis-cli -h localhost -p 6379 PING                  # → PONG
redis-cli -h localhost -p 6379 INFO server | grep redis_version

# from Docker
docker exec agent-gateway-redis redis-cli PING      # → PONG
docker exec agent-gateway-redis redis-cli SET hello world EX 30
docker exec agent-gateway-redis redis-cli GET hello
docker exec agent-gateway-redis redis-cli DEL hello
```

A write/read/delete round-trip with a 30-second TTL confirms both connectivity and the eviction policy.

### 6.5 Hardening (auth + dangerous-command rename)

For anything beyond a local laptop:

```bash
# 1. set a password programmatically (in redis.conf or via CLI)
docker exec -it agent-gateway-redis redis-cli CONFIG SET requirepass 'STRONG_RANDOM_PASSWORD'
# now prefix every command:  redis-cli -a 'STRONG_RANDOM_PASSWORD' PING
# for the app:  REDIS_URL="redis://:STRONG_RANDOM_PASSWORD@localhost:6379"

# 2. rename dangerous commands (KEYS, FLUSHDB, FLUSHALL) — they break interactive clients but block automated attackers
docker exec -it agent-gateway-redis redis-cli \
  CONFIG SET rename-command KEYS ""
docker exec -it agent-gateway-redis redis-cli \
  CONFIG SET rename-command FLUSHDB ""
docker exec -it agent-gateway-redis redis-cli \
  CONFIG SET rename-command FLUSHALL ""
```

> 🔒 **TLS** — for managed Redis or anywhere Redis is exposed across an untrusted network, prefer `rediss://` (TLS) URLs and a self-signed CA: `rediss://:password@host:6380`.

---

## 7. Wiring it into Agent Gateway

### 7.1 Add Redis to `docker-compose.yml`

Open `agent-gateway/docker-compose.yml` and append a `redis:` service + named volume:

```yaml
services:
  postgres:
    # ... existing service definition ...

  redis:
    image: redis:8-alpine
    restart: unless-stopped
    container_name: agent-gateway-redis
    command:
      [
        "redis-server",
        "--appendonly",
        "yes",
        "--maxmemory",
        "768mb",
        "--maxmemory-policy",
        "volatile-lru",
      ]
    ports:
      - "6379:6379"
    volumes:
      - agent-gateway-redis:/data
    healthcheck:
      test: ["CMD", "redis-cli", "PING"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  agent-gateway-pgdata:
  agent-gateway-redis:
```

Then start both:

```bash
docker compose up -d
docker compose ps    # both should report "healthy" within ~15s
```

### 7.2 Update `.env`

Edit `agent-gateway/.env` (copy from `.env.example` if you haven't already):

```bash
# PostgreSQL — match whatever you used above
DATABASE_URL="postgresql://agent_gateway:agent_gateway@localhost:5432/agent_gateway?schema=public"

# Redis — REQUIRED for distributed rate-limiting, OPTIONAL otherwise
REDIS_URL="redis://localhost:6379"
# with auth:        REDIS_URL="redis://:password@localhost:6379"
# with TLS:         REDIS_URL="rediss://:password@localhost:6380"
```

If you leave `REDIS_URL` blank, the app silently uses the in-memory limiter (`src/lib/rate-limit/memory.ts`). The app does **not** crash — but you lose multi-instance accuracy.

### 7.3 Apply the schema

```bash
cd agent-gateway
npm run db:push                          # create all tables from prisma/schema.prisma
npm run db:apply-search-index            # partial GIN index on conversation metadata
npm run db:apply-retry-index             # partial index on webhook retry queue
npm run db:seed                          # 1 admin user + 2 demo clients + 2 API keys + 3 skills
```

If `db:push` errors with `P1001 Can't reach database server`, your PostgreSQL connection string or container is wrong — see [Troubleshooting §8](#8-troubleshooting).

### 7.4 Smoke test from the app

After `npm run dev`:

```bash
# 1. health probe — both services must be "ok" or "skipped"
curl -sf http://localhost:3000/api/health/ready | jq '.checks | {postgres: .postgres.status, redis: .redis.status, docker: .docker.status}'
# expected:
#   { "postgres": "ok", "redis": "ok", "docker": "skipped" }   ← on a host without docker.sock
#   { "postgres": "ok", "redis": "ok", "docker": "ok" }        ← on a docker-enabled host

# 2. hit the gateway — Redis-backed limiter enforces per-API-key RPM
curl -X POST http://localhost:3000/api/gateway/v1/chat/completions \
  -H "Authorization: Bearer $DEMO_API_KEY_FROM_SEED" \
  -H "Content-Type: application/json" \
  -d '{"model":"deepseek-chat","messages":[{"role":"user","content":"hello"}]}'

# 3. confirm rate-limit keys landed in Redis
docker exec agent-gateway-redis redis-cli KEYS 'ratelimit:*' | head
```

---

## 8. Troubleshooting

### PostgreSQL

| Symptom                                                   | Likely cause                                             | Fix                                                                                                               |
| --------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `connect ECONNREFUSED 127.0.0.1:5432`                     | Container not running or wrong port                      | `docker compose ps`, `docker logs agent-gateway-postgres`                                                         |
| `password authentication failed for user "agent_gateway"` | Password mismatch between `compose` and `.env`           | Reset: `ALTER USER agent_gateway WITH PASSWORD 'agent_gateway';` or pick a new password and update **both** files |
| `FATAL: database "agent_gateway" does not exist`          | DB not created                                           | `createdb -O agent_gateway agent_gateway` (native) or restart compose (it auto-creates from `POSTGRES_DB`)        |
| `pg_isready` reports unhealthy                            | Slow first-boot on older machines                        | Wait 30s, then re-run. Inspect logs: `docker logs agent-gateway-postgres`                                         |
| Disk filling up                                           | WAL + autovacuum not running                             | `docker exec -u postgres agent-gateway-postgres vacuumdb -U agent_gateway -a -z`                                  |
| `FATAL: could not open relation mapping file`             | Another Postgres container is using the same volume name | `docker volume ls`; remove the stale one: `docker volume rm agent-gateway_agent-gateway-pgdata`                   |

### Redis

| Symptom                                                | Likely cause                              | Fix                                                                                                                         |
| ------------------------------------------------------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `Error: connect ECONNREFUSED 127.0.0.1:6379`           | Redis not started                         | `docker compose up -d redis` or `brew services start redis`                                                                 |
| `NOAUTH Authentication required`                       | `requirepass` set but no password in URL  | Update `REDIS_URL="redis://:password@localhost:6379"`                                                                       |
| `READONLY You can't write against a read only replica` | Hit a `SLAVE`/`REPLICA` by accident       | Connect to the primary. In `docker-compose.yml` make sure you're pointing at `localhost:6379`, not a sidecar                |
| Memory full, evictions spiking                         | `maxmemory` too low or keys unbounded     | Inspect: `redis-cli INFO memory`. Raise `maxmemory`, lower TTLs, or switch to `volatile-lru`                                |
| `ERR unknown command 'CONFIG'`                         | You renamed `CONFIG`                      | That's the point of hardening — use the app's CLI config or restart with `redis-server --rename-command CONFIG ""` reverted |
| App silently uses in-memory limiter                    | `REDIS_URL` is empty/unset or unreachable | Set `REDIS_URL`. Confirm: `curl /api/health/ready` returns `redis.status === "ok"`                                          |

### General app-side

| Symptom                                                                  | Likely cause                                          | Fix                                                                                  |
| ------------------------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `npm run dev` throws `PrismaClientInitializationError`                   | Postgres reachable, schema not pushed                 | `npm run db:push`                                                                    |
| `npm run db:seed` hits `Unique constraint failed on field: slug`         | DB already seeded                                     | `npm run db:reset` (custom in package.json) or wipe volume: `docker compose down -v` |
| `redis-cli` works but the app says `redis: error` in `/api/health/ready` | `REDIS_URL` uses `redis://` over TLS-required network | Switch to `rediss://`, or fix the URL scheme                                         |

---

## 9. Production notes (managed services)

For production, **strongly consider** managed services:

| Service        | Managed providers (2026)                                                             | Free tier?                | When to pick                                              |
| -------------- | ------------------------------------------------------------------------------------ | ------------------------- | --------------------------------------------------------- |
| **PostgreSQL** | Neon, Supabase, Render Postgres, AWS RDS, Crunchy Bridge, Aiven                      | Most offer $0–5 tiers     | Want zero-downtime migrations + auto-scaling storage      |
| **Redis**      | Upstash (HTTP-friendly), Redis Cloud, Aiven Redis, Render Key Value, AWS ElastiCache | Upstash: 10k cmd/day free | Want TLS + global replication without running a container |

**Common gotcha:** managed services usually require **TLS** (`rediss://` + CA bundle) and a **connection pooler** (PgBouncer-compatible) for high-concurrency Prisma. Prisma's schema accepts `?sslmode=require&pgbouncer=true` in the URL.

If you self-host in prod:

- Put Postgres + Redis on a **private VLAN** with security groups opening only the app server.
- Enable **automated logical backups** (pg_dump nightly) **and** WAL archiving (PITR).
- Run `redis-cli INFO replication` periodically to ensure you're not accidentally on a stale replica.
- Monitor: **pganalyze**, **pgwatch**, or `pg_stat_statements` for Postgres; **Redis Enterprise metrics** or `redis-cli INFO all` scraped by Prometheus for Redis.

---

## 10. Further reading

- PostgreSQL docs: <https://www.postgresql.org/docs/18/>
- PostgreSQL tuning: <https://www.postgresql.org/docs/18/runtime-config-resource.html>
- Redis docs: <https://redis.io/docs/latest/>
- Redis persistence: <https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/>
- Redis eviction policies: <https://redis.io/docs/latest/develop/reference/eviction/>
- Prisma connection URL reference: <https://www.prisma.io/docs/orm/overview/databases/postgresql#connection-url>
- `ioredis` connection options: <https://github.com/redis/ioredis#quick-start>
- Project-internal: see [`README.md`](../README.md) for env vars + scripts, [`AGENTS.md`](../AGENTS.md) for the **81 numbered rules** that govern how these services are used (rules #15 idempotency, #21 webhook secret fail-closed, #77 unknown-model zero-cost, etc.).
