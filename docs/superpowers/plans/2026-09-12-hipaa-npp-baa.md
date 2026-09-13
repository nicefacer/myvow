# Scoped HIPAA Notice of Privacy Practices + BAA Click-Through Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the clinical lane a Notice of Privacy Practices the member acknowledges before their first therapist session, and give every business associate a click-through BAA whose text, hash and signer are recorded -- so `ClinicalExtension.baaSignedAt` stops being a bare timestamp nobody can substantiate.

**Architecture:** The consent ledger (`DisclosureDocument` + `EngagementConsent`) already does versioning, hash sealing, append-only enforcement and subjectId keying correctly. Nothing here replaces it. We widen it with a `kind` discriminator so one sealed ledger can hold the engagement disclosure, the NPP and the BAA text, and we add one new identity-bearing table for the BAA because its signer is a named business associate, not a pseudonymous subject. Two gates then read from it: a member cannot open a `CLINICAL_THERAPIST` session without a current NPP acknowledgement, and a clinical counselor cannot be matched without a current signed BAA.

**Tech Stack:** Next.js App Router, Prisma 5, PostgreSQL (Docker `myvow-pg`, localhost:5433), Zod 3, Jest 29 (`maxWorkers: 1`, serial).

## Global Constraints

- **The NPP is scoped to the clinical lane only.** Its text must say, in terms a reader cannot miss, that it covers licensed-therapist sessions and nothing else -- ChatRestore (the AI companion), pastoral coaching, courses, community and the marketplace are outside it and governed by the general privacy policy. Widening the NPP to the whole platform would pull every non-clinical surface into HIPAA. This is the entire point of the slice.
- **Never edit a sealed document body.** Revising means a new version constant plus a new seed row. A consent points at the hash of what the person actually read.
- **Migrations: follow `docs/schema-changes.md`, section "When `migrate dev` will not run".** `prisma migrate dev` refuses to run non-interactively, so create the scratch shadow database first; there is no `SHADOW_DATABASE_URL` in any env file and you must build the two URLs yourself. `$ADMIN_URL` is `DATABASE_URL` with the database name replaced by `postgres`; `$SHADOW_URL` is the same with `myvow_shadow`. Always `--from-migrations`, never `--from-schema-datasource` (it sweeps in live drift, including `User.subjectId`). Strip the `DROP INDEX "sermon_chunks_embedding_idx"` line every diff emits before saving -- it is a pgvector index invisible to `schema.prisma`.
- **`npx prisma generate` fails with `EPERM` on Windows while a dev server is running** -- it holds `query_engine-windows.dll.node`. The user has one on port 3001. If generate fails that way, say so in your report rather than killing their server.
- **Every new model must be classified** in `src/lib/residency/classification.ts` or `__tests__/residency-classification.test.ts` fails.
- **Postgres is on port 5433**, not 5432. Docker Desktop lives at `%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe`; start it with PowerShell `Start-Process` if `docker ps` fails.
- **Integration suites** need `@jest-environment node`, repoint-then-require of the test database, and a trailing `export {}`.
- **Plain ASCII in every source file.** Non-ASCII is silently transliterated in this repository; write `\uXXXX` escapes where a typographic character is genuinely wanted.
- Commit messages end with `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.

---

### Task 1: Give a sealed disclosure a kind

One ledger, three sorts of document. Without a discriminator, seeding the NPP for `CLINICAL_THERAPIST` would collide with the engagement disclosure on `@@unique([providerType, version])` and `activeDisclosureFor` would return whichever sorted higher -- binding a member to the wrong text.

**Files:**
- Modify: `prisma/schema.prisma` (add `enum DisclosureKind`; `DisclosureDocument`; `EngagementConsent`)
- Create: `prisma/migrations/20260913000000_disclosure_kinds/migration.sql`
- Modify: `src/lib/consent.ts:22-38` (`activeDisclosureFor`)
- Modify: `scripts/seed-disclosures.ts`
- Test: `__tests__/consent.test.ts`, `__tests__/disclosure-kinds.integration.test.ts`

**Interfaces:**
- Produces: `DisclosureKind` enum (`'ENGAGEMENT' | 'NOTICE_OF_PRIVACY_PRACTICES' | 'BUSINESS_ASSOCIATE_AGREEMENT'`); `activeDisclosureFor(providerType: ProviderType, kind?: DisclosureKind): Promise<DisclosureDocument>` -- `kind` defaults to `'ENGAGEMENT'` so every existing caller keeps its current behaviour.

- [ ] **Step 1: Write the failing unit test**

Append to `__tests__/consent.test.ts` (add `activeDisclosureFor` to the existing import from `@/lib/consent` if it is not already there):

```ts
describe('activeDisclosureFor kinds', () => {
  it('defaults to the engagement disclosure', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({ id: 'd1' })
    await activeDisclosureFor('CLINICAL_THERAPIST')
    const where = (prisma.disclosureDocument.findFirst as jest.Mock).mock.calls[0][0].where
    expect(where.kind).toBe('ENGAGEMENT')
  })

  it('asks for the kind it was given', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({ id: 'd2' })
    await activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')
    const where = (prisma.disclosureDocument.findFirst as jest.Mock).mock.calls[0][0].where
    expect(where.kind).toBe('NOTICE_OF_PRIVACY_PRACTICES')
  })

  it('names the kind when nothing is seeded, so the operator knows what to seed', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)
    await expect(
      activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')
    ).rejects.toThrow(/NOTICE_OF_PRIVACY_PRACTICES/)
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest __tests__/consent.test.ts -t "activeDisclosureFor kinds"`
Expected: FAIL -- `where.kind` is `undefined`.

- [ ] **Step 3: Change the schema**

In `prisma/schema.prisma`, directly above `model DisclosureDocument`:

```prisma
/// What a sealed document *is*. One ledger holds three sorts: the engagement
/// disclosure a member reads before meeting a provider, the Notice of Privacy
/// Practices the clinical lane owes under 45 CFR 164.520, and the business
/// associate agreement a provider signs. Without this, seeding an NPP for
/// CLINICAL_THERAPIST collides with the engagement disclosure on version and
/// activeDisclosureFor returns whichever sorts higher.
enum DisclosureKind {
  ENGAGEMENT
  NOTICE_OF_PRIVACY_PRACTICES
  BUSINESS_ASSOCIATE_AGREEMENT
}
```

In `model DisclosureDocument`, add the field and replace the two index lines:

```prisma
  kind         DisclosureKind @default(ENGAGEMENT)
```

```prisma
  @@unique([providerType, kind, version])
  @@index([providerType, kind, retiredAt])
```

In `model EngagementConsent`, beside `providerTypeAtConsent`:

```prisma
  /// Snapshot of what sort of document this acknowledged. Denormalised for the
  /// same reason as the hash: the evidentiary chain must not depend on another
  /// row staying unchanged.
  disclosureKind DisclosureKind @default(ENGAGEMENT)
```

- [ ] **Step 4: Write the migration by hand**

The diff tool will not get the CHECK constraint right, so write this file yourself at `prisma/migrations/20260913000000_disclosure_kinds/migration.sql`:

```sql
CREATE TYPE "DisclosureKind" AS ENUM ('ENGAGEMENT', 'NOTICE_OF_PRIVACY_PRACTICES', 'BUSINESS_ASSOCIATE_AGREEMENT');

ALTER TABLE "disclosure_documents" ADD COLUMN "kind" "DisclosureKind" NOT NULL DEFAULT 'ENGAGEMENT';
ALTER TABLE "engagement_consents" ADD COLUMN "disclosureKind" "DisclosureKind" NOT NULL DEFAULT 'ENGAGEMENT';

DROP INDEX "disclosure_documents_providerType_version_key";
CREATE UNIQUE INDEX "disclosure_documents_providerType_kind_version_key"
  ON "disclosure_documents"("providerType", "kind", "version");

DROP INDEX "disclosure_documents_providerType_retiredAt_idx";
CREATE INDEX "disclosure_documents_providerType_kind_retiredAt_idx"
  ON "disclosure_documents"("providerType", "kind", "retiredAt");

-- The old constraint keyed the counselor requirement on provider type alone:
-- AI_COMPANION may have no counselor, the two human types must. An NPP
-- acknowledgement is CLINICAL_THERAPIST with no counselor -- it is the member
-- reading a notice, not entering an engagement -- so under the old rule it
-- could not be written at all. Key the requirement on the kind instead, and
-- keep the old rule intact for the engagements it was written for.
ALTER TABLE "engagement_consents"
  DROP CONSTRAINT "engagement_consents_counselor_matches_provider_type";

ALTER TABLE "engagement_consents"
  ADD CONSTRAINT "engagement_consents_counselor_matches_provider_type"
  CHECK (
    ("disclosureKind" <> 'ENGAGEMENT' AND "counselorId" IS NULL)
    OR ("disclosureKind" = 'ENGAGEMENT' AND "providerTypeAtConsent" = 'AI_COMPANION' AND "counselorId" IS NULL)
    OR ("disclosureKind" = 'ENGAGEMENT' AND "providerTypeAtConsent" <> 'AI_COMPANION' AND "counselorId" IS NOT NULL)
  );

-- One acknowledgement per subject per non-engagement document, for the same
-- reason the AI companion has one: the gate must be idempotent, because a
-- double-submit cannot be cleaned up out of an append-only table.
CREATE UNIQUE INDEX "engagement_consents_one_per_subject_notice"
  ON "engagement_consents" ("subjectId", "disclosureDocumentId")
  WHERE "disclosureKind" <> 'ENGAGEMENT';
```

- [ ] **Step 5: Apply it and confirm no drift**

```bash
npx prisma migrate deploy && npx prisma generate && npm run db:check
```

Expected: `1 migration applied`, generate succeeds, `db:check` reports no drift.

- [ ] **Step 6: Make `activeDisclosureFor` kind-aware**

Replace the function in `src/lib/consent.ts`, and add `type DisclosureKind` to the existing `@prisma/client` import at the top of the file:

```ts
export async function activeDisclosureFor(
  providerType: ProviderType,
  kind: DisclosureKind = 'ENGAGEMENT'
): Promise<DisclosureDocument> {
  const doc = await prisma.disclosureDocument.findFirst({
    where: {
      providerType,
      kind,
      retiredAt: null,
      effectiveFrom: { lte: new Date() },
    },
    orderBy: { version: 'desc' },
  })

  if (!doc) {
    throw new Error(
      `No active ${kind} document for ${providerType}. Refusing to open an engagement. Run: npm run disclosures:seed`
    )
  }
  return doc
}
```

- [ ] **Step 7: Stamp the kind on every consent row**

In `src/lib/consent.ts`, add `disclosureKind: doc.kind,` to the `data:` object of all three writes -- `recordConsent`, the `tx.engagementConsent.create` inside `openSessionWithConsent`, and `recordPlatformConsent`. Taking it from `doc.kind` rather than hardcoding means a mis-seeded document cannot be recorded as something it is not.

- [ ] **Step 8: Prove the residency guard still passes**

`src/lib/residency/classification.ts` already lists `DisclosureDocument: 'GLOBAL'` and `EngagementConsent: 'REGIONAL'`. No new model yet, so no change -- but run the guard to prove it.

Run: `npx jest __tests__/residency-classification.test.ts`
Expected: PASS.

- [ ] **Step 9: Teach the seed script about kinds**

In `scripts/seed-disclosures.ts`, add `kind: DisclosureKind` to the `SEEDS` element type and `kind: 'ENGAGEMENT'` to each of the four existing entries, change the idempotency lookup to the new compound key, and pass `kind` into `create`:

```ts
const existing = await prisma.disclosureDocument.findUnique({
  where: { providerType_kind_version: { providerType, kind, version } },
})
```

Update the two `console.log` lines to include the kind, so the operator can tell the rows apart.

- [ ] **Step 10: Prove the database enforces it**

Create `__tests__/disclosure-kinds.integration.test.ts`:

```ts
/**
 * @jest-environment node
 *
 * The CHECK constraint is the real guarantee here -- application code can be
 * bypassed by a script, a console or a future caller, and this table is the
 * one that answers a subpoena.
 */
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL

const { PrismaClient } = require('@prisma/client')
const prisma = new PrismaClient()

afterAll(() => prisma.$disconnect())

describe('engagement_consents counselor constraint', () => {
  it('refuses a clinical engagement with no counselor', async () => {
    const doc = await prisma.disclosureDocument.findFirst({
      where: { providerType: 'CLINICAL_THERAPIST', kind: 'ENGAGEMENT' },
    })
    expect(doc).not.toBeNull()

    await expect(
      prisma.engagementConsent.create({
        data: {
          subjectId: '00000000-0000-4000-8000-000000000001',
          counselorId: null,
          disclosureDocumentId: doc.id,
          disclosureContentHash: doc.contentHash,
          providerTypeAtConsent: 'CLINICAL_THERAPIST',
          disclosureKind: 'ENGAGEMENT',
        },
      })
    ).rejects.toThrow()
  })
})

export {}
```

- [ ] **Step 11: Run the whole suite**

Run: `npx jest`
Expected: every suite passes.

- [ ] **Step 12: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/consent.ts scripts/seed-disclosures.ts __tests__/consent.test.ts __tests__/disclosure-kinds.integration.test.ts
git commit -m "Give a sealed disclosure a kind"
```

---

### Task 2: Write and seal the scoped Notice of Privacy Practices

**Files:**
- Create: `src/lib/npp-text.ts`
- Modify: `scripts/seed-disclosures.ts`
- Test: `__tests__/npp-text.test.ts`

**Interfaces:**
- Consumes: `DisclosureKind` from Task 1.
- Produces: `CLINICAL_NPP_V1: { title: string; body: string }`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/npp-text.test.ts`:

```ts
import { CLINICAL_NPP_V1 } from '@/lib/npp-text'

/**
 * The scope paragraph is the whole reason this notice exists in this form. A
 * notice that reads as covering the platform would pull ChatRestore, courses
 * and community into HIPAA -- surfaces with no covered-entity relationship,
 * no BAA chain and no minimum-necessary controls. These assertions are here
 * so a well-meaning copy edit cannot quietly widen it.
 */
describe('CLINICAL_NPP_V1', () => {
  it('names what it covers and what it does not', () => {
    expect(CLINICAL_NPP_V1.body).toContain('licensed clinical therapist')
    expect(CLINICAL_NPP_V1.body).toContain('ChatRestore')
    expect(CLINICAL_NPP_V1.body).toContain('does not cover')
  })

  it('carries the uses and disclosures a notice must state', () => {
    for (const heading of [
      'Treatment',
      'Payment',
      'Health Care Operations',
      'Required by Law',
      'Your Rights',
      'Complaints',
    ]) {
      expect(CLINICAL_NPP_V1.body).toContain(heading)
    }
  })

  it('states the effective date and a contact route for complaints', () => {
    expect(CLINICAL_NPP_V1.body).toMatch(/Effective/i)
    expect(CLINICAL_NPP_V1.body).toContain('privacy@myvow')
  })

  it('is plain ASCII, because non-ASCII is transliterated in this repo', () => {
    expect(/[^\x00-\x7F]/.test(CLINICAL_NPP_V1.body)).toBe(false)
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest __tests__/npp-text.test.ts`
Expected: FAIL -- cannot resolve `@/lib/npp-text`.

- [ ] **Step 3: Write the notice**

Create `src/lib/npp-text.ts`. Read `src/lib/disclosure-text.ts` first and follow its shape exactly. The body is a markdown string with these sections, in this order, and the scope paragraph FIRST:

1. **What this notice covers** -- sessions with a licensed clinical therapist booked through MyVow, and the records of those sessions. Then, explicitly: this notice *does not cover* ChatRestore (the AI companion), pastoral coaching, courses, community, the marketplace, or anything a member writes outside a clinical session; those are governed by the general Privacy Policy and are not protected health information under this notice.
2. **Treatment** -- how PHI is used to provide care and coordinate with the treating therapist.
3. **Payment** -- billing and escrow release.
4. **Health Care Operations** -- quality review, credential verification, complaint handling.
5. **Required by Law** -- mandated reporting of abuse, imminent harm to self or others, and valid court orders. Say plainly that a therapist may be legally required to break confidentiality in these cases.
6. **Your Rights** -- access, amendment, accounting of disclosures, restriction requests, confidential communications, a paper copy on request, and revocation of an authorisation.
7. **Complaints** -- to MyVow at `privacy@myvow.app`, and to the HHS Office for Civil Rights, with a statement that no retaliation follows a complaint.
8. **Changes to this notice** -- new versions are published and acknowledged again; this one stays effective for care delivered while it was in force.
9. **Effective date.**

Export exactly:

```ts
export const CLINICAL_NPP_V1 = {
  title: 'MyVow Notice of Privacy Practices (Clinical Services)',
  body: `...`,
}
```

- [ ] **Step 4: Run the test**

Run: `npx jest __tests__/npp-text.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Seed it**

In `scripts/seed-disclosures.ts`, import `CLINICAL_NPP_V1` and add:

```ts
{
  providerType: 'CLINICAL_THERAPIST',
  kind: 'NOTICE_OF_PRIVACY_PRACTICES',
  version: 1,
  doc: CLINICAL_NPP_V1,
},
```

Run: `npm run disclosures:seed`
Expected: `seeded CLINICAL_THERAPIST NOTICE_OF_PRIVACY_PRACTICES v1`, existing rows left alone.

- [ ] **Step 6: Commit**

```bash
git add src/lib/npp-text.ts scripts/seed-disclosures.ts __tests__/npp-text.test.ts
git commit -m "Write and seal the clinical Notice of Privacy Practices"
```

---

### Task 3: Record and check an NPP acknowledgement

**Files:**
- Modify: `src/lib/consent.ts`
- Test: `__tests__/npp-consent.test.ts`

**Interfaces:**
- Consumes: `activeDisclosureFor(providerType, kind)` from Task 1; `CLINICAL_NPP_V1` from Task 2.
- Produces: `recordNppAcknowledgement(input: PlatformConsentInput): Promise<EngagementConsent>`; `hasActiveNppAcknowledgement(subjectId: string): Promise<boolean>`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/npp-consent.test.ts`, modelled on `__tests__/platform-consent.test.ts`:

```ts
import { hashDisclosureBody } from '@/lib/consent'
import { CLINICAL_NPP_V1 } from '@/lib/npp-text'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    disclosureDocument: { findFirst: jest.fn() },
    engagementConsent: { create: jest.fn(), findFirst: jest.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { recordNppAcknowledgement, hasActiveNppAcknowledgement } from '@/lib/consent'

const body = CLINICAL_NPP_V1.body
const doc = {
  id: 'npp-1',
  providerType: 'CLINICAL_THERAPIST',
  kind: 'NOTICE_OF_PRIVACY_PRACTICES',
  version: 1,
  title: CLINICAL_NPP_V1.title,
  bodyMarkdown: body,
  contentHash: hashDisclosureBody(body),
}

beforeEach(() => jest.clearAllMocks())

describe('recordNppAcknowledgement', () => {
  it('writes a notice acknowledgement with no counselor', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.create as jest.Mock).mockResolvedValue({ id: 'a1' })

    await recordNppAcknowledgement({ subjectId: 'subj-1', ipAddress: '1.2.3.4', userAgent: 'jest' })

    const arg = (prisma.engagementConsent.create as jest.Mock).mock.calls[0][0]
    expect(arg.data.counselorId).toBeNull()
    expect(arg.data.disclosureKind).toBe('NOTICE_OF_PRIVACY_PRACTICES')
    expect(arg.data.providerTypeAtConsent).toBe('CLINICAL_THERAPIST')
    expect(arg.data.disclosureContentHash).toBe(doc.contentHash)
    expect(arg.data.ipAddress).toBe('1.2.3.4')
  })

  // An altered body means the text a member would be bound to can no longer be
  // reconstructed. Writing the row anyway would create evidence of nothing.
  it('refuses when the sealed body no longer matches its hash', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue({
      ...doc,
      bodyMarkdown: body + ' tampered',
    })
    await expect(recordNppAcknowledgement({ subjectId: 'subj-1' })).rejects.toThrow(/altered/)
    expect(prisma.engagementConsent.create).not.toHaveBeenCalled()
  })
})

describe('hasActiveNppAcknowledgement', () => {
  it('is true only for the version that is active now', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue({ id: 'a1' })
    await expect(hasActiveNppAcknowledgement('subj-1')).resolves.toBe(true)

    const where = (prisma.engagementConsent.findFirst as jest.Mock).mock.calls[0][0].where
    expect(where.disclosureDocumentId).toBe('npp-1')
  })

  it('is false when nothing has been acknowledged', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(doc)
    ;(prisma.engagementConsent.findFirst as jest.Mock).mockResolvedValue(null)
    await expect(hasActiveNppAcknowledgement('subj-1')).resolves.toBe(false)
  })

  // A gate that throws fails the request with a 500 instead of showing the
  // member the notice they need to read.
  it('is false rather than throwing when nothing is seeded', async () => {
    ;(prisma.disclosureDocument.findFirst as jest.Mock).mockResolvedValue(null)
    await expect(hasActiveNppAcknowledgement('subj-1')).resolves.toBe(false)
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest __tests__/npp-consent.test.ts`
Expected: FAIL -- `recordNppAcknowledgement is not a function`.

- [ ] **Step 3: Implement both**

Append to `src/lib/consent.ts`:

```ts
/**
 * Records that a member was given the clinical Notice of Privacy Practices.
 *
 * 45 CFR 164.520(c)(2)(ii) asks a covered entity to make a good faith effort
 * to obtain a written acknowledgement of receipt and to retain it. This is
 * that record: the notice's own hash, the timestamp, and the ip and agent that
 * together establish a particular person in a particular place saw particular
 * text.
 *
 * Keyed on subjectId, never userId, for the same reason every other row in
 * this table is -- recording that someone read a notice must not re-link
 * identity to clinical engagement.
 */
export async function recordNppAcknowledgement(
  input: PlatformConsentInput
): Promise<EngagementConsent> {
  const doc = await activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')

  const actual = hashDisclosureBody(doc.bodyMarkdown)
  if (actual !== doc.contentHash) {
    throw new Error(
      `Notice ${doc.id} has been altered since it was sealed (expected ${doc.contentHash}, got ${actual}). Refusing to record acknowledgement.`
    )
  }

  return prisma.engagementConsent.create({
    data: {
      subjectId: input.subjectId,
      counselorId: null,
      disclosureDocumentId: doc.id,
      disclosureContentHash: doc.contentHash,
      providerTypeAtConsent: 'CLINICAL_THERAPIST',
      disclosureKind: doc.kind,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    },
  })
}

/**
 * Whether this subject has acknowledged the notice that is active now.
 *
 * Keyed on the current document id, so publishing a v2 asks everyone again --
 * which is what "we will notify you of changes" has to mean in practice.
 */
export async function hasActiveNppAcknowledgement(subjectId: string): Promise<boolean> {
  const doc = await prisma.disclosureDocument.findFirst({
    where: {
      providerType: 'CLINICAL_THERAPIST',
      kind: 'NOTICE_OF_PRIVACY_PRACTICES',
      retiredAt: null,
      effectiveFrom: { lte: new Date() },
    },
    orderBy: { version: 'desc' },
  })
  if (!doc) return false

  const consent = await prisma.engagementConsent.findFirst({
    where: {
      subjectId,
      disclosureDocumentId: doc.id,
      disclosureKind: 'NOTICE_OF_PRIVACY_PRACTICES',
    },
    select: { id: true },
  })
  return consent !== null
}
```

- [ ] **Step 4: Run the test**

Run: `npx jest __tests__/npp-consent.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/consent.ts __tests__/npp-consent.test.ts
git commit -m "Record a member's receipt of the clinical privacy notice"
```

---

### Task 4: Refuse a clinical session without the notice

The gate. Until this task, everything above is a filing cabinet nobody is required to open.

**Files:**
- Modify: `src/lib/consent.ts` (`openSessionWithConsent`)
- Modify: `src/app/api/counseling/consent/route.ts`
- Test: `__tests__/consent.test.ts`

**Interfaces:**
- Consumes: `hasActiveNppAcknowledgement` from Task 3.
- Produces: exported class `NppRequiredError` (`name === 'NppRequiredError'`), thrown by `openSessionWithConsent` when a `CLINICAL_THERAPIST` engagement is opened by a subject with no current acknowledgement. The route turns it into HTTP 403 `{ code: 'NPP_REQUIRED', error: <member-facing wording> }`.

- [ ] **Step 1: Write the failing test**

Append to `__tests__/consent.test.ts`. Arrange the approved clinical counselor, the approved pastoral counselor and the sealed engagement document using the same mock fixtures the existing tests in that file use; the NPP lookup goes through the same `prisma.disclosureDocument.findFirst` / `prisma.engagementConsent.findFirst` mocks, so drive it by what those return:

```ts
describe('openSessionWithConsent and the privacy notice', () => {
  it('refuses a clinical engagement when the notice was never acknowledged', async () => {
    await expect(
      openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-clinical' })
    ).rejects.toMatchObject({ name: 'NppRequiredError' })
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  // Pastoral coaching is not a covered-entity relationship. Gating it on a
  // HIPAA notice would misstate the law to the member and stop a lane that
  // has no business being stopped.
  it('does not ask a pastoral engagement for the notice', async () => {
    await expect(
      openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-pastoral' })
    ).resolves.toBeDefined()
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest __tests__/consent.test.ts -t "privacy notice"`
Expected: FAIL -- the session opens.

- [ ] **Step 3: Implement the gate**

In `src/lib/consent.ts`, above `openSessionWithConsent`:

```ts
/**
 * A clinical engagement was opened before the member had the notice.
 *
 * Its own type because the caller must tell this apart from a genuine failure:
 * the member is not doing anything wrong, they simply have a page to read
 * first, and rendering this as an error would be both wrong and alarming.
 */
export class NppRequiredError extends Error {
  constructor() {
    super('The clinical privacy notice has not been acknowledged for this member.')
    this.name = 'NppRequiredError'
  }
}
```

And at the top of `openSessionWithConsent`, before opening the transaction:

```ts
  const counselorForGate = await prisma.counselor.findUnique({
    where: { id: input.counselorId },
    select: { providerType: true },
  })
  // Checked before the transaction rather than inside it: this is a refusal,
  // not a rollback, and a member who has not read the notice should never have
  // reached a write at all.
  if (counselorForGate?.providerType === 'CLINICAL_THERAPIST') {
    if (!(await hasActiveNppAcknowledgement(input.subjectId))) throw new NppRequiredError()
  }
```

- [ ] **Step 4: Run the test**

Run: `npx jest __tests__/consent.test.ts`
Expected: PASS.

- [ ] **Step 5: Give the route a code the client can act on**

Read `src/app/api/counseling/consent/route.ts` first and match its existing error-response shape. Wrap the `openSessionWithConsent` call:

```ts
  try {
    const result = await openSessionWithConsent({ /* existing arguments */ })
    // existing success response
  } catch (err) {
    if (err instanceof NppRequiredError) {
      return NextResponse.json(
        {
          code: 'NPP_REQUIRED',
          error:
            'Before your first session with a licensed therapist, please read how your health information is handled.',
        },
        { status: 403 }
      )
    }
    throw err
  }
```

The two keys `code` and `error` are what `gateRedirect` and the Workspace catch in `src/lib/chat-gate-client.ts` already expect.

- [ ] **Step 6: Run the whole suite**

Run: `npx jest && npm run typecheck`
Expected: all green.

- [ ] **Step 7: Commit**

```bash
git add src/lib/consent.ts src/app/api/counseling/consent/route.ts __tests__/consent.test.ts
git commit -m "Refuse a clinical session until the member has the notice"
```

---

### Task 5: A ledger for business associate agreements

`ClinicalExtension.baaSignedAt` is a bare timestamp. It records that something happened on a date and nothing about what was agreed, by whom, or to which text -- which is the one thing a regulator asks for. This table is the answer, and the timestamp becomes derived from it.

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260913010000_business_associate_ledger/migration.sql`
- Modify: `src/lib/residency/classification.ts`
- Test: `__tests__/baa-ledger.integration.test.ts`

**Interfaces:**
- Produces: model `BusinessAssociateAgreement` with fields `id`, `counselorId`, `churchId`, `disclosureDocumentId`, `agreementContentHash`, `signerName`, `signerTitle`, `signerEmail`, `signedAt`, `ipAddress`, `userAgent`, `revokedAt`.

- [ ] **Step 1: Add the model**

In `prisma/schema.prisma`, after `model EngagementConsent`:

```prisma
/// Evidence that a named person, on behalf of a named business associate,
/// agreed to specific BAA text on a specific date.
///
/// Deliberately NOT folded into EngagementConsent. That table is keyed on a
/// pseudonymous subjectId because re-linking identity to clinical engagement is
/// the harm it exists to prevent. A BAA is the opposite: the signer must be
/// identified, by name and title, or the agreement binds nobody.
///
/// Append-only, enforced by a database trigger. Ending an agreement means
/// setting revokedAt -- the one column the trigger admits a change to -- not
/// editing or deleting the row.
model BusinessAssociateAgreement {
  id String @id @default(uuid()) @db.Uuid

  /// Exactly one of these is set. A clinical therapist signs as an individual
  /// associate; a church signs for its congregation's staff.
  counselorId String?    @db.Uuid
  counselor   Counselor? @relation(fields: [counselorId], references: [id], onDelete: Restrict)
  churchId    String?    @db.Uuid
  church      Church?    @relation(fields: [churchId], references: [id], onDelete: Restrict)

  disclosureDocumentId String             @db.Uuid
  disclosureDocument   DisclosureDocument @relation(fields: [disclosureDocumentId], references: [id], onDelete: Restrict)

  /// Snapshot of the hash at signature, for the same reason the consent ledger
  /// denormalises it: the chain must not depend on another row staying put.
  agreementContentHash String @db.VarChar(64)

  /// Who signed, in their own words. An agreement attributed only to an
  /// account id is an agreement no counterparty is bound by.
  signerName  String @db.VarChar(150)
  signerTitle String @db.VarChar(150)
  signerEmail String @db.VarChar(200)

  signedAt  DateTime  @default(now()) @db.Timestamptz(6)
  ipAddress String?   @db.VarChar(45)
  userAgent String?   @db.VarChar(300)
  /// Set when the relationship ends. The row itself never goes away: HHS
  /// expects six years of retention from the date the agreement was last in
  /// effect.
  revokedAt DateTime? @db.Timestamptz(6)

  @@index([counselorId, signedAt])
  @@index([churchId, signedAt])
  @@map("business_associate_agreements")
}
```

Add the back-relation `businessAssociateAgreements BusinessAssociateAgreement[]` to `model Counselor`, `model Church` and `model DisclosureDocument`.

- [ ] **Step 2: Generate the migration, then hand-add the constraints**

```bash
ADMIN_URL=$(node -e "const u=new URL(process.env.DATABASE_URL);u.pathname='/postgres';console.log(u.toString())")
SHADOW_URL=$(node -e "const u=new URL(process.env.DATABASE_URL);u.pathname='/myvow_shadow';console.log(u.toString())")
npx prisma db execute --url "$ADMIN_URL" --stdin <<< 'DROP DATABASE IF EXISTS myvow_shadow;'
npx prisma db execute --url "$ADMIN_URL" --stdin <<< 'CREATE DATABASE myvow_shadow;'
mkdir -p prisma/migrations/20260913010000_business_associate_ledger
npx prisma migrate diff   --from-migrations prisma/migrations   --to-schema-datamodel prisma/schema.prisma   --shadow-database-url "$SHADOW_URL"   --script > prisma/migrations/20260913010000_business_associate_ledger/migration.sql
```

Load `DATABASE_URL` from `.env` first if it is not already exported (`set -a; . ./.env; set +a`).

Delete the `DROP INDEX "sermon_chunks_embedding_idx";` line the diff emits. Then append:

```sql
-- Exactly one counterparty. A row with both would make it ambiguous who is
-- bound; a row with neither binds nobody at all.
ALTER TABLE "business_associate_agreements"
  ADD CONSTRAINT "business_associate_agreements_one_counterparty"
  CHECK (num_nonnulls("counselorId", "churchId") = 1);

-- One live agreement per counterparty per document. Without this a
-- double-submit writes two signatures into a table nobody can clean up.
CREATE UNIQUE INDEX "business_associate_agreements_live_counselor"
  ON "business_associate_agreements" ("counselorId", "disclosureDocumentId")
  WHERE "revokedAt" IS NULL AND "counselorId" IS NOT NULL;

CREATE UNIQUE INDEX "business_associate_agreements_live_church"
  ON "business_associate_agreements" ("churchId", "disclosureDocumentId")
  WHERE "revokedAt" IS NULL AND "churchId" IS NOT NULL;

-- Append-only, with one exception: revoking. Everything else about a signature
-- is frozen, because evidence that can be edited is not evidence.
CREATE OR REPLACE FUNCTION reject_baa_mutation() RETURNS TRIGGER AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'business_associate_agreements is append-only (attempted DELETE)';
  END IF;
  IF NEW."revokedAt" IS NOT NULL AND OLD."revokedAt" IS NULL
     AND ROW(NEW."id", NEW."counselorId", NEW."churchId", NEW."disclosureDocumentId",
             NEW."agreementContentHash", NEW."signerName", NEW."signerTitle",
             NEW."signerEmail", NEW."signedAt", NEW."ipAddress", NEW."userAgent")
       IS NOT DISTINCT FROM
         ROW(OLD."id", OLD."counselorId", OLD."churchId", OLD."disclosureDocumentId",
             OLD."agreementContentHash", OLD."signerName", OLD."signerTitle",
             OLD."signerEmail", OLD."signedAt", OLD."ipAddress", OLD."userAgent")
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'business_associate_agreements only admits revocation (attempted %)', TG_OP;
END;
$fn$ LANGUAGE plpgsql;

CREATE TRIGGER business_associate_agreements_immutable
  BEFORE UPDATE OR DELETE ON "business_associate_agreements"
  FOR EACH ROW EXECUTE FUNCTION reject_baa_mutation();
```

- [ ] **Step 3: Apply and regenerate**

```bash
npx prisma migrate deploy && npx prisma generate && npm run db:check
```

Expected: applied, generated, no drift.

- [ ] **Step 4: Classify it**

In `src/lib/residency/classification.ts`, add `BusinessAssociateAgreement: 'GLOBAL',` beside `DisclosureDocument`. It carries a business contact and no member data, so it does not need to sit in a member's region.

Run: `npx jest __tests__/residency-classification.test.ts`
Expected: PASS.

- [ ] **Step 5: Prove the database enforces all four rules**

Create `__tests__/baa-ledger.integration.test.ts` with the `@jest-environment node` docblock, the repoint-then-require pattern from Task 1 Step 10, and a trailing `export {}`. Create a disposable counselor and a disposable church inside `beforeAll`; do not attempt to delete the agreement rows afterwards -- the trigger forbids it, and `npm run test:db:reset` is what clears the database.

```ts
it('refuses a row with two counterparties', async () => {
  // create with both counselorId and churchId -> rejects
})

it('refuses a second live agreement for the same counterparty and document', async () => {
  // create twice with the same counselorId + disclosureDocumentId -> second rejects
})

it('refuses an edit to the signer name', async () => {
  // update({ data: { signerName: 'someone else' } }) -> rejects
})

it('admits a revocation', async () => {
  // update({ data: { revokedAt: new Date() } }) -> resolves
})
```

- [ ] **Step 6: Run the suite and commit**

```bash
npx jest && npm run typecheck
git add prisma/schema.prisma prisma/migrations src/lib/residency/classification.ts __tests__/baa-ledger.integration.test.ts
git commit -m "Give business associate agreements a ledger of their own"
```

---

### Task 6: The BAA text and the click-through that records it

**Files:**
- Create: `src/lib/baa-text.ts`
- Create: `src/lib/baa.ts`
- Modify: `scripts/seed-disclosures.ts`
- Test: `__tests__/baa.test.ts`

**Interfaces:**
- Consumes: `activeDisclosureFor`, `hashDisclosureBody` from Task 1; the model from Task 5.
- Produces: `MYVOW_BAA_V1: { title: string; body: string }`; `signBaa(input: SignBaaInput): Promise<BusinessAssociateAgreement>`; `hasLiveBaa(party: { counselorId?: string; churchId?: string }): Promise<boolean>`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/baa.test.ts`, mocking `@/lib/prisma` the way `__tests__/platform-consent.test.ts` does (it needs `disclosureDocument.findFirst`, `businessAssociateAgreement.create`/`findFirst`, `clinicalExtension.updateMany` and a `$transaction` that invokes its callback with the same mock object):

```ts
it('records the signer, the document and the hash', async () => {
  // create arg data carries signerName / signerTitle / signerEmail,
  // disclosureDocumentId === doc.id, agreementContentHash === doc.contentHash
})

// A signature with no name binds nobody. Blank-but-present is the realistic
// failure -- a form field submitted empty -- so it is rejected here rather
// than trusted to the column type.
it('refuses a blank signer name or title', async () => {
  await expect(
    signBaa({ counselorId: 'c1', signerName: '  ', signerTitle: 'Owner', signerEmail: 'a@b.c' })
  ).rejects.toThrow(/signer/i)
})

it('refuses when neither or both counterparties are named', async () => {
  await expect(
    signBaa({ signerName: 'A', signerTitle: 'B', signerEmail: 'a@b.c' })
  ).rejects.toThrow(/exactly one/i)
  await expect(
    signBaa({ counselorId: 'c1', churchId: 'ch1', signerName: 'A', signerTitle: 'B', signerEmail: 'a@b.c' })
  ).rejects.toThrow(/exactly one/i)
})

it('refuses when the sealed agreement no longer matches its hash', async () => {
  // findFirst returns a doc whose bodyMarkdown was tampered with -> rejects,
  // and businessAssociateAgreement.create was never called
})

it('mirrors the signature onto ClinicalExtension.baaSignedAt in the same transaction', async () => {
  // $transaction used, clinicalExtension.updateMany called with baaSignedAt
})

describe('hasLiveBaa', () => {
  it('ignores a revoked agreement', async () => {
    // findFirst where clause includes revokedAt: null
  })
  it('asks only about the version in force now', async () => {
    // findFirst where clause includes the current doc id
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest __tests__/baa.test.ts`
Expected: FAIL -- cannot resolve `@/lib/baa`.

- [ ] **Step 3: Write the agreement text**

Create `src/lib/baa-text.ts` exporting `MYVOW_BAA_V1 = { title: 'MyVow Business Associate Agreement', body: ... }`. Plain ASCII. Sections, tracking 45 CFR 164.504(e):

1. Definitions (PHI, covered entity, business associate, breach, as in the HIPAA rules).
2. Permitted uses and disclosures, and the minimum necessary standard.
3. Safeguards -- administrative, physical and technical, naming encryption at rest and in transit.
4. Reporting -- any use or disclosure not permitted, any security incident, and any breach, to `privacy@myvow.app` within five business days of discovery.
5. Subcontractors -- flow-down of these same terms.
6. Access, amendment and accounting -- cooperation with individual rights requests.
7. Availability of records to HHS.
8. Term and termination, including what happens to PHI on termination and that retention obligations survive.
9. That this agreement is entered into by click-through, and that the recorded timestamp, hash, name and title constitute the signature.

- [ ] **Step 4: Seed it**

In `scripts/seed-disclosures.ts`, import `MYVOW_BAA_V1` and add:

```ts
{
  providerType: 'CLINICAL_THERAPIST',
  kind: 'BUSINESS_ASSOCIATE_AGREEMENT',
  version: 1,
  doc: MYVOW_BAA_V1,
},
```

Run: `npm run disclosures:seed`

- [ ] **Step 5: Implement `src/lib/baa.ts`**

```ts
import { type BusinessAssociateAgreement } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { activeDisclosureFor, hashDisclosureBody } from '@/lib/consent'

export interface SignBaaInput {
  counselorId?: string
  churchId?: string
  signerName: string
  signerTitle: string
  signerEmail: string
  ipAddress?: string | null
  userAgent?: string | null
}

/**
 * Records a click-through signature.
 *
 * The signature and the ClinicalExtension timestamp are written in one
 * transaction. A flag saying a BAA is signed with no agreement behind it is
 * the exact gap this task closes, so it must not become possible to end up
 * with one because the second write failed.
 */
export async function signBaa(input: SignBaaInput): Promise<BusinessAssociateAgreement> {
  if (Number(Boolean(input.counselorId)) + Number(Boolean(input.churchId)) !== 1) {
    throw new Error('A business associate agreement names exactly one counterparty.')
  }
  for (const [field, value] of [
    ['signer name', input.signerName],
    ['signer title', input.signerTitle],
    ['signer email', input.signerEmail],
  ] as const) {
    if (!value?.trim()) throw new Error(`A ${field} is required to sign.`)
  }

  const doc = await activeDisclosureFor('CLINICAL_THERAPIST', 'BUSINESS_ASSOCIATE_AGREEMENT')
  const actual = hashDisclosureBody(doc.bodyMarkdown)
  if (actual !== doc.contentHash) {
    throw new Error(
      `Agreement ${doc.id} has been altered since it was sealed. Refusing to record a signature.`
    )
  }

  return prisma.$transaction(async (tx) => {
    const signed = await tx.businessAssociateAgreement.create({
      data: {
        counselorId: input.counselorId ?? null,
        churchId: input.churchId ?? null,
        disclosureDocumentId: doc.id,
        agreementContentHash: doc.contentHash,
        signerName: input.signerName.trim(),
        signerTitle: input.signerTitle.trim(),
        signerEmail: input.signerEmail.trim(),
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      },
    })

    if (input.counselorId) {
      await tx.clinicalExtension.updateMany({
        where: { counselorId: input.counselorId },
        data: { baaSignedAt: signed.signedAt },
      })
    }

    return signed
  })
}

/** Whether this party has a live signature against the agreement in force now. */
export async function hasLiveBaa(party: {
  counselorId?: string
  churchId?: string
}): Promise<boolean> {
  const doc = await prisma.disclosureDocument.findFirst({
    where: {
      providerType: 'CLINICAL_THERAPIST',
      kind: 'BUSINESS_ASSOCIATE_AGREEMENT',
      retiredAt: null,
      effectiveFrom: { lte: new Date() },
    },
    orderBy: { version: 'desc' },
  })
  if (!doc) return false

  const found = await prisma.businessAssociateAgreement.findFirst({
    where: {
      disclosureDocumentId: doc.id,
      revokedAt: null,
      ...(party.counselorId ? { counselorId: party.counselorId } : { churchId: party.churchId }),
    },
    select: { id: true },
  })
  return found !== null
}
```

- [ ] **Step 6: Run the test**

Run: `npx jest __tests__/baa.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/baa.ts src/lib/baa-text.ts scripts/seed-disclosures.ts __tests__/baa.test.ts
git commit -m "Record what a business associate actually agreed to"
```

---

### Task 7: Refuse a clinical match without a live BAA, and surface both click-throughs

**Files:**
- Modify: `src/lib/consent.ts` (`openSessionWithConsent`)
- Create: `src/app/api/privacy/notice/route.ts`
- Create: `src/app/api/counseling/baa/route.ts`
- Create: `src/app/(legal)/privacy-notice/page.tsx`
- Create: `src/app/counselor/baa/page.tsx`
- Test: `__tests__/consent.test.ts`, `__tests__/npp-route.test.ts`, `__tests__/baa-route.test.ts`

**Interfaces:**
- Consumes: `hasLiveBaa` from Task 6; `recordNppAcknowledgement` from Task 3; `NppRequiredError` from Task 4.
- Produces: `BaaRequiredError`; `POST /api/privacy/notice` -> 200 `{ acknowledged: true }`; `POST /api/counseling/baa` -> 200 `{ signedAt }`; both 401 `{ code: 'AUTH_REQUIRED' }` for a signed-out caller.

- [ ] **Step 1: Write the failing gate test**

Append to `__tests__/consent.test.ts`:

```ts
// A therapist with no agreement on file is not lawfully able to receive PHI
// through us. Matching them anyway is the moment the exposure is created, so
// the refusal belongs here rather than in a nightly report.
it('refuses to open a clinical session with an unsigned counselor', async () => {
  await expect(
    openSessionWithConsent({ subjectId: 'subj-1', counselorId: 'coun-unsigned' })
  ).rejects.toMatchObject({ name: 'BaaRequiredError' })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest __tests__/consent.test.ts -t "unsigned counselor"`
Expected: FAIL.

- [ ] **Step 3: Add the gate**

In `src/lib/consent.ts`, beside `NppRequiredError`:

```ts
/**
 * A clinical counselor with no live BAA was about to receive PHI.
 *
 * Distinct from NppRequiredError because the party at fault is different: the
 * member has done nothing and must not be shown a document to sign. This one
 * is ours and the counselor's to fix.
 */
export class BaaRequiredError extends Error {
  constructor(counselorId: string) {
    super(`Counselor ${counselorId} has no business associate agreement on file.`)
    this.name = 'BaaRequiredError'
  }
}
```

And extend the clinical branch added in Task 4:

```ts
  if (counselorForGate?.providerType === 'CLINICAL_THERAPIST') {
    if (!(await hasActiveNppAcknowledgement(input.subjectId))) throw new NppRequiredError()
    if (!(await hasLiveBaa({ counselorId: input.counselorId }))) {
      throw new BaaRequiredError(input.counselorId)
    }
  }
```

Import `hasLiveBaa` from `@/lib/baa`. If that creates a cycle (`baa.ts` imports from `consent.ts`), move `hashDisclosureBody` and `activeDisclosureFor` into a new `src/lib/disclosure-registry.ts` that both import, and re-export them from `consent.ts` so existing callers are untouched.

- [ ] **Step 4: Run the test**

Run: `npx jest __tests__/consent.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the two routes**

Read `src/app/api/chatrestore/consent/route.ts` first and match its session lookup, its `{ code, error }` refusal shape and its ip / user-agent extraction exactly -- the client-side handling in `src/lib/chat-gate-client.ts` already keys on that shape.

`src/app/api/privacy/notice/route.ts`: POST, requires a session, calls `recordNppAcknowledgement({ subjectId, ipAddress, userAgent })`, returns `{ acknowledged: true }`. Catch the unique-violation (Prisma `P2002`) and return `{ acknowledged: true }` as well -- a double-submit means the member acknowledged, which is the outcome, not an error.

`src/app/api/counseling/baa/route.ts`: POST, requires a session belonging to an approved counselor, validates the body with Zod:

```ts
const BaaBody = z.object({
  signerName: z.string().trim().min(2).max(150),
  signerTitle: z.string().trim().min(2).max(150),
  signerEmail: z.string().trim().email().max(200),
  agreed: z.literal(true),
})
```

`agreed: z.literal(true)` is not decoration: it makes an unchecked box a 400 rather than a recorded signature. Take `counselorId` from the session, never from the body -- a counselorId in the request would let one counselor sign on another's behalf.

- [ ] **Step 6: Write the two pages**

`src/app/(legal)/privacy-notice/page.tsx` renders `CLINICAL_NPP_V1.body` as markdown with an "I have read this notice" button posting to `/api/privacy/notice`, then returns the member to the `callbackUrl` query parameter (defaulting to `/counseling`). Validate that callback is a same-origin relative path -- it must begin with a single `/` and must not begin with `//`  -- before navigating; an open redirect on a page a member is pushed to is a phishing gift.

`src/app/counselor/baa/page.tsx` renders `MYVOW_BAA_V1.body`, three text inputs and a required checkbox, posting to `/api/counseling/baa`.

Match the markdown rendering approach `/chatrestore/consent` already uses rather than adding a new dependency.

- [ ] **Step 7: Route tests**

Create `__tests__/npp-route.test.ts` and `__tests__/baa-route.test.ts` following the style of the existing route tests. Each covers: a signed-out caller gets 401 with `code: 'AUTH_REQUIRED'`; the happy path returns 200 and calls the library exactly once; a malformed body gets 400 with no write. The BAA suite adds: `agreed: false` gets 400, and a `counselorId` in the body is ignored in favour of the session's.

- [ ] **Step 8: Full suite, typecheck, lint**

```bash
npx jest && npm run typecheck && npm run lint
```
Expected: all green.

- [ ] **Step 9: Commit**

```bash
git add src/lib/consent.ts src/app/api/privacy src/app/api/counseling/baa "src/app/(legal)/privacy-notice" src/app/counselor/baa __tests__/npp-route.test.ts __tests__/baa-route.test.ts __tests__/consent.test.ts
git commit -m "Gate clinical matching on a live BAA and surface both click-throughs"
```

---

## Verification

After Task 7, against the dev server the user already has running on localhost:3001:

1. `npm run disclosures:seed` reports the NPP and BAA rows seeded.
2. `docker exec myvow-pg psql -U postgres -d byhigm -tAc 'SELECT "providerType", kind, version FROM disclosure_documents ORDER BY 1, 2, 3;'` shows six rows.
3. Visiting `/privacy-notice` renders the notice, and acknowledging it writes exactly one `engagement_consents` row with `disclosureKind = 'NOTICE_OF_PRIVACY_PRACTICES'` and a null `counselorId`.
4. Attempting to open a clinical session before that returns 403 `NPP_REQUIRED`; attempting it with an unsigned counselor fails with `BaaRequiredError`.
5. Signing at `/counselor/baa` writes one `business_associate_agreements` row and sets `clinical_extensions.baaSignedAt` to the same instant.
