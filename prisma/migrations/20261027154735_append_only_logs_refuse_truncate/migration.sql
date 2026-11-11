-- The three append-only logs refuse TRUNCATE as well.
--
-- Hand-written: a trigger is not expressible in schema.prisma, so the diff for
-- this migration was empty (bar the pgvector DROP INDEX line every diff emits,
-- which was stripped). Same workflow as 20260925120000_postgres_rls_phase1.
--
-- THE HOLE
--
-- case_access_events, review_claim_events and admin_page_grant_events each
-- carry a trigger declared
--
--   BEFORE UPDATE OR DELETE ... FOR EACH ROW
--
-- and a row-level trigger does not fire on TRUNCATE. TRUNCATE is one statement
-- that needs no rows to act on and leaves none behind, so any database session
-- that could reach these tables could empty all three without tripping
-- anything -- and the comments on them claimed the opposite in the strongest
-- terms available ("append-only, with no exception at all"). The gap mattered
-- most on case_access_events, which is the record of who was told a member's
-- real name: the row a reveal writes was deletable after all, one table at a
-- time, by exactly the people it is about.
--
-- The hole was in the shape of the trigger rather than in any one table, so all
-- three are fixed here in one migration. Fixing them separately is how they end
-- up with different guarantees.
--
-- WHY A TRIGGER AND NOT A REVOKE
--
-- Revoking TRUNCATE from the application role would have taken away nothing it
-- had. 20260925120000_postgres_rls_phase1 grants myvow_app
-- SELECT, INSERT, UPDATE, DELETE -- on ALL TABLES and again through
-- ALTER DEFAULT PRIVILEGES -- and TRUNCATE is in neither list, so myvow_app has
-- never been able to truncate anything (information_schema.table_privileges
-- shows it holding exactly arwd on these three tables).
--
-- The role that can truncate them is the one that owns them: the migration and
-- deliberately-elevated connection of DATABASE_URL (src/lib/db-elevated.ts),
-- which is the connection the threat model is actually about -- staff with a
-- database session. An owner cannot be revoked out of its own table in any way
-- that lasts, since it can grant the privilege straight back, and a superuser
-- is not subject to privilege checks at all. A trigger is checked for every
-- role, owner and superuser included, which is why the UPDATE and DELETE
-- guarantees were written as triggers in the first place.
--
-- WHAT THESE TRIGGERS COVER
--
-- Statement-level, so unlike their row-level counterparts they fire on an empty
-- table: there is no "nothing to protect" case that slips through.
--
-- They also fire when the truncation arrives indirectly, through
-- TRUNCATE ... CASCADE on a table one of these logs references -- "User", say.
-- The whole statement is refused and the referenced table keeps its rows, so
-- the log cannot be taken out sideways by truncating a neighbour.
--
-- ENABLE ALWAYS, not merely enabled: session_replication_role = 'replica'
-- skips every origin-only trigger, which made a one-line
-- `SET session_replication_role = replica; TRUNCATE ...` enough to walk past a
-- plain trigger in silence. ENABLE ALWAYS fires in replica mode too. Nothing
-- replicates into these tables, so there is no legitimate applied TRUNCATE for
-- this to get in the way of.
--
-- WHAT IS STILL POSSIBLE, SO THE COMMENTS NO LONGER SAY "NO EXCEPTION AT ALL"
--
-- A role that owns one of these tables can DROP TRIGGER or
-- ALTER TABLE ... DISABLE TRIGGER and then truncate. That is true of every
-- trigger in this schema and cannot be closed from inside the database. What
-- changes is that wiping one of these logs is no longer a quiet statement
-- available to any session that can write to it: it takes DDL against a named
-- guard first. The comments on all three tables, and on their Prisma models,
-- have been corrected to claim that and not more. scripts/reset-test-db.ts
-- stays the sanctioned way to empty the test database -- it drops and replays
-- it rather than reaching around these guards.
--
-- The same BEFORE UPDATE OR DELETE / FOR EACH ROW shape is used by
-- engagement_consents, escrow_audit_trail, business_associate_agreements,
-- identity_access_events and shop_seller_ledger, and those are NOT covered
-- here. They have the same gap. This migration is scoped to the three logs the
-- review that found it named.

-- Each trigger reuses the rejection function its table already has, so the
-- message a refused TRUNCATE reports is the one a refused UPDATE or DELETE
-- reports, with TRUNCATE in the TG_OP slot:
--   case_access_events is append-only (attempted TRUNCATE)
-- TRUNCATE cannot be added to the existing trigger instead: Postgres refuses it
-- alongside row-level events, and a TRUNCATE trigger must be FOR EACH
-- STATEMENT.

CREATE TRIGGER case_access_events_immutable_truncate
  BEFORE TRUNCATE ON "case_access_events"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_case_access_mutation();

ALTER TABLE "case_access_events"
  ENABLE ALWAYS TRIGGER case_access_events_immutable_truncate;

CREATE TRIGGER review_claim_events_immutable_truncate
  BEFORE TRUNCATE ON "review_claim_events"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_review_claim_event_mutation();

ALTER TABLE "review_claim_events"
  ENABLE ALWAYS TRIGGER review_claim_events_immutable_truncate;

CREATE TRIGGER admin_page_grant_events_immutable_truncate
  BEFORE TRUNCATE ON "admin_page_grant_events"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_admin_page_grant_event_mutation();

ALTER TABLE "admin_page_grant_events"
  ENABLE ALWAYS TRIGGER admin_page_grant_events_immutable_truncate;
