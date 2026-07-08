-- =============================================================
-- Phase 11 — partial index for the webhook retry queue.
--
-- Created separately from `schema.prisma` because `prisma db push`
-- wraps every SQL statement in an implicit transaction. CREATE
-- INDEX CONCURRENTLY cannot run inside a transaction, so prisma
-- cannot create this index for us.
--
-- Apply AFTER `prisma db push` so the columns (`processed`,
-- `next_retry_at`) already exist:
--
--   npm run db:apply-retry-index
--
-- which runs:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -f prisma/sql/retry-queue-index.sql
--
-- Idempotent (IF NOT EXISTS). Drops any partially-built invalid
-- index left behind by a previous failed run.
--
-- The reprocessor's primary query is:
--   WHERE processed = false
--     AND attempts < MAX_WEBHOOK_ATTEMPTS
--     AND (next_retry_at IS NULL OR next_retry_at <= NOW())
-- The partial index covers only the unprocessed slice — exactly
-- what the poll reads — so the index is small and the scan is O(1)
-- on log size.
-- =============================================================

DROP INDEX IF EXISTS idx_webhooks_retry_queue_invalid;
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_webhooks_retry_queue
  ON webhook_events (next_retry_at)
  WHERE processed = false;

-- Cleanup helper: if a previous CONCURRENTLY build crashed, drop
-- the leftover INVALID index so the next CREATE can succeed.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    WHERE c.relname = 'idx_webhooks_retry_queue_invalid'
      AND NOT i.indisvalid
  ) THEN
    DROP INDEX idx_webhooks_retry_queue_invalid;
  END IF;
END
$$;
