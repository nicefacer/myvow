-- The crisis lock closes the conversation, and only a passkey reopens it.
-- Distinct from SUSPENDED_BY_USER so the two are tellable apart in the audit:
-- one is a person choosing to hide their screen, the other is the system
-- deciding they should not keep typing.
--
-- Alone in its own migration: Postgres forbids using a new enum value in the
-- transaction that adds it.
ALTER TYPE "AiConversationStatus" ADD VALUE 'LOCKED_BY_SAFETY';
