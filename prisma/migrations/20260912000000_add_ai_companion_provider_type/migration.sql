-- Adds the AI companion provider type.
--
-- Alone in its own migration deliberately. Postgres allows ALTER TYPE ... ADD
-- VALUE inside a transaction, but forbids *using* the new value in that same
-- transaction. The check constraint and partial index that reference
-- 'AI_COMPANION' therefore live in the next migration.
ALTER TYPE "ProviderType" ADD VALUE 'AI_COMPANION';
