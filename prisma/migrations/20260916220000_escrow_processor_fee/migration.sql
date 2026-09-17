-- Marketplace fee: 17% platform take PLUS the payment processor's actual
-- transaction fee, both deducted from the counselor's payout (the user's
-- decision of 2026-09-16, replacing "17% with processing included").
--
-- The processor fee is not knowable at booking: it varies by card brand,
-- country, currency and gateway. So it is read from the gateway once the
-- charge settles and recorded here, and the payout is settled at release
-- from the recorded take and the recorded fee. Release refuses to pay while
-- processorFeeCents is null.
--
-- The generated diff also emitted DROP INDEX "sermon_chunks_embedding_idx".
-- That is the pgvector index schema.prisma cannot express; it was removed
-- by hand, as every migration here must.

-- AlterTable
ALTER TABLE "coach_applications" ADD COLUMN     "acceptedFeeTermsAt" TIMESTAMP(3),
ADD COLUMN     "acceptedFeeTermsVersion" VARCHAR(60);

-- AlterTable
ALTER TABLE "escrow_transactions" ADD COLUMN     "counselorProcessorFeeCents" INTEGER,
ADD COLUMN     "counselorTransferCents" INTEGER,
ADD COLUMN     "processorFeeCents" INTEGER,
ADD COLUMN     "processorFeeCurrency" VARCHAR(3),
ADD COLUMN     "processorFeeRecordedAt" TIMESTAMPTZ(6),
ADD COLUMN     "processorFeeRef" VARCHAR(100);

-- A fee is recorded whole or not at all: an amount with no currency could be
-- subtracted from a payout in a different unit.
ALTER TABLE "escrow_transactions" ADD CONSTRAINT "escrow_processor_fee_complete" CHECK (
  ("processorFeeCents" IS NULL AND "processorFeeCurrency" IS NULL AND "processorFeeRecordedAt" IS NULL)
  OR ("processorFeeCents" IS NOT NULL AND "processorFeeCents" >= 0
      AND "processorFeeCurrency" IS NOT NULL AND "processorFeeRecordedAt" IS NOT NULL)
);

-- The counselor never bears more of the fee than was actually charged. The
-- one case with no recorded fee is a full refund, where they bear none.
ALTER TABLE "escrow_transactions" ADD CONSTRAINT "escrow_counselor_fee_bounded" CHECK (
  "counselorProcessorFeeCents" IS NULL
  OR ("counselorProcessorFeeCents" >= 0 AND (
        ("processorFeeCents" IS NOT NULL AND "counselorProcessorFeeCents" <= "processorFeeCents")
        OR ("processorFeeCents" IS NULL AND "counselorProcessorFeeCents" = 0)
      ))
);

-- A payout is never negative and never more than the counselor's share
-- before the fee.
ALTER TABLE "escrow_transactions" ADD CONSTRAINT "escrow_counselor_transfer_bounded" CHECK (
  "counselorTransferCents" IS NULL
  OR ("counselorTransferCents" >= 0 AND "counselorTransferCents" <= "counselorPayoutCents")
);

-- Once written, the recorded fee and the settled payout are facts about money
-- that has moved (or is about to). Rewriting them afterwards would change what
-- the ledger says a counselor was paid, so it is refused at the database.
CREATE OR REPLACE FUNCTION reject_escrow_settlement_rewrite() RETURNS TRIGGER AS $fn$
BEGIN
  IF OLD."processorFeeCents" IS NOT NULL AND (
       NEW."processorFeeCents" IS DISTINCT FROM OLD."processorFeeCents"
       OR NEW."processorFeeCurrency" IS DISTINCT FROM OLD."processorFeeCurrency"
       OR NEW."processorFeeRef" IS DISTINCT FROM OLD."processorFeeRef"
     ) THEN
    RAISE EXCEPTION 'escrow % processor fee is already recorded', OLD.id;
  END IF;
  IF OLD."counselorTransferCents" IS NOT NULL AND (
       NEW."counselorTransferCents" IS DISTINCT FROM OLD."counselorTransferCents"
       OR NEW."counselorProcessorFeeCents" IS DISTINCT FROM OLD."counselorProcessorFeeCents"
     ) THEN
    RAISE EXCEPTION 'escrow % payout is already settled', OLD.id;
  END IF;
  RETURN NEW;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER escrow_settlement_immutable
  BEFORE UPDATE ON escrow_transactions
  FOR EACH ROW EXECUTE FUNCTION reject_escrow_settlement_rewrite();
