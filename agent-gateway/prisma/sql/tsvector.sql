-- =============================================================
-- Phase 11 — Postgres tsvector column + GIN index for messages.content
--
-- Replaces the inline `to_tsvector('english', m.content)` evaluated
-- per-query in:
--   - src/app/api/conversations/search/route.ts
--   - src/lib/dashboard-queries.ts → searchConversations()
--
-- A GENERATED ALWAYS AS … STORED column is back-filled automatically on
-- ALTER TABLE; Postgres keeps it in sync on every INSERT/UPDATE without
-- any application-side trigger. GIN index makes the @@ plainto_tsquery
-- lookup O(log n) instead of doing a sequential scan + per-row tsvector
-- evaluation.
--
-- Idempotent: every statement uses IF NOT EXISTS so re-running is safe.
-- CREATE INDEX CONCURRENTLY cannot run inside an explicit transaction
-- block, so this file is NOT wrapped in BEGIN/COMMIT — psql's
-- --single-transaction flag must NOT be passed when applying.
--
-- Apply with:
--   npm run db:apply-search-index
-- which runs:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/tsvector.sql
--
-- Prisma is unaware of `content_tsv` (it's not declared in schema.prisma);
-- DAL code touches it via $queryRaw only. AGENTS.md rule #52 documents
-- this asymmetry.
-- =============================================================

-- 1. tsvector column on messages.content. STORED so the GIN index can
--    be built on the materialized form.
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS content_tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('english', content)) STORED;

-- 2. GIN index on the new column. CONCURRENTLY so the writes against
--    `messages` are not blocked during the (potentially long) build.
--    If a concurrent build fails, Postgres leaves an INVALID index
--    behind — drop it manually before re-running this script.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_messages_content_tsv
  ON messages USING GIN (content_tsv);
