-- The other five append-only tables refuse TRUNCATE as well.
--
-- Hand-written: a trigger is not expressible in schema.prisma, so the diff for
-- this migration was empty (bar the pgvector DROP INDEX line every diff emits,
-- which was stripped). Same workflow as
-- 20261027154735_append_only_logs_refuse_truncate.
--
-- That migration closed the hole on the three logs a review had named:
-- case_access_events, review_claim_events and admin_page_grant_events. The hole
-- was never specific to those three. Every append-only table in this schema
-- guards itself with a trigger declared
--
--   BEFORE UPDATE OR DELETE ... FOR EACH ROW
--
-- and a row-level trigger is never offered a TRUNCATE, so one statement emptied
-- any of them without tripping anything. These five were the remainder, and
-- leaving them was the divergence the first migration existed to prevent --
-- most visibly for identity_access_events, which is the sibling of
-- case_access_events: both record that a staff member was told who somebody is,
-- one from a clinical case and one from an admin surface, and until this
-- migration only one of them could not be wiped.
--
-- Everything the earlier migration explains applies here and is not repeated:
-- why a trigger rather than revoking TRUNCATE from myvow_app (which never had
-- it -- the Phase-1 RLS grants are SELECT, INSERT, UPDATE, DELETE and the role
-- that can truncate is the table's owner); why the guards are ENABLE ALWAYS
-- (session_replication_role = 'replica' skips origin-only triggers, so one SET
-- walked past a plain guard in silence); that a statement-level trigger fires on
-- an empty table and on a cascaded TRUNCATE; and that DDL against the guard is
-- what no trigger can reach.
--
-- With these five, every append-only table in the schema now refuses TRUNCATE.
-- escrow_transactions' escrow_settlement_immutable is deliberately not among
-- them: it is BEFORE UPDATE only and guards a settled column against rewriting,
-- not a log against disappearing.

-- Four of the five reuse the rejection function their table already has, so a
-- refused TRUNCATE reports the message a refused UPDATE or DELETE reports, with
-- TRUNCATE in the TG_OP slot. TRUNCATE cannot be added to the existing triggers
-- instead: Postgres refuses it alongside row-level events, and a TRUNCATE
-- trigger must be FOR EACH STATEMENT.

CREATE TRIGGER engagement_consents_immutable_truncate
  BEFORE TRUNCATE ON "engagement_consents"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_consent_mutation();

ALTER TABLE "engagement_consents"
  ENABLE ALWAYS TRIGGER engagement_consents_immutable_truncate;

CREATE TRIGGER escrow_audit_trail_immutable_truncate
  BEFORE TRUNCATE ON "escrow_audit_trail"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_escrow_audit_mutation();

ALTER TABLE "escrow_audit_trail"
  ENABLE ALWAYS TRIGGER escrow_audit_trail_immutable_truncate;

CREATE TRIGGER identity_access_events_immutable_truncate
  BEFORE TRUNCATE ON "identity_access_events"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_identity_access_mutation();

ALTER TABLE "identity_access_events"
  ENABLE ALWAYS TRIGGER identity_access_events_immutable_truncate;

CREATE TRIGGER shop_seller_ledger_immutable_truncate
  BEFORE TRUNCATE ON "shop_seller_ledger"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_shop_ledger_mutation();

ALTER TABLE "shop_seller_ledger"
  ENABLE ALWAYS TRIGGER shop_seller_ledger_immutable_truncate;

-- business_associate_agreements is the one that needs a function of its own.
--
-- reject_baa_mutation reads NEW."revokedAt" and OLD."revokedAt", because this
-- is the one table in the set that admits a mutation -- a revocation -- and has
-- to inspect the row to recognise it. A statement-level trigger has no NEW and
-- no OLD.
--
-- Reusing it anyway does refuse the TRUNCATE, which is why this is worth
-- spelling out: the unassigned NEW reads as NULL rather than raising, the
-- revocation branch is therefore false, and control reaches the final RAISE. So
-- the guard would appear to work while reporting
--
--   business_associate_agreements only admits revocation (attempted TRUNCATE)
--
-- which is the wrong account of what happened -- a TRUNCATE is not a candidate
-- revocation that failed to qualify, and no revocation of anything is on offer
-- when the whole table is being emptied. It would also rest on how plpgsql
-- treats a field of an unassigned record, which is not a documented promise to
-- build an audit guarantee on.
--
-- A separate function says the true thing plainly, and matches the wording the
-- DELETE branch already uses.
CREATE OR REPLACE FUNCTION reject_baa_truncate() RETURNS TRIGGER AS $fn$
BEGIN
  RAISE EXCEPTION 'business_associate_agreements is append-only (attempted TRUNCATE)';
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER business_associate_agreements_immutable_truncate
  BEFORE TRUNCATE ON "business_associate_agreements"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_baa_truncate();

ALTER TABLE "business_associate_agreements"
  ENABLE ALWAYS TRIGGER business_associate_agreements_immutable_truncate;
