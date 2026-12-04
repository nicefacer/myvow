-- The translation registry.
--
-- scripture_verses already carried a translation code and a per-row licence
-- note, so more than one edition could always be stored. What was missing is
-- anything that says which editions exist, which canon each one contains, and
-- whether it may be quoted yet. Without that, "translation" was a free string:
-- a typo seeded a silent second corpus, and nothing recorded where a text came
-- from or who checked it.
--
-- Availability is gated on review, in the database rather than at a write
-- path, because the gate is the whole point. A corpus arrives from outside,
-- and a text nobody has checked must not become quotable merely by being
-- present. The CHECK below is what makes "approved before available" true
-- rather than customary.
--
-- WEB is inserted already approved: its file is committed in this repository
-- (prisma/data/scripture/web-protestant.txt.gz), its checksum is pinned by
-- __tests__/scripture-corpus-file.test.ts, and it is the corpus the guardrail
-- has verified against since scripture checking existed. Approving it here
-- records what is already true rather than asserting something new.

-- CreateTable
CREATE TABLE "scripture_translations" (
    "code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    -- PROTESTANT | CATHOLIC | ORTHODOX, matching src/lib/scripture/books.ts.
    -- Which canon the edition CONTAINS, which is why it belongs to the
    -- translation and not to the owner that chooses it.
    "canon" VARCHAR(20) NOT NULL,
    "language" VARCHAR(8) NOT NULL DEFAULT 'en',

    -- Quoting a copyrighted translation at scale is a licence question, not a
    -- technical one. isPublicDomain = false means a licence record must exist
    -- before this edition is approved; the reviewer is told to check it.
    "isPublicDomain" BOOLEAN NOT NULL,
    "licenseNote" VARCHAR(255) NOT NULL,
    "sourceUrl" VARCHAR(500),

    -- Provenance. corpusSha256 is the checksum of the file the verses were
    -- seeded from: without it "we checked this text" is unprovable once the
    -- file is replaced, exactly as with the sermon attestation's terms hash.
    "corpusSha256" VARCHAR(64),
    "submittedByUserId" TEXT,
    "submittedAt" TIMESTAMPTZ(6),

    -- PENDING_REVIEW | APPROVED | REJECTED | CHANGES_REQUESTED
    "reviewStatus" VARCHAR(20) NOT NULL DEFAULT 'PENDING_REVIEW',
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewNote" VARCHAR(500),

    -- Whether retrieval and verification may use this edition at all.
    "isAvailable" BOOLEAN NOT NULL DEFAULT false,

    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "scripture_translations_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE INDEX "scripture_translations_canon_isAvailable_idx" ON "scripture_translations"("canon", "isAvailable");
CREATE INDEX "scripture_translations_reviewStatus_idx" ON "scripture_translations"("reviewStatus");

-- A canon this codebase does not know would make every citation to the
-- edition unresolvable while the row looked healthy.
ALTER TABLE "scripture_translations" ADD CONSTRAINT "scripture_translations_canon_known" CHECK (
  "canon" IN ('PROTESTANT', 'CATHOLIC', 'ORTHODOX')
);

ALTER TABLE "scripture_translations" ADD CONSTRAINT "scripture_translations_review_status_known" CHECK (
  "reviewStatus" IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED')
);

-- Approved, and from a file whose bytes were recorded, before quotable.
--
-- Written as a constraint rather than a rule in the review route because a
-- second route, a migration or a psql session could otherwise flip one
-- boolean and make an unchecked text quotable to every member reading it.
ALTER TABLE "scripture_translations" ADD CONSTRAINT "scripture_translations_available_only_when_approved" CHECK (
  "isAvailable" = false
  OR ("reviewStatus" = 'APPROVED' AND "corpusSha256" IS NOT NULL)
);

-- The edition every verse now in the table came from.
INSERT INTO "scripture_translations" (
  "code", "name", "canon", "language", "isPublicDomain", "licenseNote", "sourceUrl",
  "corpusSha256", "reviewStatus", "reviewedAt", "reviewNote", "isAvailable", "updatedAt"
) VALUES (
  'WEB',
  'World English Bible',
  'PROTESTANT',
  'en',
  true,
  'Public domain. World English Bible, eBible.org.',
  'https://ebible.org/find/details.php?id=eng-web',
  'b84d223aa6fd5dd242d7ec4b625f67351809743904d70b978b14c8a8b73a9465',
  'APPROVED',
  now(),
  'Committed in this repository and pinned by __tests__/scripture-corpus-file.test.ts.',
  true,
  now()
) ON CONFLICT ("code") DO NOTHING;

-- Every stored verse must name a registered edition.
--
-- Without this, a typo in a seed script creates a second corpus nobody
-- declared: the verses are present, no translation row describes them, and
-- lookups against the intended code quietly return nothing.
DO $$
DECLARE unregistered TEXT;
BEGIN
  SELECT string_agg(DISTINCT v."translation", ', ') INTO unregistered
  FROM "scripture_verses" v
  LEFT JOIN "scripture_translations" t ON t."code" = v."translation"
  WHERE t."code" IS NULL;

  IF unregistered IS NOT NULL THEN
    RAISE EXCEPTION 'scripture_verses name unregistered translation(s): %', unregistered;
  END IF;
END $$;

ALTER TABLE "scripture_verses"
  ADD CONSTRAINT "scripture_verses_translation_fkey"
  FOREIGN KEY ("translation") REFERENCES "scripture_translations"("code")
  ON DELETE RESTRICT ON UPDATE CASCADE;
