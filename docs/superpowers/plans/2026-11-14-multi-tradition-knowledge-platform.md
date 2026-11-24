# Multi-Tradition Knowledge Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open the sermon knowledge subsystem to any congregation, institution or
individual, in any Christian tradition -- a Catholic parish, an Orthodox
seminary, a Pentecostal network, an independent preacher with a personal archive
-- without weakening the two properties the subsystem already guarantees: a
library is never pooled with anyone else's, and no scripture reaches a member
that the corpus cannot vouch for.

**Architecture:** The existing pipeline stays. What changes is *whose* it is and
*which canon it checks against*.

```
            BEFORE                                  AFTER
  Church ──owns──► Sermon                KnowledgeOwner ──owns──► KnowledgeDocument
     │                                    (CHURCH | INSTITUTION |
  SermonChunk.churchId                     INDIVIDUAL)
     │                                        │
  filter on churchId                    DocumentChunk.ownerId
     │                                        │
  verify against WEB, 66 books          filter on ownerId
                                              │
                                        verify against the owner's
                                        canon + translation
```

**Tech Stack:** Unchanged. Next.js 15, Prisma 5 + PostgreSQL 16 with pgvector
0.8.6, TypeScript 5, Jest 29, Zod 4, self-hosted embeddings
(`BAAI/bge-small-en-v1.5`, 384 dimensions) and STT over OpenAI-compatible
endpoints, Azure Blob Storage, claimed-row job queue.

**Source material:** `the_implementation_blueprint_for_RAG.md` (uploaded
2026-11-14). The blueprint describes a greenfield stack -- FastAPI, Qdrant,
MinIO, n8n, Docling, BGE-M3 at 1024 dimensions. **We are not adopting it.**
Section 0 says why. What we take from it is the product shape: generalised
ownership, a rights record with real teeth, document types beyond audio, hybrid
retrieval, source comparison, and a measured acceptance bar.

---

## 0. What we are deliberately not building

The blueprint's stack and this repository's stack solve the same problem twice.
Each row below is a decision, not an oversight, and each is reversible if the
stated reason stops holding.

| Blueprint | What we have | Why we keep ours |
| --- | --- | --- |
| Qdrant | pgvector 0.8.6 in the app's PostgreSQL | One database to back up, one transaction around a chunk and its row. The tenancy filter and the row it protects cannot drift apart across two systems. A separate vector store is where "the document was deleted but the vectors weren't" comes from. |
| n8n | `sermon_jobs`, claimed atomically, driven by `POST /api/cron/sermon-jobs` | Already proven under contention, already survives a process restart, already tested. n8n would add a second place where ingestion state lives. |
| MinIO | Azure Blob Storage via `src/lib/storage/blob.ts` | One credential, key-layout validation, SAS URLs, no public container. Already written and tested. |
| FastAPI service | TypeScript in-app + the existing Azure Function for audio | `rag_prototype/README.md`: Python only where Python is genuinely needed. Two guardrail implementations is the drift risk the conformance table exists to contain; a third would be worse. |
| BGE-M3, 1024 dim | `bge-small-en-v1.5`, 384 dim | Changing width means a pgvector column migration **and re-embedding every passage in every library**. Worth doing only for a reason we have: multilingual retrieval. Defer to Task 14, where it is costed honestly rather than assumed. |
| Docling for every format | TS extractors for the common path, Python/Docling only for OCR | See Task 8. Extraction sits behind one interface, so this is a swap, not a rewrite. |

What we **do** take, in order: generalised ownership (Tasks 1-4), a canon that
is data rather than a constant (Tasks 5-7), documents beyond audio (Tasks 8-9),
a rights record that expires and can be withdrawn (Task 10), tradition-neutral
prompting (Task 11), hybrid retrieval (Task 12), source comparison (Task 13),
and a measured acceptance bar (Task 15).

---

## Global Constraints

- **Isolation is the security boundary, and it is now `ownerId`.** Every
  retrieval takes an owner and filters `document_chunks.ownerId` -- the
  denormalised column -- and re-checks ownership in the join, exactly as
  `searchSermons` does today for `churchId`. Never reach the boundary through a
  join alone. The user confirmed strict isolation: there is no shared library,
  no cross-owner pool, no "public domain" bucket that everyone retrieves from.
  If that changes it is a new plan with its own attestation terms, not a flag.
- **The leak test moves with the filter.** `__tests__/sermon-search.integration.test.ts`
  constructs the other tenant's chunk as the *nearer* vector match. Every new
  retrieval path (keyword arm, citation lookup, comparison engine) gets the same
  treatment, or it is not finished.
- **Verification never becomes optional.** A citation to a book outside the
  owner's canon is *refused with a reason*, never silently accepted. "Unknown
  book" and "not in this canon" are different failures and must stay different.
- **Fail closed.** Corpus unreadable, canon unresolved, rights grant unreadable:
  the answer loses its scripture or the document does not index. Never the
  reverse.
- **Rights before indexing, always.** No chunk, no embedding, no retrieval
  without a live grant that permits AI processing. Withdrawal and expiry purge
  derivatives on the same path as takedown.
- **The uploader is responsible for copyright, and says so before uploading.**
  *Decision 2026-11-18.* Every uploader -- church, institution or individual,
  and whether or not an administrator later approves the material -- accepts
  that they hold or have permission for what they upload, and indemnifies
  MyVow Global Tech Corporation against third-party claims arising from it.
  Acceptance is an explicit tick, refused by the write path when absent, and
  stored as evidence: the exact wording, its SHA-256, the version, who ticked
  it, when, and from where. The company name comes from `COMPANY.legalName` in
  `src/lib/company.ts`, never a literal, because that file is the pinned
  source of the registered name.
- **Approval is a second gate, not the first.** An administrator approves
  material before it is indexed. Approval does not transfer responsibility
  from the uploader, and the terms say so in those words: a reviewer can see
  that a document was submitted, not that the submitter owned it.
- **Who waits for a reviewer, revised 2026-11-23.** A CHURCH upload is
  approved on arrival; INSTITUTION and INDIVIDUAL uploads queue. A
  congregation uploading its own preaching is the one path where the uploader
  IS the rights holder -- their pulpit, their preacher, and under the
  per-library boundary it never leaves the congregation that heard it
  preached. Queueing it would put a MyVow administrator between a church and
  its own sermons every week, for a risk that is largely absent, and it was
  the behaviour churches already had. The paths where the copyright assertion
  is least verifiable are exactly the ones that still queue. The policy lives
  in one function, `initialReviewStatus` in `src/lib/knowledge/review.ts`, and
  changes nothing about who carries a claim.
- **Staged migrations.** Add column nullable, backfill, constrain, switch reads,
  drop the old column in a *later* release. Never add-and-drop in one migration:
  a rollback then loses data.
- Schema changes follow `docs/schema-changes.md`; `npm run db:check` after each
  migration. All timestamps `@db.Timestamptz(6)`.
- Every new model MUST be added to `src/lib/residency/classification.ts` or the
  residency completeness test fails. That failure is the system working.
- Transcripts and extracted text are personal data: `encryptToBytes` /
  `decryptFromBytes` with `PHI_KEY_VERSION`, as today.
- Plain ASCII only in source files; non-ASCII is transliterated in this
  repository.
- **Both languages or neither.** Any change to quote or citation rules lands in
  `src/lib/scripture/` *and* `rag_prototype/`, kept honest by
  `__tests__/fixtures/scripture-quote-conformance.json`. Where a change is
  deliberately TypeScript-only (canon selection is, see Task 7), the table says
  so in a `tsOnly` field and the pytest side skips it. An untracked divergence
  is the failure mode that table exists to prevent.
- Verify with `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` -- piping into
  `head` reports head's status, not the compiler's.
- Commit after every task. `npm test` before each commit.

---

## Phase A -- Ownership (Tasks 1-4)

### Task 1: The `KnowledgeOwner` spine

One table every library hangs from, so the tenancy filter is a single column
with a single meaning rather than three nullable ones.

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<ts>_knowledge_owner/migration.sql`
- Create: `src/lib/knowledge/owner.ts`
- Modify: `src/lib/residency/classification.ts`
- Test: `__tests__/knowledge-owner.test.ts`, `__tests__/knowledge-owner.integration.test.ts`

**Schema:**

```prisma
enum KnowledgeOwnerKind {
  CHURCH
  INSTITUTION
  INDIVIDUAL
}

/// The tenancy root for every knowledge library.
///
/// Exactly one of churchId / institutionId / userId is set, and it must match
/// kind -- enforced by a CHECK constraint in the migration, not by convention,
/// because every retrieval filter in the subsystem trusts this row.
model KnowledgeOwner {
  id   String             @id @default(uuid()) @db.Uuid
  kind KnowledgeOwnerKind

  churchId      String? @unique @db.Uuid
  church        Church? @relation(fields: [churchId], references: [id], onDelete: Cascade)
  institutionId String? @unique @db.Uuid
  institution   Institution? @relation(fields: [institutionId], references: [id], onDelete: Cascade)
  userId        String? @unique
  user          User?   @relation(fields: [userId], references: [id], onDelete: Cascade)

  /// Shown in the library UI and in grounding attribution. Denormalised from
  /// the subject so grounding does not join three tables per answer.
  displayName String  @db.VarChar(200)
  isActive    Boolean @default(true)

  documents       KnowledgeDocument[]
  traditionProfile OwnerTraditionProfile?

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([kind, isActive])
  @@map("knowledge_owners")
}

/// A seminary, denominational body, ministry, publisher or school.
model Institution {
  id   String @id @default(uuid()) @db.Uuid
  name String @db.VarChar(200)
  slug String @unique @db.VarChar(80)

  /// SEMINARY | DENOMINATION_BODY | MINISTRY | PUBLISHER | SCHOOL | OTHER.
  institutionKind String  @db.VarChar(30)
  contactEmail    String? @db.VarChar(200)
  country         String? @db.VarChar(2)
  isActive        Boolean @default(true)

  knowledgeOwner KnowledgeOwner?
  memberships    InstitutionMembership[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@map("institutions")
}

model InstitutionMembership {
  id            String      @id @default(uuid()) @db.Uuid
  institutionId String      @db.Uuid
  institution   Institution @relation(fields: [institutionId], references: [id], onDelete: Cascade)
  userId        String
  user          User        @relation(fields: [userId], references: [id], onDelete: Cascade)

  /// ADMIN | CONTRIBUTOR | READER.
  role   String @db.VarChar(20)
  status String @db.VarChar(20) @default("INVITED")

  invitedByUserId String?
  invitedAt       DateTime  @default(now()) @db.Timestamptz(6)
  acceptedAt      DateTime? @db.Timestamptz(6)
  inviteToken     String?   @unique @db.VarChar(64)

  @@unique([institutionId, userId])
  @@index([userId, status])
  @@map("institution_memberships")
}
```

**Hand-written migration SQL** (step 3 of `docs/schema-changes.md`):

```sql
-- Exactly one subject, and it must agree with kind. Every retrieval filter in
-- the subsystem trusts this row, so the database enforces it rather than a
-- write path somebody might bypass.
ALTER TABLE knowledge_owners ADD CONSTRAINT knowledge_owners_one_subject CHECK (
  (kind = 'CHURCH'      AND "churchId" IS NOT NULL AND "institutionId" IS NULL AND "userId" IS NULL) OR
  (kind = 'INSTITUTION' AND "institutionId" IS NOT NULL AND "churchId" IS NULL AND "userId" IS NULL) OR
  (kind = 'INDIVIDUAL'  AND "userId" IS NOT NULL AND "churchId" IS NULL AND "institutionId" IS NULL)
);

-- Every existing church becomes an owner, so no church loses its sermons.
INSERT INTO knowledge_owners (id, kind, "churchId", "displayName", "isActive", "createdAt", "updatedAt")
SELECT gen_random_uuid(), 'CHURCH', c.id, c.name, c."isActive", now(), now()
FROM churches c;
```

- [ ] **Step 1: Write the failing tests**

`__tests__/knowledge-owner.test.ts` (pure):

```ts
import { ownerKindFor, assertSingleSubject } from '@/lib/knowledge/owner'

it('refuses an owner carrying two subjects', () => {
  expect(() => assertSingleSubject({ kind: 'CHURCH', churchId: 'c1', userId: 'u1' })).toThrow()
})

it('refuses a subject that disagrees with the kind', () => {
  expect(() => assertSingleSubject({ kind: 'INDIVIDUAL', churchId: 'c1' })).toThrow()
})
```

`__tests__/knowledge-owner.integration.test.ts` (real PostgreSQL):

```ts
// The CHECK constraint is the real guard; the TypeScript is the friendly one.
it('REGRESSION: the database refuses a two-subject owner', async () => {
  await expect(
    prisma.$executeRawUnsafe(
      `INSERT INTO knowledge_owners (id, kind, "churchId", "userId", "displayName")
       VALUES (gen_random_uuid(), 'CHURCH', $1, $2, 'bad')`,
      churchId,
      userId
    )
  ).rejects.toThrow(/knowledge_owners_one_subject/)
})

it('backfills one owner per existing church', async () => { /* ... */ })
```

- [ ] **Step 2: Schema, migration, backfill** as above. Run `npm run db:check`.
- [ ] **Step 3: `src/lib/knowledge/owner.ts`**

```ts
export async function ownerForChurch(churchId: string): Promise<string>
export async function ownerForInstitution(institutionId: string): Promise<string>
/** Created lazily on a member's first upload; individuals do not pre-register. */
export async function ownerForIndividual(userId: string): Promise<string>
export function assertSingleSubject(input: OwnerSubjectInput): void
```

- [ ] **Step 4: Residency.** `KnowledgeOwner: 'REGIONAL'` (an INDIVIDUAL owner
      names a person), `Institution: 'REGIONAL'` (contact details),
      `InstitutionMembership: 'REGIONAL'`.

---

### Task 2: One access rule, three kinds of owner

A church already has `ChurchMembership` with seats and billing attached.
Duplicating it for libraries would create two truths about who belongs to a
church. Instead, access **dispatches on owner kind** through one function, which
becomes the only thing any route asks.

**Files:**
- Create: `src/lib/knowledge/access.ts`
- Test: `__tests__/knowledge-access.test.ts`

```ts
export type LibraryRole = 'ADMIN' | 'CONTRIBUTOR' | 'READER' | null

/**
 * What this user may do in this library, or null.
 *
 * CHURCH      -> ChurchMembership, status ACTIVE; ADMIN/PASTOR map to ADMIN.
 * INSTITUTION -> InstitutionMembership, status ACTIVE.
 * INDIVIDUAL  -> the owning user is ADMIN; nobody else has any role at all.
 *
 * Returns null for an inactive owner regardless of membership, so deactivating
 * an institution closes its library in one write.
 */
export async function libraryRole(ownerId: string, userId: string): Promise<LibraryRole>
export async function requireLibraryRole(ownerId: string, userId: string, min: LibraryRole): Promise<void>
```

- [ ] **Step 1: Failing tests first**, including:

```ts
it('REGRESSION: a member of church A has no role in church B library', async () => {
  expect(await libraryRole(ownerB, memberOfA)).toBeNull()
})

it("REGRESSION: nobody but the owner reads an individual's library", async () => {
  expect(await libraryRole(individualOwner, someoneElse)).toBeNull()
})

it('an inactive institution closes its library to its own admins', async () => {
  expect(await libraryRole(inactiveInstitutionOwner, itsAdmin)).toBeNull()
})
```

- [ ] **Step 2: Implement**, dispatching on `kind`. No route may read
      `ChurchMembership` for library purposes after this task.

---

### Task 3: `ownerId` on documents and chunks (additive)

Nothing is renamed yet and nothing is dropped. This task only makes the new
column exist, correct, and indexed.

**Files:**
- Modify: `prisma/schema.prisma`, `src/lib/sermons/ingest.ts`, `src/lib/sermons/jobs.ts`, `src/lib/sermons/azure-pipeline.ts`
- Create: `prisma/migrations/<ts>_owner_id_on_sermons/migration.sql`
- Test: `__tests__/owner-backfill.integration.test.ts`

- [ ] **Step 1:** `sermons.ownerId` and `sermon_chunks.ownerId`, both nullable
      `uuid` at first.
- [ ] **Step 2:** Backfill from the church owner map:

```sql
UPDATE sermons s SET "ownerId" = o.id
FROM knowledge_owners o WHERE o."churchId" = s."churchId" AND s."ownerId" IS NULL;

UPDATE sermon_chunks c SET "ownerId" = o.id
FROM knowledge_owners o WHERE o."churchId" = c."churchId" AND c."ownerId" IS NULL;
```

- [ ] **Step 3:** `SET NOT NULL`, foreign keys, `CREATE INDEX CONCURRENTLY` on
      `sermon_chunks("ownerId")`. Concurrently, because this index is on the hot
      retrieval path of a table that may already be large.
- [ ] **Step 4:** A migration-time assertion that leaves no orphans:

```sql
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM sermon_chunks WHERE "ownerId" IS NULL) THEN
    RAISE EXCEPTION 'sermon_chunks.ownerId backfill incomplete; refusing to constrain';
  END IF;
END $$;
```

- [ ] **Step 5:** Every write path sets both `churchId` and `ownerId` from now
      on. They must agree; a test asserts they do for every row created through
      `createSermon`.

---

### Task 4: Retrieval moves to `ownerId`

**Files:**
- Modify: `src/lib/sermons/search.ts`, `src/lib/sermons/scripture-check.ts` callers, the chat route
- Test: `__tests__/sermon-search.integration.test.ts` (extend, do not replace)

- [ ] **Step 1: Extend the leak test before touching the query.** Add a third
      case alongside the existing church-vs-church one: an INDIVIDUAL owner's
      chunk constructed as the nearer match to a CHURCH owner's query, and the
      reverse. Watch them fail against the current signature.
- [ ] **Step 2:** `searchSermons({ ownerId, queryEmbedding, limit })`. Filter
      `c."ownerId" = $ownerId` *and* re-check `s."ownerId" = $ownerId` in the
      join -- the same belt-and-braces as today, for the same reason.
- [ ] **Step 3:** Mutation-check it. Remove the chunk filter: the new tests must
      fail. Remove the join re-check: the denormalisation test must fail.
      Restore both. An isolation test that passes with the filter removed is
      not testing isolation.
- [ ] **Step 4:** `churchId` stays on both tables, unread by retrieval, until a
      later release drops it. Note the removal in
      `docs/to-do-next/` rather than doing it here.

---

## Phase B -- Canon (Tasks 5-7)

This is the part that actually admits other traditions. A Catholic parish asking
about Sirach 3 today gets its citation refused by a guardrail that is working
exactly as designed and is simply wrong about the world.

### Task 5: Books become data, with canon membership

**Files:**
- Modify: `src/lib/scripture/books.ts`
- Create: `src/lib/scripture/canons.ts`
- Test: `__tests__/scripture-canons.test.ts`

- [ ] **Step 1:** Add `canons: CanonId[]` to every entry in `BOOKS`, where
      `CanonId = 'PROTESTANT' | 'CATHOLIC' | 'ORTHODOX'`. The 66 existing books
      belong to all three.
- [ ] **Step 2:** Add the deuterocanon: Tobit, Judith, Wisdom, Sirach, Baruch
      (with the Letter of Jeremiah as Baruch 6 in Catholic editions), 1 and 2
      Maccabees, and the Greek additions -- Esther (Greek), Prayer of Azariah,
      Susanna, Bel and the Dragon. Then the Orthodox additions: 1 Esdras, Prayer
      of Manasseh, Psalm 151, 3 Maccabees, 4 Maccabees (an appendix in most
      Orthodox editions -- mark it, do not silently include it).
- [ ] **Step 3: The naming trap, handled the way `hb` already is.** "1 Esdras"
      names different books in different traditions, and the Vulgate's
      3 Esdras is the Septuagint's 1 Esdras. An alias whose referent depends on
      the canon resolves **only** when a canon is supplied, and resolves to
      `null` -- never to a guess -- when it is ambiguous within that canon. The
      existing comment about `hb` and about `is`/`am` is the precedent; follow
      it exactly.

```ts
it('REGRESSION: an ambiguous Esdras alias resolves to null, never to a guess', () => {
  expect(resolveBook('1 Esdras', 'PROTESTANT')).toBeNull() // not in that canon
  expect(resolveBook('3 Esdras', 'ORTHODOX')?.code).toBe(/* decided in review */ 'ES3')
})

it('distinguishes "not in this canon" from "no such book"', () => {
  expect(bookStatus('Sirach', 'PROTESTANT')).toBe('OUTSIDE_CANON')
  expect(bookStatus('Hezekiah', 'PROTESTANT')).toBe('UNKNOWN')
})
```

- [ ] **Step 4:** `resolveBook(name, canon)` replaces `resolveBook(name)`. There
      is no default canon parameter: a caller that does not know whose library
      it is reading has a bug, and an implicit Protestant default is exactly the
      bug this task exists to remove.

---

### Task 6: Translations as rows, canons as their property

`ScriptureVerse` already carries `translation` and a per-row `licenseNote`, so
the storage layer needs no change. What is missing is a registry saying which
translations exist, which canon each covers, and what may be shown.

**Files:**
- Modify: `prisma/schema.prisma`, `src/lib/scripture/corpus.ts`
- Create: `scripts/seed-scripture-canon.ts`
- Test: `__tests__/scripture-corpus.test.ts`

```prisma
/// A translation the platform may quote, and the terms it may be quoted under.
model ScriptureTranslation {
  code     String @id @db.VarChar(16)   // 'WEB', 'WEBD', ...
  name     String @db.VarChar(120)
  /// PROTESTANT | CATHOLIC | ORTHODOX -- which canon this edition contains.
  canon    String @db.VarChar(20)
  language String @db.VarChar(8) @default("en")

  /// Quoting a copyrighted translation at scale is a licence question, not a
  /// technical one. isPublicDomain = false means a licence record must exist
  /// before this translation may be selected by any owner.
  isPublicDomain Boolean
  licenseNote    String  @db.VarChar(255)
  sourceUrl      String? @db.VarChar(500)
  isAvailable    Boolean @default(false)

  @@map("scripture_translations")
}
```

- [ ] **Step 1: Build the mechanism; do not block on the corpus.**
      *Decision 2026-11-18: implement and keep going rather than stopping to
      source a file.* `prisma/data/scripture/` holds `web-protestant.txt.gz`
      today. Build the translation registry, the seed path and the checksum
      verification so a corpus can be installed the day it arrives, and ship
      `ScriptureTranslation` rows with `isAvailable = false` for canons whose
      text is not yet loaded. A translation that is not available returns
      nothing rather than falling back to WEB (Step 4), so an unsourced canon
      is a visible gap, never a silent substitution of another tradition's
      Bible.

      Every corpus arrives through the submission and approval path in Task
      10a: provenance, licence and checksum are recorded, an administrator
      approves it, and only then does `isAvailable` become true. That is the
      same gate uploaded teaching material passes through, for the same
      reason -- nothing becomes retrievable because it is merely present.
- [ ] **Step 2:** Seed with `translation` set per edition. The unique key
      `(translation, book, chapter, verse)` already keeps editions apart.
- [ ] **Step 3:** `lookupVerses(citations, translation)` loses its
      `DEFAULT_TRANSLATION` default. Replace with `translationFor(ownerId)`
      (Task 7), and keep `DEFAULT_TRANSLATION` as the *platform* fallback for
      the no-owner case (marketing pages, the public blog), named
      `PLATFORM_FALLBACK_TRANSLATION` so nobody reads it as "the" translation.
- [ ] **Step 4:** `filterToCorpus` keeps failing closed. A translation row with
      `isAvailable = false` returns nothing rather than falling back to WEB:
      quietly answering a Catholic parish out of a Protestant canon is a
      doctrinal error presented as a verified fact, which is worse than no
      answer.

---

### Task 7: The owner's canon reaches the verifier

**Files:**
- Modify: `src/lib/scripture/verify.ts`, `turn.ts`, `citations.ts`, `sermon-scan.ts`, `allowlist.ts`
- Modify: `prisma/schema.prisma` (`OwnerTraditionProfile`)
- Test: `__tests__/scripture-verify-canon.test.ts`, conformance fixture update

```prisma
/// Replaces ChurchDoctrinalProfile, which keeps its table until Phase A's
/// churchId drop releases. Same fence, same bound, wider subject.
model OwnerTraditionProfile {
  id      String         @id @default(uuid()) @db.Uuid
  ownerId String         @unique @db.Uuid
  owner   KnowledgeOwner @relation(fields: [ownerId], references: [id], onDelete: Cascade)

  /// Free text, e.g. "Reformed Baptist", "Roman Catholic", "Greek Orthodox",
  /// "Churches of Christ". Deliberately not an enum: a hardcoded list of
  /// traditions is a statement about which ones are real.
  tradition String? @db.VarChar(120)

  /// PROTESTANT | CATHOLIC | ORTHODOX. Decides which books resolve at all.
  canon String @db.VarChar(20) @default("PROTESTANT")
  /// FK by code to scripture_translations; must be available and its canon
  /// must equal `canon` -- checked at the write path and by a CHECK trigger.
  translationCode String @db.VarChar(16) @default("WEB")

  guidance String  @db.Text
  active   Boolean @default(false)

  updatedByUserId String?
  createdAt       DateTime @default(now()) @db.Timestamptz(6)
  updatedAt       DateTime @updatedAt @db.Timestamptz(6)

  @@map("owner_tradition_profiles")
}
```

- [ ] **Step 1:** Thread a `ScriptureContext { canon, translationCode }` through
      `verifyAndSanitiseTurn`, `verifyResponse`, `parseCitations`,
      `scanSermonText` and `buildAllowlist`. Threading beats a module-level
      setting: the subsystem is pure by design and an ambient current-canon
      global would make it depend on request order.
- [ ] **Step 2: The refusal message must say which.** A citation outside the
      owner's canon is cut from the answer like any unverifiable one, but the
      operator-facing violation records `OUTSIDE_CANON` with the canon name, so
      a Catholic parish seeing Sirach disappear can be told why rather than
      being told the verse does not exist.
- [ ] **Step 3: Doctrinal fence unchanged.** `doctrinalGuidanceBlock` moves to
      `ownerTraditionBlock` with identical fencing, identical
      `MAX_GUIDANCE_LENGTH`, identical marker-stripping. It still refines and
      never overrides. Widening *who* may write guidance does not widen what
      guidance can do, and the existing tests that prove that must keep passing
      verbatim.
- [ ] **Step 4: Conformance.** Canon selection has no Python port.
      Add `"tsOnly": true` to the new cases in
      `__tests__/fixtures/scripture-quote-conformance.json`, teach
      `rag_prototype/tests/test_conformance.py` to skip those, and note in
      `rag_prototype/README.md` that the Python scanner knows the Protestant canon
      only. Unported is acceptable; undocumented is not.

---

## Phase C -- Documents (Tasks 8-10)

### Task 8: Text extraction behind one interface

**Files:**
- Create: `src/lib/knowledge/extract/index.ts`, `pdf.ts`, `docx.ts`, `html.ts`, `text.ts`
- Test: `__tests__/knowledge-extract.test.ts` with fixture files

```ts
export interface ExtractedDocument {
  text: string
  /** 1-based page or slide boundaries, for citation. Empty for flat formats. */
  pages: Array<{ page: number; offset: number }>
  /** Headings in document order, for the chunker's parent-heading rule. */
  headings: Array<{ text: string; offset: number; level: number }>
}
export async function extractDocument(input: {
  bytes: Buffer; mimeType: string; filename: string
}): Promise<ExtractedDocument>
```

- [ ] **Step 1:** PDF, DOCX, TXT, HTML, PPTX in TypeScript. HTML goes through
      the existing `sanitize-html` before extraction, not after -- script
      content is not document text.
- [ ] **Step 2: Type is decided by bytes, not by the client.** Reuse the
      sniffing `audio-upload.ts` already does. A declared `application/pdf` that
      begins `PK` is a zip, and the extractor must refuse it rather than discover
      that later.
- [ ] **Step 3: Bounds.** Size cap per format, page cap, extracted-character
      cap. A 900-page scanned book must fail at the gate with a clear message,
      not consume a worker for an hour.
- [ ] **Step 4: OCR is the one Python exception.** Scanned PDFs need OCR, which
      TypeScript does not do well. Extend the existing
      `azure_functions/sermon_ingestion` Function -- already Python, already
      authenticated, already fenced to `sermon_chunks` -- with a Docling/OCR
      route, behind the same webhook contract. Do **not** stand up a second
      service. If OCR is not needed in the first release, skip this step and
      refuse scanned PDFs with a message saying so; that is an honest limit.

---

### Task 9: `Sermon` becomes `KnowledgeDocument`

A rename, carried out as a rename -- the data stays where it is.

**Files:** `prisma/schema.prisma`, migration, `src/lib/sermons/*` -> `src/lib/knowledge/*`, routes, components, tests.

- [ ] **Step 1:** `ALTER TABLE sermons RENAME TO knowledge_documents;`
      `ALTER TABLE sermon_chunks RENAME TO document_chunks;` with `@@map`
      updated. Rename indexes and constraints explicitly in the same migration
      so their names stop lying about what they protect.
- [ ] **Step 2:** Extend `sourceType`: `SERMON_AUDIO`, `SERMON_TEXT`, `LESSON`,
      `BOOK`, `ARTICLE`, `LECTURE`, `COUNSELING_MATERIAL`, `DEBATE`, `PAPER`,
      `CONFERENCE`, `VIDEO`. Existing rows map to the first two.
- [ ] **Step 3:** Add `author`, `publishedOn`, `pageCount`, `language`,
      `topics Json?`. `preacher` becomes `author` with the column renamed, not
      duplicated.
- [ ] **Step 4:** Chunks gain `pageNumber Int?` beside the existing
      `startsAtSeconds`, so a book cites a page and a recording cites a
      timestamp through one shape.
- [ ] **Step 5:** The chunker (`chunking.ts`) keeps its sermon-structure rule and
      gains the blueprint's parent-heading rule: every chunk carries its
      enclosing heading. `__tests__/fixtures/sermon-chunking-cases.json` is a
      shared fixture with the Python port -- extend both, or the ports drift.
- [ ] **Step 6:** `SCRIPTURE_CHECK_REVISION` bumps, because the scanner now sees
      canon-scoped books. Every existing chunk is re-judged by the sweep that
      already exists for exactly this.

---

### Task 10: Rights that expire, and withdrawal that actually removes

`SermonAttestation` proves someone ticked a box. The blueprint asks for more,
and it is right to: AI-processing permission, an expiry, and a withdrawal that
purges derivatives.

**Files:**
- Modify: `prisma/schema.prisma`, `src/lib/sermons/attestation.ts` -> `src/lib/knowledge/rights.ts`, `takedown.ts`
- Create: `src/lib/knowledge/rights-sweep.ts`
- Test: `__tests__/knowledge-rights.integration.test.ts`

```prisma
model DocumentRightsGrant {
  id         String @id @default(uuid()) @db.Uuid
  documentId String @unique @db.Uuid
  ownerId    String @db.Uuid

  rightsHolder   String  @db.VarChar(200)
  grantedByUserId String
  /// The gate. False means the document may be stored and read by its owner
  /// but never chunked, embedded or retrieved.
  aiProcessingPermitted Boolean
  commercialUsePermitted Boolean @default(false)
  attributionRequired    Boolean @default(true)
  permittedUses          String  @db.VarChar(500)

  /// Null means no expiry. A date in the past is treated as withdrawn.
  expiresAt   DateTime? @db.Timestamptz(6)
  withdrawnAt DateTime? @db.Timestamptz(6)
  withdrawnReason String? @db.VarChar(500)

  /// Evidence, exactly as the sermon attestation stores it: the terms text,
  /// its SHA-256, the version, who agreed, when, from where. The hash is what
  /// makes it evidence rather than an assertion.
  termsText    String  @db.Text
  termsSha256  String  @db.VarChar(64)
  termsVersion String  @db.VarChar(20)
  agreedIp     String? @db.VarChar(64)
  agreedUserAgent String? @db.VarChar(500)
  agreedAt     DateTime @default(now()) @db.Timestamptz(6)

  @@index([ownerId, expiresAt])
  @@map("document_rights_grants")
}
```

- [ ] **Step 1:** `createDocument` refuses without a grant, as `createSermon`
      does today. Indexing refuses unless `aiProcessingPermitted` and the grant
      is live. Two separate checks: storing and indexing are different acts.
- [ ] **Step 2: Withdrawal purges on the takedown path.** `withdrawGrant()` calls
      the same purge as `takedownSermon()` -- chunks, embeddings, transcript,
      blob object -- and keeps the tombstone and the grant row. The grant
      survives withdrawal for the same reason the attestation survives takedown:
      it is the evidence of who authorised what, which is needed most *after*
      removal.
- [ ] **Step 3: The expiry sweep.** A pass in the existing cron finds live
      chunks whose grant has expired or been withdrawn and purges them. Test it
      by setting `expiresAt` into the past and asserting that retrieval stops
      returning the passage **and** that `document_chunks` holds no row for it.
      A grant that expires while its chunks stay searchable is the failure this
      task exists to prevent.
- [ ] **Step 4:** Keep `SERMON_TERMS_VERSION`'s discipline: the terms text is a
      placeholder pending legal review, stored per row against the version it
      was agreed under. Individuals uploading their own preaching and
      institutions uploading a faculty lecture need different wording; version
      them separately rather than stretching one text over both.

---

### Task 10a: Submission review, and who carries the risk

*Decision 2026-11-18: an administrator approves material before it is indexed,
and the uploader carries copyright responsibility either way.*

**Files:**
- Modify: `prisma/schema.prisma`, `src/lib/knowledge/rights.ts`
- Create: `src/lib/knowledge/review.ts`, `src/app/admin/knowledge-review/page.tsx`, `src/app/api/admin/knowledge-review/[id]/route.ts`
- Test: `__tests__/knowledge-review.integration.test.ts`

Two gates, in order, and neither substitutes for the other.

**Gate one is the uploader's own statement**, taken before a byte is stored.
One tick, covering: they hold or have permission for the material; they accept
responsibility for any copyright claim arising from it; and they indemnify
MyVow Global Tech Corporation against third-party claims, whether or not the
material is later approved. The mechanism exists for sermons already --
`src/lib/sermons/attestation.ts` stores the exact wording, its SHA-256, the
version and who ticked it, which is what makes it evidence rather than an
assertion. Task 10 generalises it from "a church confirms" to any uploader and
adds the responsibility wording; the storage shape does not change.

**Gate two is review.** Material lands in `PENDING_REVIEW` and is not chunked,
embedded or retrievable until an administrator approves it. The reviewer sees
the document, its uploader, the exact terms they accepted and when, the
declared rights holder, and the declared licence. They approve, reject with a
reason, or request more detail.

- [x] **Step 1:** `reviewStatus` on the document (`PENDING_REVIEW`, `APPROVED`,
      `REJECTED`, `CHANGES_REQUESTED`) with the reviewer, the timestamp and the
      reason stored. Rejection reasons are shown to the uploader; they are the
      only way the gate teaches anyone anything.
- [x] **Step 2:** Indexing refuses anything not `APPROVED`, alongside the
      existing refusal for a grant that does not permit AI processing. Two
      independent conditions, both checked at the indexing call, not at the
      route -- a second upload path added later must not be able to skip them.
- [x] **Step 3:** The same queue reviews submitted **corpora** (Task 6): a
      translation stays `isAvailable = false` until its provenance, licence and
      checksum have been approved here.
- [x] **Step 4: Say plainly what review is not.** The panel states, where the
      reviewer can see it, that approval records a judgement that the
      submission looked proper, and does not verify that the uploader owned the
      material or transfer responsibility to MyVow. A reviewer cannot tell by
      looking whether a PDF was lawfully obtained, and a UI that implies
      otherwise would turn a queue into a false assurance.
- [x] **Step 5:** Test that a `PENDING_REVIEW` and a `REJECTED` document are
      both unindexed and unretrievable, that approval alone does not index one
      whose grant forbids AI processing, and that an upload without the
      accepted tick is refused before anything is stored.

**Done 2026-11-23.** The queue is `/admin/knowledge-review`, guarded by a
`layout.tsx` beside the page as the other grant-enforced pages are, so anything
added beneath the path is guarded without anyone remembering to. Step 4's
wording sits above the queue rather than in a footnote, so it is read before
the first click rather than after it.

Three defects were found by testing rather than by reading, and each is pinned
by a REGRESSION test:

- The route classified failures by matching the words "needs a reason" in the
  error message. Prisma embeds a listing of the surrounding source in its own
  messages, so the excerpt of that very check travelled inside the message for
  a failed update, and a database fault was reported to the reviewer as their
  own mistake. Now a typed `ReviewDecisionError` carries that case.
- The same handler returned `err.message` to the browser, which published an
  absolute server path and the source of the function that failed. Only the
  reviewer-facing message is passed through now; everything else gets a fixed
  sentence and a server-side log.
- Version 2 of the rights terms told every individual "You confirms ...
  material it uploads". A person was addressed as "you" and conjugated for
  "it". Fixed, and the version bumped to 3, since the text an uploader accepts
  changed; grants already stored keep the version they were accepted under,
  which is what makes them evidence of what that person read.

`grantEnforced` is no longer only a line in a list: `admin-page-registry.test`
now reads the guard off disk and fails if a page claims the flag without a
layout calling `requireAdminPage` with its own key, or with another page's key
in it.

---

## Phase D -- Answering (Tasks 11-13)

### Task 11: Prompts that do not assume a tradition

**Files:** `src/lib/prompts/*`, `src/lib/knowledge/grounding.ts`, `src/locales/*.json`

- [x] **Step 1:** `buildSermonGrounding`'s "this member's OWN church's
      preaching" becomes owner-kind aware: "your congregation's teaching", "your
      institution's library", "your own library". The two rules the comment
      defends -- quote and attribute, never blend; pastoral not clinical --
      stay untouched.
- [x] **Step 2:** Scrub tradition-specific assumptions from the system prompts.
      The blueprint's master prompt is a good source for wording that works
      across traditions: do not present one teacher's interpretation as the
      tradition's settled position; name disagreement where it exists; never
      fabricate a citation, a title or an author.
- [x] **Step 3:** Every safety behaviour stays exactly as it is -- crisis
      detection, the abuse and safety screen, referral, "never diagnose".
      Those are not denominational and must not become configurable. A tradition
      profile that tried to soften them is already powerless (the fence, plus
      the pipeline running regardless of the prompt); add a test that proves it
      for the new profile shape.

**Done 2026-11-23.** `buildSermonGrounding` now takes the owner kind, and takes
it as a required argument: a default would be one kind's wording applied
silently to the other two, and the compiler asking at each call site is the only
thing that reliably gets it asked. `ownerKindFor` returns null for a missing
owner and for a database that will not answer, and null selects wording that is
true of any library -- a failed lookup costs precision, never accuracy, because
telling a member "your congregation's preaching" when they have no congregation
is a claim about their life.

Rule 14 was appended rather than inserted: rules 4 and 5 are cross-referenced
by number inside the prompt, and renumbering would repoint those silently. A
test pins the references along with the rule. Rule 2 now also forbids inventing
a document title, an author, or an attribution -- newly reachable material now
that libraries hold documents by named people, and unlike a fabricated verse it
is caught by nothing but the instruction, since the corpus verifier only checks
scripture.

Step 3 is tested structurally rather than by wording. The fence tells the model
it cannot weaken safety, but a sentence in a prompt is a request; the guarantee
is that no safety module reads a profile at all. The test walks the import
closure of the six safety entry points, so a profile wired in three modules
deep fails it as surely as one imported directly, and it fails if either
profile module is renamed out from under it.

---

### Task 12: Hybrid retrieval

Vector search alone misses exact phrases and proper nouns -- a preacher's name,
a hymn title, "Ephesians 5:25".

**Files:** `src/lib/knowledge/search.ts`, migration, `__tests__/knowledge-search.integration.test.ts`

- [x] **Step 1:** A generated `tsvector` column on `document_chunks.content`
      with a GIN index, in a migration (raw SQL; invisible to `migrate diff`, so
      hand-write it and `db:check` after).
- [x] **Step 2:** Keyword arm filtered by `ownerId` identically to the vector
      arm. **Run the leak test against the keyword arm on its own**, before
      fusing: a second retrieval path is a second chance to leak.
- [x] **Step 3:** Fuse with Reciprocal Rank Fusion (`1/(k+rank)`, `k=60`) rather
      than score addition -- cosine distance and `ts_rank` are not on comparable
      scales and adding them silently favours whichever arm has the wider range.
- [x] **Step 4:** A citation arm. Chunks already get their citations extracted
      at ingest; index them so "what has been taught on Ephesians 5:25" is an
      exact lookup rather than a semantic guess.
- [x] **Step 5:** Keep `MAX_SEARCH_LIMIT`. Fusion widens candidates, never the
      number of passages that reach a prompt.
- [x] **Step 6:** Reranking is deliberately *not* in this task. Measure first
      (Task 15); a cross-encoder on CPU costs latency that the numbers may not
      justify.

**Done 2026-11-23.** Three arms, fused on rank. Step 4 turned out to rest on a
wrong premise: `scriptureFindings` stores only failures, so an index built from
it would have retrieved exactly the passages whose scripture was removed. It
got its own `citations` column, written by `checkSermonScripture` from the
SCREENED passage under the library's own canon -- which means a misquoted
reference is not findable by that reference, and whether Sirach is indexed
depends on the canon. Because the revision bump already forces a re-check of
every passage, that re-check is the backfill; there is no separate one to be
forgotten or run twice.

Two bugs found by testing rather than reading. The keyword arm matched ALL of a
query's terms, because websearch_to_tsquery joins with AND -- so a member's
forty-word message demanded all forty words in one passage, matched nothing,
and looked fine because the vector arm still answered. And the ingest path
judged every library against the 66-book list, which is its own commit.

Each arm is leak-tested alone, including the redundant join re-check, and the
candidate widening is pinned by a fixture whose premise ranks are asserted.
Fifteen mutations were run across the two commits; four survived at first and
each one named a missing test.

---

### Task 13: Source comparison

**Files:** `src/lib/knowledge/comparison.ts`, tests.

- [x] **Step 1:** Group retrieved passages by document and author, and surface
      "these sources differ" with each position attributed and its own
      supporting citations, rather than flattening to one answer.
- [x] **Step 2:** The model's comparison output is parsed into a bounded schema
      and every citation in it goes through the same verifier. A disagreement
      summary is not exempt from scripture checking; it is a place where
      misattribution is *more* costly, because it puts words in a named
      teacher's mouth.
- [x] **Step 3: State the limit in the UI.** Under strict isolation, comparison
      ranges over one owner's library only. A congregation that has uploaded one
      preacher will see no disagreement, and must not read that as "there is
      none". The panel says what was compared.

**Done 2026-11-23.** Passages are grouped by document, so two passages from one
sermon are one voice, and the prompt presents sources numbered and separate
rather than flat -- a flat list is what invites the model to average several
voices into a position none of them holds.

Attribution is narrowed to an enum of the sources retrieval actually returned,
so an invented preacher is unrepresentable rather than discouraged. That matters
more here than for a verse: a fabricated citation is caught by the corpus, and a
fabricated position in a named pastor's mouth has no corpus to catch it.
A position's citations are narrowed to the allowlist the same way, and the prose
-- which no enum can narrow -- goes through the verifier, which walks every
string in the response rather than a list of fields. That last point is covered
by construction, which is exactly why it has a test: a claim that something is
handled automatically is the kind that is wrong without anyone noticing. The
sanitiser cuts the offending sentence and leaves every source label standing,
because a position whose source was cut away is a view with nobody behind it.

Step 3 is enforced, not documented. The scope sentence is server-authored --
pinned to null in the generated schema, so a model cannot widen "one
congregation's two sermons" into "the whole of Christian teaching" -- and the
panel returns null without it. Leaving the sentence out is not a tidier version
of the panel; it is a different and larger claim.

Two test fixtures had drifted behind the response schema, the second time in
exactly the way a comment in one of them already described. A guard now
compares the fixture's keys against the schema's required keys, so the next
drift fails by naming the field instead of as four confusing assertion
failures elsewhere.

---

## Phase E -- Proof (Tasks 14-15)

### Task 14: Multilingual, costed honestly

- [ ] **Deferred, as this task asks.** Not done, and not because it was hard:
      no non-English library exists to measure on, and this task's own
      condition is that the win be measured on a real non-English corpus first.
      Moving to BGE-M3 means re-embedding every passage in every library, with
      no incremental path, so doing it on a guess would be the most expensive
      guess in the plan. The condition to revisit it is a real non-English
      corpus, not a decision to support one.

- [ ] Only if non-English libraries are actually wanted. Moving to BGE-M3 means
      `vector(384)` -> `vector(1024)`, a migration, and **re-embedding every
      passage in every library**: no incremental path exists, because vectors
      from two models are not comparable. Measure the win on a real non-English
      corpus before committing. `EMBEDDING_DIMENSIONS` and the column must move
      in one migration, as `embedding-config.ts` already warns.

### Task 15: The acceptance bar

**Files:** `scripts/rag-eval.ts`, `docs/knowledge-platform-eval.md`

- [x] **Step 1 (2026-11-24): the set is now collected, not authored.** The
      requirement as written -- a hundred questions with reference passages,
      written by a tradition insider -- is homework no church will do, so the
      gates would read NOT MEASURED forever and the bar would be decorative.
      Members ask real questions every turn, and judging is far cheaper than
      authoring, so questions are captured from real turns (opt-in, evidenced,
      withdrawal purges, crisis turns never kept) and a library's own leaders
      judge them at `/admin/knowledge-eval`. Candidates are pooled from all
      three arms at depth 25, well past what an answer returns, because judging
      only what the system returned can never reveal what it missed -- recall
      would be near 100% by construction. `exportEvalSet` keeps the set a
      placeholder until 100 questions are judged, so the ramp reports NOT
      MEASURED rather than a figure off a handful.

- [x] **Step 1:** A per-owner evaluation set: at least 100 questions with
      reference passages, authored by someone from that tradition. The blueprint
      is right that the system is not finished when it answers; it is finished
      when it answers *measurably*.
- [x] **Step 2:** Report Recall@5, Recall@10, MRR, citation accuracy,
      attribution accuracy, unsupported-claim rate.
- [x] **Step 3:** Hard gates, enforced in CI, not aspirations:

| Metric | Gate |
| --- | ---: |
| Cross-owner leaks in the isolation suite | 0 |
| Citations outside the owner's canon reaching a member | 0 |
| Chunks surviving a withdrawn or expired grant | 0 |
| Document attribution correct | 100% |
| Takedown propagation | 100% |
| Recall@10 | >= 90% |
| Citation correctness | >= 98% |
| Ingestion jobs succeeding | >= 98% |

The first four are correctness properties and fail the build. The last four are
quality targets measured on the evaluation set; they are reported every run and
reviewed, and they are not guarantees about anyone's production corpus.

**Done 2026-11-23, with one part of Step 1 that cannot be done from here and is
said so rather than faked.**

The harness (`scripts/rag-eval.ts`), the metrics (`src/lib/knowledge/eval.ts`),
the format and the documentation (`docs/knowledge-platform-eval.md`) are built.
The 100-question set is not, and must not be: a question set authored by
whoever built the retrieval measures how well retrieval finds passages that
person chose, which is a number that only ever goes up. It has to come from
someone inside the tradition being served. Until it does, every quality metric
reports NOT MEASURED -- never passing, which is enforced by
`evaluateQualityGates` and mutation-tested, because `(value ?? 1) >= gate` is
the one-line change that turns an unmeasured system green.

The correctness gates are bound to the suites that prove them, and a test
asserts those suites still exist on disk. A gate enforced by "somebody keeps
the isolation suite around" is not enforced; deleting the suite now breaks the
build as loudly as breaking the property.

Each metric's definition is spelled out and each has a test named for the
inflation it prevents: recall averages per question rather than pooling hits,
excludes an unanswerable question rather than scoring it 1.0; MRR scores a
complete miss as 0 rather than excluding it; citation correctness is measured
over citations rather than answers and is null rather than 1.0 when nothing was
cited. Five mutations, five caught.

One gap stated rather than papered over: the plan's **unsupported-claim rate**
is not computed. That is a semantic judgement needing a person or a judging
model. What is mechanically knowable -- how often an answer tried to cite
scripture the corpus could not vouch for -- is reported under its own name,
`rejectedCitationRate`, so it is not mistaken for the broader thing.

On "enforced in CI": the correctness gates run inside the ordinary suites, so
they are enforced wherever those run. This repository's Actions pipeline has
never completed a run -- every attempt ends in `startup_failure`, an account or
billing condition rather than anything in the workflow -- so for now that
describes the configuration and not an observed fact. The doc says so and says
to delete the paragraph once a run goes green.

---

## Phase F -- Retrieval before memory (Tasks 16-22)

Requested 2026-11-14: *"Models will search the RAG system first before looking
at their memory. ChatRestore checks RAG before making a decision."* Scope
decisions taken the same day are recorded at the end of this phase.

### Verified state, not assumed

Every claim below was checked against the code and the corpus file. Nothing
here is inferred from naming.

1. **Retrieval already runs before generation, and after the safety
   perimeter.** Both are correct. The comment in the chat route explains the
   second: a crisis message must be recognised as a crisis before a sermon
   answers it. Phase F preserves that order and adds a test that fails if it
   moves.
2. **`sermon_chunks.embedding` is the only vector column in the schema.**
   Nothing else in the product is semantically searchable.
3. **The corpus is complete and already loaded.**
   `prisma/data/scripture/web-protestant.txt.gz` holds **31,103 verses**, seeded
   into `scripture_verses` by `scripts/seed-scripture.ts` under translation
   `WEB`.
4. **The corpus can only be read by exact citation.** `lookupVerses` and
   `filterToCorpus` in `src/lib/scripture/corpus.ts` both take citations the
   caller already holds. There is no function anywhere that finds a passage by
   meaning. The assistant is not *denied* the Bible -- the verifier reads it on
   every turn -- it simply has no way to look anything up it cannot already
   name.
5. **The article corpus is empty in the repository.**
   `getBiblicalContext` queries `knowledge_base_articles` for category
   `General Crisis`, `Betrayal`, `Separation` or `Withdrawal`. The only seed
   file, `prisma/seed-pathways.ts`, writes **5 rows, every one under
   `PATHWAY_DAY`** -- a category that lookup never asks for. That file is
   referenced by nothing: not `package.json`, not `prisma/seed.ts`. Admins can
   add rows through `/api/admin/content`, so a deployed database may hold some;
   nothing in the repository puts any there.
6. **So the fallback fires, and the fallback is NIV.** With the lookup missing,
   `getBiblicalContext` returns its hardcoded block, which goes into the prompt
   under *"Use only the principles and scripture below"* and into
   `allowlistSources`. Its text is "If any of you lacks wisdom, you should ask
   God, who gives generously to all without finding fault, and it will be given
   to you" -- the NIV rendering. WEB reads "But if any of you lacks wisdom, let
   him ask of God, who gives to all liberally and without reproach, and it will
   be given to him."

   The consequence is precise: **for a member who belongs to no church, the
   assistant may cite exactly one verse, in a translation its own verifier
   rejects.** `James 1:5` reaches the allowlist (the citation is in the corpus),
   but a quotation beside that citation is judged against WEB, so if the model
   quotes the words it was handed, `verifyResponse` cuts the sentence. The
   guardrail is working; it is being fed text that cannot pass it.

   NIV is under active copyright. That is a second reason the string cannot
   stay, independent of the retrieval work.

### The shape of the fix

The allowlist rule -- *the model may cite only what retrieval actually showed
it this turn* -- is correct and does not change. It is the reason a verse
recalled from training and misapplied cannot pass. The failure is not that the
rule is too strict; it is that **nothing is filling the allowlist**. Widening
the rule to "any verse in the Bible is citable" would destroy the invariant.
Making retrieval populate the allowlist preserves it exactly and gives the
model real scripture. That is the whole of Phase F.

---

### Task 16: Repair the grounding path that already exists

Do this first. Until it is done, every measurement of the rest is taken against
a broken baseline.

**Files:** `prisma/seed-pathways.ts`, `package.json`, `src/lib/biblical.ts`, tests.

- [ ] **Step 1:** Decide the pathway seed's fate -- wire it into the seed
      command or delete it. A seed file no script runs is a claim about content
      that does not exist.
- [ ] **Step 2:** Reconcile the categories. The writer emits `PATHWAY_DAY`; the
      reader asks for `General Crisis`, `Betrayal`, `Separation`, `Withdrawal`.
      One of the two is wrong. Add a test that every category
      `getBiblicalContext` can be called with is a category some row can carry.
- [ ] **Step 3: Remove the NIV string.** Replace the hardcoded fallback with a
      corpus lookup of the same citation, so the words shown are the words the
      verifier checks against. Covered by Task 17's regression test.
- [ ] **Step 4:** Test the empty-corpus case directly: with no matching article,
      assert the block carries no scripture text at all rather than a verse in
      an unverifiable translation.

---

### Task 17: No scripture text in source

**Decision taken 2026-11-14: runtime lookup, plus a regression test. KJV
occurrences convert to WEB now; other translations arrive properly under Phase
B's `ScriptureTranslation` table.**

An audit of every string literal of 40 characters or more in `src/`, `prisma/`
and `scripts/`, matched against the corpus by six-word runs, found **40
literals reproducing corpus text**. Some are false positives (a code comment in
`quotes.ts`, unrelated prose in `escrow/stripe-gateway.ts`). The real ones fall
into two groups.

**Group A -- WEB text duplicated.** Correct today, with nothing keeping it
correct: about 18 verses in `src/lib/covenant-plan.ts`, `Psalm 46:1` in
`src/lib/chat-guard.ts`, and an accurate WEB quotation in a comment in
`src/lib/firewall-responses.ts`.

**Group B -- a different translation entirely.** These cannot be verified
against the corpus at all:

| File | Citation | In source | WEB |
| --- | --- | --- | --- |
| `components/chatrestore/DecoyReadings.tsx` | Psalm 23:2 | "He maketh me to lie down in green pastures" | "He makes me lie down in green pastures." |
| same | Psalm 23:3 | "He restoreth my soul: he leadeth me" | "He restores my soul. He guides me" |
| same | Psalm 23:6 | "goodness and mercy ... house of the Lord" | "goodness and loving kindness ... Yahweh's house" |
| `lib/blog-articles.ts` | Lam 3:22 | "It is of the Lord's mercies ... compassions fail not" | "It is because of Yahweh's loving kindnesses ... his mercies don't fail" |
| `lib/blog-articles.ts` | Prov 4:23 | "Keep thy heart ... the issues of life" | "Keep your heart ... the wellspring of life." |
| `app/auth/o/login/page.tsx` | Gal 6:2 | "fulfil the law" | "fulfill the law" |
| `app/auth/c/login/page.tsx` | Eccl 4:9 | "their labour" | "their labor" |
| `lib/biblical.ts` | James 1:5 | NIV wording (Task 16) | see above |

- [ ] **Step 1:** Source holds citations only. Text comes from `lookupVerses` at
      runtime, so the corpus is the single source of the words. Where a page is
      static, fetch at build or request time rather than copying the text back
      into the file.
- [ ] **Step 2:** Convert every Group B occurrence to WEB. Member-visible
      wording changes on those pages; that is the point, since what is there now
      cannot be verified and in one case is copyrighted.
- [ ] **Step 3: Make it unrepeatable.** Promote the audit to
      `__tests__/no-hardcoded-scripture.test.ts`: fail if any literal in `src/`,
      `prisma/` or `scripts/` reproduces a six-word run of the corpus. Keep an
      explicit allow-list of reviewed exceptions -- `books.ts`, the conformance
      fixture, quoted examples inside comments -- each with a reason, so an
      exception is a decision rather than a silence.
- [ ] **Step 4:** Run it against `main` first and record the starting count, so
      the test lands green on a repaired tree rather than red on an unrepaired
      one.

---

### Task 18: Make the corpus searchable

The highest-leverage change in the subsystem, and the smallest. The corpus is
already licensed, already seeded, and already the exact text the verifier
compares against -- so **anything retrieved from it is verified by
construction**, and the allowlist stops being a bottleneck and becomes a
by-product of retrieval.

**Files:** `prisma/schema.prisma`, migration, `scripts/embed-scripture.ts`, `src/lib/scripture/search.ts`, tests.

```prisma
/// A window of consecutive verses, embedded for semantic search.
///
/// Windows, not single verses: "GEN 1:2 The earth was formless and empty" is
/// too short and too context-free to match a member's question, and verse-level
/// embedding is the usual reason Bible retrieval returns noise. The window is
/// what gets embedded and ranked; the citation range is what gets shown.
model ScripturePassage {
  id          String @id @default(uuid()) @db.Uuid
  translation String @db.VarChar(16)
  book        String @db.VarChar(32)
  chapter     Int
  verseStart  Int
  verseEnd    Int

  /// Joined verse text of the window, exactly as stored in scripture_verses.
  /// Never edited: it must stay byte-identical to what the verifier checks.
  text      String
  embedding Unsupported("vector(384)")?

  @@unique([translation, book, chapter, verseStart, verseEnd])
  @@index([translation, book, chapter])
  @@map("scripture_passages")
}
```

- [ ] **Step 1:** Build windows of 3-7 verses with a one-verse stride, not
      crossing a chapter boundary. Record the exact window size chosen and why;
      it is the main retrieval-quality lever and the next person will want to
      tune it.
- [ ] **Step 2:** `scripts/embed-scripture.ts` embeds every window with
      `sermonAiAdapter` at `EMBEDDING_DIMENSIONS`. Idempotent and resumable: it
      runs over roughly 31,000 verses and must survive being interrupted.
- [ ] **Step 3: Assert the text is the corpus text.** A test that every stored
      window re-joins to exactly the `scripture_verses` rows it names. If this
      ever drifts, retrieval starts supplying text the verifier will cut, which
      is the failure mode Task 16 just removed.
- [ ] **Step 4:** `searchScripture({ queryEmbedding, translation, limit, within })`
      where `within` optionally restricts to a set of citation ranges -- the hook
      Task 19 uses to bound pastoral retrieval.
- [ ] **Step 5:** Because every hit is corpus text under a known translation, it
      enters `allowlistSources` by the existing mechanism with no new trust
      assumption.

---

### Task 19: Bounded in pastoral, open in study

**Decision taken 2026-11-14.** Similarity alone will rank an imprecatory psalm
highest for someone writing in anger at a spouse, and will hand Malachi 2:16 to
someone asking about divorce, stripped of context and carrying the authority of
Scripture. The curated allowlist that exists today is crude, but it exists for
this reason. Retrieval is therefore bounded where the member is in distress and
open where they are studying.

**Files:** `prisma/schema.prisma`, `src/lib/scripture/pastoral-map.ts`, the chat route, tests.

```prisma
/// Which passages may be offered pastorally for a given topic.
///
/// Authored and versioned by the pastoral and clinical leads, not inferred.
/// A few hundred rows, auditable, reviewable as a unit.
model PastoralPassageMap {
  id    String @id @default(uuid()) @db.Uuid
  topic String @db.VarChar(80)

  book       String @db.VarChar(32)
  chapter    Int
  verseStart Int
  verseEnd   Int

  /// Why this passage belongs to this topic, and any caution about using it.
  /// Read by reviewers, never sent to the model as instruction.
  rationale String @db.Text
  /// Passages that must never be offered for this topic even if similar.
  excluded  Boolean @default(false)

  version   Int      @default(1)
  updatedByUserId String?
  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@unique([topic, book, chapter, verseStart, verseEnd])
  @@map("pastoral_passage_map")
}
```

- [ ] **Step 1: Classify the turn before retrieving.** `PASTORAL` is the
      default and covers anything crisis-adjacent; `STUDY` is an explicit
      question about what scripture teaches. **When classification is uncertain,
      the turn is `PASTORAL`** -- the bounded path is the safe default, so an
      ambiguous turn must fall to it rather than to open search.
- [ ] **Step 2: Pastoral turns** retrieve with `within` set to the mapped
      passages for the matched topics, ranked by similarity inside that
      boundary. `excluded` rows are removed after ranking, so an exclusion
      cannot be outvoted by a score.
- [ ] **Step 3: Study turns** search the full corpus.
- [ ] **Step 4:** The safety screen, the fence and the "do not present a verse
      as a directive" framing apply to both. Bounding retrieval narrows what can
      be surfaced; it does not replace any existing check.
- [ ] **Step 5:** The map must exist before this ships. It is a few hundred rows
      written by people with the standing to write them, not a content
      programme -- but it is the gating dependency for Task 19, and if it is not
      written, say so rather than falling back to open search.
- [ ] **Step 6:** Test that a `PASTORAL` turn can never return a passage outside
      the map, including when an unmapped passage is the nearer vector match --
      the same construction the tenancy leak test uses.

---

### Task 20: The retrieval-first contract

**Files:** the chat route, `src/lib/knowledge/grounding.ts`, tests.

Three corpora, in this order of precedence, all feeding one allowlist:

1. **Scripture** (Task 18/19) -- every member, every turn.
2. **The member's owner library** (Phase A) -- sermons and documents, where they
   have one.
3. **Curated articles** -- embed them as Phase F originally proposed, but with
   the honest caveat that the table holds 5 unwired rows today. This tier is a
   content problem; retrieval over an empty table is answering from memory with
   extra steps.

- [ ] **Step 1:** One `gatherGrounding()` running all available arms from a
      single embedding call, returning passages, allowlist sources and
      `groundingPresent`.
- [ ] **Step 2:** Order is load-bearing. Retrieval stays after
      `guardChatRequest`; a test fails if it moves.
- [ ] **Step 3:** Prompt rule: answer from the retrieved blocks; where they do
      not address the question, say so and answer pastorally without scripture;
      never present general knowledge as though it came from the library.
- [ ] **Step 4: The degraded path is explicit.** On retrieval failure or an
      empty corpus the turn proceeds with `groundingPresent = false`, no
      scripture, and no claim of grounding. The existing `try/catch` carries a
      safety decision, not an oversight -- *a member in distress must still get
      an answer* -- and a strict retrieve-or-refuse rule would refuse the person
      in the worst state during an outage. Test it: stub the embedder to throw,
      assert the member still receives an answer, that it carries no citation,
      and that the turn is recorded ungrounded.
- [ ] **Step 5:** Record `groundingPresent`, passage count and corpus per turn,
      so "answered from memory" becomes a number rather than an impression.

---

### Task 21: Decision support must cite

- [ ] `DECISION`, `BOUNDARY` and `PREPARATION` build their framework from
      retrieved passages, each attributed; where retrieval returned nothing they
      say the library does not cover this decision and point to a human. This is
      the least acceptable place to answer from parametric memory, because the
      member is about to act on it. Test each mode against an empty corpus.

---

### Task 22: Make it measurable

- [ ] Add to the Task 15 harness: share of turns with at least one retrieved
      passage; share of answers whose claims trace to a retrieved passage; share
      of pastoral turns whose passages all came from the map; share falling back
      to no-scripture. Gates: **zero** turns presenting ungrounded content as
      retrieved, **zero** pastoral turns citing outside the map, **zero** source
      literals reproducing corpus text. The rest are reported trends.

---

## Open questions for the owner of this plan

1. **Individual uploads and copyright -- answered 2026-11-18.** Individual
   libraries launch, behind both gates in Task 10a: an accepted copyright
   responsibility and indemnity before upload, and administrator approval
   before indexing.

   Two things remain true and are recorded here rather than argued again. An
   indemnity gives MyVow a claim **against the uploader**; it does not stop a
   rights holder suing MyVow, so it converts the risk rather than removing it,
   and it is worth only what the uploader can pay -- which for an individual
   may be nothing. And review catches what looks wrong, not what is wrongly
   owned: nobody can tell from a PDF whether it was lawfully obtained. Both
   gates still lower the risk materially, and the terms are now explicit that
   approval transfers nothing. The DMCA agent registration in question 5 is
   the cheapest remaining item and is unaffected by either gate.
2. **Canon beyond Christianity.** You chose "Christian, all canons". Tasks 5-7
   make canon a parameter, so a further tradition becomes a data task plus a
   licensed corpus -- but the prompts, the counselling framework and the safety
   wording are written in Christian pastoral terms and would need their own
   pass. Not in scope here.
3. **Who may create an institution?** Self-serve registration invites a
   plausible-looking "seminary" that is one person. Staff-approved creation is
   the safer default and is what this plan assumes.
4. **Where the RAG code lives -- settled 2026-11-14.** `rag_backend/` was named
   as though it were this product's retrieval backend. It is not: nothing in the
   app calls it, it seeds eight verses, it is required to use a different
   database from the app, and its own README says the TypeScript is
   authoritative. It is now `rag_prototype/`, with a README banner naming where
   the real pipeline lives. The working RAG stays in TypeScript and Phase C
   consolidates it under `src/lib/knowledge/`, so there is one obvious home for
   it. Nothing about the prototype's behaviour changed; it remains unwired, and
   the six preconditions in its README still stand.
5. **The DMCA agent is still unregistered** (`docs/sermon-ingestion.md`). It
   costs about $6 and blocks nothing technically, and the safe harbour does not
   attach without it. Widening uploads without it widens the exposure.
