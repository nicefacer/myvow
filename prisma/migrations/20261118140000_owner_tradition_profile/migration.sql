-- A library's tradition: its canon, its translation, and its emphasis.
--
-- Replaces church_doctrinal_profiles in role, not in storage. That table keeps
-- its rows and its model until churchId is dropped from the sermon tables, so
-- this migration is additive and a rollback before that release loses nothing.
-- Existing profiles are copied across, which is what keeps a church's emphasis
-- working the moment the answer path starts reading from here.
--
-- canon and translationCode are what Phase B exists for. Until now the
-- verifier knew one canon and one edition, so a Catholic parish citing Sirach
-- had its citation cut by a guardrail that was working exactly as designed.
--
-- The guidance text is unchanged in kind: it refines emphasis and cannot
-- weaken the operational constraints. The fence in
-- src/lib/knowledge/tradition.ts names its own subordination before the
-- owner's words, and every citation is still verified against the corpus
-- regardless of what the prompt says.

-- CreateTable
CREATE TABLE "owner_tradition_profiles" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,

    -- Free text, deliberately. e.g. "Reformed Baptist", "Roman Catholic",
    -- "Greek Orthodox", "Churches of Christ". A fixed list of traditions would
    -- be a statement about which ones are real.
    "tradition" VARCHAR(120),

    -- Which books exist for this library, and which edition's wording a
    -- quotation is judged against. They travel together: resolving a citation
    -- in one canon and checking its wording against another tradition's corpus
    -- would accept a book and then be unable to quote a line of it.
    "canon" VARCHAR(20) NOT NULL DEFAULT 'PROTESTANT',
    "translationCode" VARCHAR(16) NOT NULL DEFAULT 'WEB',

    "guidance" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,

    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "owner_tradition_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "owner_tradition_profiles_ownerId_key" ON "owner_tradition_profiles"("ownerId");

-- AddForeignKey
ALTER TABLE "owner_tradition_profiles" ADD CONSTRAINT "owner_tradition_profiles_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "knowledge_owners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The edition must be one the registry knows, so a profile cannot point a
-- congregation at a translation that does not exist. RESTRICT rather than
-- CASCADE: removing an edition that libraries are configured for should fail
-- loudly, not silently re-point them at nothing.
ALTER TABLE "owner_tradition_profiles" ADD CONSTRAINT "owner_tradition_profiles_translationCode_fkey" FOREIGN KEY ("translationCode") REFERENCES "scripture_translations"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "owner_tradition_profiles" ADD CONSTRAINT "owner_tradition_profiles_canon_known" CHECK (
  "canon" IN ('PROTESTANT', 'CATHOLIC', 'ORTHODOX')
);

-- The edition must contain the canon the library reads.
--
-- A profile naming the Catholic canon with a Protestant-only edition would
-- resolve a citation to Sirach and then find no verse text for it, so every
-- quotation would be reported as a misquote of a verse that is simply absent.
-- Enforced by trigger because a CHECK cannot read another table.
CREATE OR REPLACE FUNCTION "owner_tradition_canon_matches_edition"() RETURNS TRIGGER AS $$
DECLARE edition_canon TEXT;
BEGIN
  SELECT t."canon" INTO edition_canon
  FROM "scripture_translations" t WHERE t."code" = NEW."translationCode";

  IF edition_canon IS NULL THEN
    RAISE EXCEPTION 'translation % is not registered', NEW."translationCode";
  END IF;

  IF edition_canon <> NEW."canon" THEN
    RAISE EXCEPTION
      'translation % contains the % canon, but this profile reads the % canon',
      NEW."translationCode", edition_canon, NEW."canon";
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "owner_tradition_canon_matches_edition"
BEFORE INSERT OR UPDATE OF "canon", "translationCode" ON "owner_tradition_profiles"
FOR EACH ROW EXECUTE FUNCTION "owner_tradition_canon_matches_edition"();

-- Carry every existing church profile across, so no church loses its emphasis.
-- Canon and translation take the defaults, which is what those churches have
-- been reading all along.
INSERT INTO "owner_tradition_profiles" (
  "id", "ownerId", "tradition", "guidance", "active", "updatedByUserId", "createdAt", "updatedAt"
)
SELECT gen_random_uuid(), o."id", p."tradition", p."guidance", p."active",
       p."updatedByUserId", p."createdAt", p."updatedAt"
FROM "church_doctrinal_profiles" p
JOIN "knowledge_owners" o ON o."churchId" = p."churchId"
ON CONFLICT ("ownerId") DO NOTHING;

DO $$
DECLARE missing BIGINT;
BEGIN
  SELECT count(*) INTO missing
  FROM "church_doctrinal_profiles" p
  JOIN "knowledge_owners" o ON o."churchId" = p."churchId"
  LEFT JOIN "owner_tradition_profiles" n ON n."ownerId" = o."id"
  WHERE n."id" IS NULL;

  IF missing > 0 THEN
    RAISE EXCEPTION 'tradition profile copy incomplete: % church profile(s) not carried across', missing;
  END IF;
END $$;
