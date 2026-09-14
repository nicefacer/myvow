# On-Demand Pastor Queue and AI Case Brief Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn "request human review" from a row with a free-text status into a worked queue — ordered by how much danger the member is in, claimed by one reviewer at a time, answerable for who read what — and give the reviewer a brief the system generated from the case rather than a sentence the browser sent.

**Architecture:** `HumanReview` and `CovenantCaseProfile` already exist and already carry `subjectId`, the pseudonymous proxy token. Nothing here replaces them. We give `HumanReview` a real status enum and a state machine, a priority derived from the case's own risk assessment rather than arrival order, and a claim that one reviewer holds. The list views stop joining `User` — the schema's comment says `subjectId` exists so a case can be reviewed without carrying identity, and three readers currently defeat that — and identity becomes a deliberate, logged reveal instead of a column in a table. The brief a reviewer reads is generated from the case and sealed at generation; the member's own note survives beside it, labelled as theirs.

**Tech Stack:** Next.js App Router, Prisma 5, PostgreSQL (Docker `myvow-pg`, localhost:5433), Zod 3, Vercel AI SDK v7, Jest 29 (`maxWorkers: 1`, serial).

## Global Constraints

- **The queue is pseudonymous by default.** A reviewer working the list sees `subjectId`, risk, priority and the brief — never a name or an email. Identity is a separate, deliberate, logged action. This is not new policy: `CovenantCaseProfile.subjectId` carries a schema comment saying it exists "so the clinical content of a case can be exported or reviewed without carrying identity, the same way counseling_sessions works." Three readers currently ignore it.
- **The brief is generated, never client-supplied.** What a reviewer reads as a clinical summary must come from the case record. A browser-sent string displayed as a member's own account of their marriage is the defect this slice closes; keep the member's note, label it as the member's request, and never let it occupy the summary position.
- **Status is an enum with a state machine.** Free-text status is how a queue silently acquires six spellings of "done". Every transition is checked in one place.
- **Migrations: follow `docs/schema-changes.md`, section "When `migrate dev` will not run".** `prisma migrate dev` refuses to run non-interactively. There is no `SHADOW_DATABASE_URL` in any env file: `$ADMIN_URL` is `DATABASE_URL` with the database name replaced by `postgres`, `$SHADOW_URL` the same with `myvow_shadow`. Always `--from-migrations`, never `--from-schema-datasource` (it sweeps in live drift). Strip the `DROP INDEX "sermon_chunks_embedding_idx"` line every diff emits — it is a pgvector index invisible to `schema.prisma`.
- **Every new model must be classified** in `src/lib/residency/classification.ts` or `__tests__/residency-classification.test.ts` fails. Read that file's own rule before choosing; a row naming an identifiable person is `REGIONAL`.
- **Plain ASCII in every source file.** Non-ASCII is silently transliterated in this repository; verify by codepoint count, not by eye.
- **Integration suites** need `@jest-environment node`, repoint-then-require of the test database, and a trailing `export {}`. Jest runs serially.
- **`npx prisma generate` fails with `EPERM` on Windows while a dev server is running.** The user has one on port 3001. Report it; do not kill their server.
- **Do not start a second dev server.** Verify against the user's on 3001.
- Commit messages end with a blank line then `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.

---

### Task 1: Give the review queue a status it cannot misspell

`HumanReview.status` is a `String` defaulting to `'PENDING'`, and `PATCH /api/admin/escalations` writes whatever string a client sends into `CovenantCaseProfile.escalationStatus`. A queue people work by hand needs states that are enumerable and transitions that are checked, or "REVIEWED", "Reviewed" and "done" all end up meaning the same thing to a person and different things to a query.

**Files:**
- Modify: `prisma/schema.prisma` (add `enum ReviewStatus`; `HumanReview`)
- Create: `prisma/migrations/20260914000000_review_status/migration.sql`
- Create: `src/lib/reviews/status.ts`
- Modify: `src/lib/residency/classification.ts` (only if a model is added)
- Test: `__tests__/review-status.test.ts`, `__tests__/review-status.integration.test.ts`

**Interfaces:**
- Produces: `enum ReviewStatus { PENDING, CLAIMED, COMPLETED, CANCELLED }`; `canTransition(from: ReviewStatus, to: ReviewStatus): boolean`; `assertTransition(from, to): void` throwing `InvalidReviewTransitionError`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/review-status.test.ts`:

```ts
import {
  canTransition,
  assertTransition,
  InvalidReviewTransitionError,
} from '@/lib/reviews/status'

/**
 * The transitions are the queue's whole contract. A reviewer who can move a
 * completed case back to pending can un-answer someone; a case that can go
 * straight from pending to completed was never read by anyone.
 */
describe('canTransition', () => {
  it('lets a pending case be claimed or cancelled', () => {
    expect(canTransition('PENDING', 'CLAIMED')).toBe(true)
    expect(canTransition('PENDING', 'CANCELLED')).toBe(true)
  })

  it('lets a claimed case be completed, or released back to the queue', () => {
    expect(canTransition('CLAIMED', 'COMPLETED')).toBe(true)
    expect(canTransition('CLAIMED', 'PENDING')).toBe(true)
  })

  // Completing without claiming means nobody was ever accountable for reading it.
  it('refuses to complete a case nobody claimed', () => {
    expect(canTransition('PENDING', 'COMPLETED')).toBe(false)
  })

  it('refuses to reopen a finished case', () => {
    for (const to of ['PENDING', 'CLAIMED', 'CANCELLED'] as const) {
      expect(canTransition('COMPLETED', to)).toBe(false)
      expect(canTransition('CANCELLED', to)).toBe(false)
    }
  })

  it('refuses a transition to the state it is already in', () => {
    for (const s of ['PENDING', 'CLAIMED', 'COMPLETED', 'CANCELLED'] as const) {
      expect(canTransition(s, s)).toBe(false)
    }
  })
})

describe('assertTransition', () => {
  it('names both states, so a log line is enough to debug from', () => {
    expect(() => assertTransition('COMPLETED', 'PENDING')).toThrow(/COMPLETED.*PENDING/)
    expect(() => assertTransition('COMPLETED', 'PENDING')).toThrow(InvalidReviewTransitionError)
  })

  it('is silent on a permitted transition', () => {
    expect(() => assertTransition('PENDING', 'CLAIMED')).not.toThrow()
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest __tests__/review-status.test.ts`
Expected: FAIL — cannot resolve `@/lib/reviews/status`.

- [ ] **Step 3: Change the schema**

In `prisma/schema.prisma`, directly above `model HumanReview`:

```prisma
/// Where a request for a human reviewer has got to.
///
/// Was a free-text String. A queue worked by hand acquires several spellings of
/// "done" the moment it has more than one operator, and every count of what is
/// outstanding then disagrees with every other. CANCELLED exists so a request
/// withdrawn or superseded leaves the queue without pretending it was answered.
enum ReviewStatus {
  PENDING
  CLAIMED
  COMPLETED
  CANCELLED
}
```

In `model HumanReview`, replace the `status` line and add three timestamps:

```prisma
  status      ReviewStatus @default(PENDING)
  /// When a reviewer took it. Null while it waits.
  claimedAt   DateTime?    @db.Timestamptz(6)
  completedAt DateTime?    @db.Timestamptz(6)
  cancelledAt DateTime?    @db.Timestamptz(6)
```

And add an index, because the queue view reads by status and age:

```prisma
  @@index([status, createdAt])
```

- [ ] **Step 4: Write the migration by hand**

The existing rows carry free-text values. Create `prisma/migrations/20260914000000_review_status/migration.sql`:

```sql
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'CLAIMED', 'COMPLETED', 'CANCELLED');

-- Existing rows carry free text. Everything this codebase writes today is
-- 'PENDING' or 'REVIEWED'; anything else is a value nobody can account for, so
-- it becomes CANCELLED rather than being guessed into a live state. A row that
-- lands in the queue wrongly is noticed; one that silently leaves it is not.
ALTER TABLE "human_reviews" ADD COLUMN "status_next" "ReviewStatus" NOT NULL DEFAULT 'PENDING';

UPDATE "human_reviews" SET "status_next" =
  CASE upper(trim("status"))
    WHEN 'PENDING'   THEN 'PENDING'::"ReviewStatus"
    WHEN 'REVIEWED'  THEN 'COMPLETED'::"ReviewStatus"
    WHEN 'COMPLETED' THEN 'COMPLETED'::"ReviewStatus"
    WHEN 'CLAIMED'   THEN 'CLAIMED'::"ReviewStatus"
    ELSE 'CANCELLED'::"ReviewStatus"
  END;

ALTER TABLE "human_reviews" DROP COLUMN "status";
ALTER TABLE "human_reviews" RENAME COLUMN "status_next" TO "status";

ALTER TABLE "human_reviews" ADD COLUMN "claimedAt"   TIMESTAMPTZ(6);
ALTER TABLE "human_reviews" ADD COLUMN "completedAt" TIMESTAMPTZ(6);
ALTER TABLE "human_reviews" ADD COLUMN "cancelledAt" TIMESTAMPTZ(6);

-- A claimed row must name its reviewer, and a finished row must say when it
-- finished. Without this the queue can hold a case that is claimed by nobody,
-- which is indistinguishable from a case nobody has noticed.
ALTER TABLE "human_reviews"
  ADD CONSTRAINT "human_reviews_status_fields_agree"
  CHECK (
    ("status" = 'PENDING'   AND "reviewerId" IS NULL     AND "claimedAt" IS NULL     AND "completedAt" IS NULL AND "cancelledAt" IS NULL)
    OR ("status" = 'CLAIMED'   AND "reviewerId" IS NOT NULL AND "claimedAt" IS NOT NULL AND "completedAt" IS NULL AND "cancelledAt" IS NULL)
    OR ("status" = 'COMPLETED' AND "reviewerId" IS NOT NULL AND "claimedAt" IS NOT NULL AND "completedAt" IS NOT NULL)
    OR ("status" = 'CANCELLED' AND "cancelledAt" IS NOT NULL)
  );

CREATE INDEX "human_reviews_status_createdAt_idx" ON "human_reviews"("status", "createdAt");
```

Note the backfill runs before the CHECK is added, so pre-existing rows cannot fail it — but pre-existing `COMPLETED` rows will have no `completedAt`. Set one in the same migration, from `updatedAt`, immediately after the backfill:

```sql
UPDATE "human_reviews" SET "completedAt" = "updatedAt" WHERE "status" = 'COMPLETED' AND "completedAt" IS NULL;
UPDATE "human_reviews" SET "cancelledAt" = "updatedAt" WHERE "status" = 'CANCELLED' AND "cancelledAt" IS NULL;
```

A pre-existing `COMPLETED` row with a null `reviewerId` still violates the CHECK. Decide deliberately: either relax the `COMPLETED` branch to permit a null reviewer for rows that predate claiming, or cancel them. State which you chose and why in your report — do not let the migration fail on live data and then loosen the constraint to make it pass.

- [ ] **Step 5: Apply it**

```bash
npx prisma migrate deploy && npx prisma generate && npm run db:check
```
Expected: applied, generated, no drift.

- [ ] **Step 6: Write the state machine**

Create `src/lib/reviews/status.ts`:

```ts
import { type ReviewStatus } from '@prisma/client'

/**
 * The queue's contract, in one place.
 *
 * A reviewer who can move a completed case back to pending can un-answer
 * someone; a case that can go straight from pending to completed was never read
 * by anyone. The database CHECK enforces that the columns agree with the state;
 * this enforces which states can follow which.
 */
const PERMITTED: Record<ReviewStatus, readonly ReviewStatus[]> = {
  PENDING: ['CLAIMED', 'CANCELLED'],
  // Released back to PENDING on purpose: a reviewer who opens a case and finds
  // it is not theirs to answer must be able to put it back, and the alternative
  // is that they complete it to clear their list.
  CLAIMED: ['COMPLETED', 'PENDING', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
}

export class InvalidReviewTransitionError extends Error {
  constructor(from: ReviewStatus, to: ReviewStatus) {
    super(`A review cannot move from ${from} to ${to}.`)
    this.name = 'InvalidReviewTransitionError'
  }
}

export function canTransition(from: ReviewStatus, to: ReviewStatus): boolean {
  return PERMITTED[from].includes(to)
}

export function assertTransition(from: ReviewStatus, to: ReviewStatus): void {
  if (!canTransition(from, to)) throw new InvalidReviewTransitionError(from, to)
}
```

- [ ] **Step 7: Run the test**

Run: `npx jest __tests__/review-status.test.ts`
Expected: PASS.

- [ ] **Step 8: Prove the database enforces the column agreement**

Create `__tests__/review-status.integration.test.ts` with the `@jest-environment node` docblock, repoint-then-require, and a trailing `export {}`. Follow `__tests__/baa-ledger.integration.test.ts` for fixture conventions. Cover: a CLAIMED row with no `reviewerId` is rejected; a COMPLETED row with no `completedAt` is rejected; a PENDING row carrying a `reviewerId` is rejected; and a correctly-shaped row at each state is admitted. Every test must prove the constraint both rejects and permits — a suite that only proves rejection passes against a constraint that rejects everything.

- [ ] **Step 9: Run the whole suite and commit**

```bash
npx jest && npm run typecheck
git add prisma/schema.prisma prisma/migrations src/lib/reviews __tests__/review-status.test.ts __tests__/review-status.integration.test.ts
git commit -m "Give the review queue a status it cannot misspell"
```

---

### Task 2: Order the queue by danger, not by arrival

A queue worked top-down in arrival order makes someone flagged `urgent` wait behind someone who asked yesterday about a communication problem. `CovenantCaseProfile` already carries `riskLevel` and `crisisClassification` from the assistant's own assessment; the queue should read them.

**Files:**
- Modify: `prisma/schema.prisma` (`HumanReview`)
- Create: `prisma/migrations/20260914010000_review_priority/migration.sql`
- Create: `src/lib/reviews/priority.ts`
- Test: `__tests__/review-priority.test.ts`

**Interfaces:**
- Consumes: `ReviewStatus` from Task 1.
- Produces: `enum ReviewPriority { URGENT, HIGH, NORMAL }`; `priorityFor(input: { riskLevel: string | null; crisisClassification: string | null }): ReviewPriority`; `dueAtFor(priority: ReviewPriority, from: Date): Date`; `SLA_MINUTES: Record<ReviewPriority, number>`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/review-priority.test.ts`:

```ts
import { priorityFor, dueAtFor, SLA_MINUTES } from '@/lib/reviews/priority'

/**
 * The assistant has already assessed the case by the time a reviewer is asked
 * for. Ignoring that assessment and working the queue in arrival order is the
 * one failure mode that matters here: it puts someone in danger behind someone
 * who is not.
 */
describe('priorityFor', () => {
  it('treats an urgent risk level as urgent', () => {
    expect(priorityFor({ riskLevel: 'urgent', crisisClassification: null })).toBe('URGENT')
  })

  // The two fields are written by different turns and can disagree. The higher
  // of the two wins, because under-reading danger is the expensive direction.
  it('takes the higher of the two signals when they disagree', () => {
    expect(priorityFor({ riskLevel: 'low', crisisClassification: 'SELF_HARM' })).toBe('URGENT')
    expect(priorityFor({ riskLevel: 'high', crisisClassification: null })).toBe('HIGH')
  })

  it('is case-insensitive, because these are free-text snapshots', () => {
    expect(priorityFor({ riskLevel: 'URGENT', crisisClassification: null })).toBe('URGENT')
    expect(priorityFor({ riskLevel: 'Urgent', crisisClassification: null })).toBe('URGENT')
  })

  // An unassessed case is not a safe case. It is a case nobody has looked at.
  it('does not treat an unknown or missing assessment as low risk', () => {
    expect(priorityFor({ riskLevel: null, crisisClassification: null })).toBe('NORMAL')
    expect(priorityFor({ riskLevel: 'banana', crisisClassification: null })).toBe('NORMAL')
  })
})

describe('dueAtFor', () => {
  it('gives an urgent case the shortest clock', () => {
    expect(SLA_MINUTES.URGENT).toBeLessThan(SLA_MINUTES.HIGH)
    expect(SLA_MINUTES.HIGH).toBeLessThan(SLA_MINUTES.NORMAL)
  })

  it('counts from the moment it was asked for, not from now', () => {
    const asked = new Date('2026-09-14T10:00:00Z')
    expect(dueAtFor('URGENT', asked).getTime()).toBe(
      asked.getTime() + SLA_MINUTES.URGENT * 60_000
    )
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest __tests__/review-priority.test.ts`
Expected: FAIL — cannot resolve `@/lib/reviews/priority`.

- [ ] **Step 3: Add the schema fields**

In `model HumanReview`:

```prisma
  /// Derived from the case's own assessment when the request is made, then
  /// frozen. Recomputing it later would let a case quietly change places in the
  /// queue after a reviewer had already sized their day around it.
  priority ReviewPriority @default(NORMAL)
  /// When this should have been answered by. Stored rather than computed so a
  /// later change to the SLA does not silently restate how late the queue was.
  dueAt    DateTime       @db.Timestamptz(6)
```

Add the enum above the model:

```prisma
/// How long a request can wait. Read from the assistant's own assessment of the
/// case at the moment a human was asked for.
enum ReviewPriority {
  URGENT
  HIGH
  NORMAL
}
```

Add `@@index([status, priority, dueAt])` — the queue view reads exactly this.

- [ ] **Step 4: Migration**

`dueAt` is `NOT NULL` with no default, and rows exist. Backfill it from `createdAt` plus the NORMAL window before adding the constraint. Write `prisma/migrations/20260914010000_review_priority/migration.sql` by hand, following the shape of Task 1's.

- [ ] **Step 5: Write the module**

Create `src/lib/reviews/priority.ts`. `SLA_MINUTES` is `{ URGENT: 60, HIGH: 240, NORMAL: 1440 }`. `priorityFor` maps both signals to a priority and takes the higher; treat any `crisisClassification` that is non-null and not an explicitly benign value as at least HIGH, and the self-harm and violence classifications as URGENT. Read what `src/app/api/chatrestore/chat/route.ts` actually writes into `crisisClassification` before choosing the values you match on — do not invent a vocabulary.

- [ ] **Step 6: Run, then commit**

```bash
npx jest __tests__/review-priority.test.ts && npx jest && npm run typecheck
git commit -m "Order the review queue by danger rather than arrival"
```

---

### Task 3: Stop the queue's readers carrying identity

Three readers join `User` straight onto `CovenantCaseProfile`, putting a name and an email beside `riskLevel`, `crisisClassification`, `assessmentData` and `knownFacts`. The model's own comment says `subjectId` exists so this can be reviewed without identity.

**Files:**
- Modify: `src/app/api/admin/escalations/route.ts`
- Modify: `src/app/api/admin/reviews/route.ts`
- Modify: `src/app/admin/chatrestore-cases/page.tsx`
- Create: `src/lib/reviews/queue.ts`
- Test: `__tests__/review-queue.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces: `listQueue(filter: { status?: ReviewStatus }): Promise<QueueRow[]>` where `QueueRow` carries `id`, `subjectRef`, `priority`, `status`, `dueAt`, `createdAt`, `riskLevel`, and `brief` — and no name, email or `userId`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/review-queue.test.ts`, mocking `@/lib/prisma` in the style of `__tests__/platform-consent.test.ts`. The load-bearing assertions:

```ts
// The whole point of the task. A reviewer working the list has no need of a
// name, and a staff account that is compromised should yield pseudonymous
// clinical content rather than identified clinical content.
it('never selects a name, an email or a userId', async () => {
  await listQueue({})
  const select = (prisma.humanReview.findMany as jest.Mock).mock.calls[0][0]
  const serialised = JSON.stringify(select)
  expect(serialised).not.toMatch(/firstName|lastName|email/)
  expect(serialised).not.toMatch(/"user"\s*:/)
})

it('returns no identifying field on any row', async () => {
  // Arrange a row whose caseProfile carries a user relation, and assert the
  // mapped output has no key that could hold one.
})
```

Write the second one so it would fail if `listQueue` spread the Prisma row through. A test that only inspects the `select` passes the day someone adds an `include`.

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest __tests__/review-queue.test.ts`
Expected: FAIL — cannot resolve `@/lib/reviews/queue`.

- [ ] **Step 3: Write `listQueue`**

One function, explicit `select` (never `include` of `user`, never a bare spread), ordered by `priority` then `dueAt`. `subjectRef` is the case's `subjectId` — the pseudonym, not the `userId`. If `subjectId` is null on a legacy row, return the review id rather than falling back to anything identifying, and say so in a comment.

- [ ] **Step 4: Route the three readers through it**

Replace the query in all three call sites. `src/app/admin/chatrestore-cases/page.tsx` currently does `user: true` — the whole row — and renders it; you will need to change what it renders too, not only what it fetches. Where the page genuinely needs to address a person, it now links to the reveal built in Task 4 rather than printing a name.

- [ ] **Step 5: Full suite, typecheck, commit**

```bash
npx jest && npm run typecheck
git commit -m "Stop the review queue carrying identity beside clinical content"
```

---

### Task 4: Make identity a deliberate, logged act

A reviewer sometimes does need to know who they are speaking to. That is a reason to log the reveal, not a reason to print it on a list.

**Files:**
- Modify: `prisma/schema.prisma` (add `model CaseAccessEvent`)
- Create: `prisma/migrations/20260914020000_case_access_log/migration.sql`
- Create: `src/lib/reviews/reveal.ts`
- Create: `src/app/api/admin/reviews/[reviewId]/identity/route.ts`
- Modify: `src/lib/residency/classification.ts`
- Test: `__tests__/review-reveal.test.ts`, `__tests__/case-access-log.integration.test.ts`

**Interfaces:**
- Produces: `model CaseAccessEvent`; `revealIdentity(input: { reviewId: string; staffUserId: string; reason: string; ipAddress: string | null; userAgent: string | null }): Promise<{ firstName, lastName, email }>`.

- [ ] **Step 1: Add the model**

Append-only, by trigger, following `business_associate_agreements_immutable` in `prisma/migrations/20260913010000_business_associate_ledger/migration.sql` — but with no revocation exception, so the trigger refuses every UPDATE and DELETE. Carry: `reviewId`, `subjectId`, `staffUserId`, `reason` (bounded, required — a reveal with no stated reason is not accountable), `ipAddress` `VarChar(45)`, `userAgent` `VarChar(300)`, `createdAt`. Index `[subjectId, createdAt]` so an accounting of who accessed one person's case is one query.

Classify it in `src/lib/residency/classification.ts` — read the file's own rule; it names both a member and a staff member.

- [ ] **Step 2: Migration, applied and checked**

Same procedure as Task 1. `npm run db:check` after.

- [ ] **Step 3: Write `revealIdentity`**

The log write and the lookup happen in one transaction, log first. If the log write fails the identity is not returned — an access that cannot be accounted for must not happen. Use `clientIpFrom` / `userAgentFrom` from `src/lib/client-headers.ts` at the route, not raw headers; those columns are the same widths and the same failure applies.

- [ ] **Step 4: The route**

`POST /api/admin/reviews/[reviewId]/identity`, STAFF/ADMIN/SUPER_ADMIN only, Zod-validated `reason` (min 10 characters — "because" is not a reason), rate limited. Returns the three identity fields and nothing else.

- [ ] **Step 5: Tests**

Unit: a failed log write means no identity returned; a reason shorter than the minimum is a 400 with no log row and no lookup; a non-staff caller is 401. Integration: the append-only trigger refuses an UPDATE and a DELETE, and admits an INSERT.

- [ ] **Step 6: Commit**

```bash
git commit -m "Make revealing a member's identity a logged act"
```

---

### Task 5: Write the brief the reviewer actually reads

`submittedSummary` is a string the browser sent. It is displayed as the member's account of their marriage, and a reviewer reads it as one. Keep it — relabelled as the member's own request, which is what it is — and put a generated brief in the summary position.

**Files:**
- Modify: `prisma/schema.prisma` (`HumanReview`)
- Create: `prisma/migrations/20260914030000_case_brief/migration.sql`
- Create: `src/lib/reviews/brief.ts`
- Modify: `src/app/api/chatrestore/request-review/route.ts`
- Test: `__tests__/review-brief.test.ts`

**Interfaces:**
- Produces: `buildCaseBrief(profile): Promise<{ text: string; generatedAt: Date; model: string }>`; `HumanReview.briefText`, `HumanReview.briefGeneratedAt`, `HumanReview.briefModel`.

- [ ] **Step 1: Write the failing test first, and make it about what the brief must NOT contain**

The brief is read by staff and describes a marriage in crisis. Assert it carries the case's risk level, crisis classification, active pathway and the shape of its known facts — and assert it contains no name, no email and no `userId`, by seeding a profile whose related user has a distinctive name and asserting that string is absent. Assert it is plain ASCII.

- [ ] **Step 2: Watch it fail, then write `buildCaseBrief`**

Generate from the case record. If you use the model for prose, the inputs must be the pseudonymous fields only, and the prompt must forbid inventing facts not present in them; `src/app/api/chatrestore/chat/route.ts` is the precedent for how this codebase calls `generateObject` with a strict schema. If generation fails, fall back to a deterministic, structured rendering of the same fields rather than to the member's own note — a brief that is plain is fine, a brief that is actually a browser-supplied string is the defect being closed.

Store `briefModel` and `briefGeneratedAt` so a brief can be told apart from a later one, the way `RestorationPlan.generationNotes` already does.

- [ ] **Step 3: Generate it at request time**

In `src/app/api/chatrestore/request-review/route.ts`, build the brief when the review is created, alongside `priority` and `dueAt` from Task 2. Keep `submittedSummary` as the member's note. If brief generation throws, still create the review — a member asking for help must not be blocked by a model call — and leave `briefText` null, with the queue rendering "brief unavailable" rather than falling through to the note.

- [ ] **Step 4: Tests, full suite, commit**

```bash
npx jest && npm run typecheck
git commit -m "Give the reviewer a brief the system wrote"
```

---

### Task 6: One creation path, one claim, one completion

**Files:**
- Delete: `src/app/actions/escalation.ts`
- Modify: `src/components/chatrestore/HumanEscalationButton.tsx`
- Create: `src/app/api/admin/reviews/[reviewId]/claim/route.ts`
- Create: `src/app/api/admin/reviews/[reviewId]/complete/route.ts`
- Modify: `src/app/api/admin/escalations/route.ts` (PATCH)
- Test: `__tests__/review-claim-route.test.ts`

- [ ] **Step 1: Collapse the two creation paths**

`src/app/actions/escalation.ts` and `POST /api/chatrestore/request-review` both create a `HumanReview`. The route now derives the subject from the session, bounds the note, rate limits, and refuses a duplicate while one is pending; the server action does none of that except ownership. Point `HumanEscalationButton` at the route and delete the action. An ungated twin beside a gated function is how the gap reappears.

- [ ] **Step 2: Claim and complete**

Both routes read the current status, call `assertTransition` from Task 1, and write the new status with its timestamps in one `update` whose `where` includes the expected current status — so two reviewers clicking claim at the same moment means one of them gets a miss rather than both believing they own it. Write a test that pins that: two concurrent claims, one wins.

- [ ] **Step 3: Fix the PATCH that takes an arbitrary string**

`PATCH /api/admin/escalations` writes an unvalidated client string into `CovenantCaseProfile.escalationStatus`. Either validate it against a fixed set, or — better — delete the endpoint if the queue routes above now cover it. Check its callers first and say which you did.

- [ ] **Step 4: Full suite, typecheck, commit**

---

### Task 7: The queue a person actually works

**Files:**
- Create: `src/app/staff/dashboard/reviews/page.tsx`
- Create: `src/components/reviews/QueueTable.tsx`
- Create: `src/components/reviews/RevealIdentityButton.tsx`
- Modify: `src/app/staff/dashboard/page.tsx`
- Test: `__tests__/queue-table.test.tsx`

- [ ] **Step 1: The list**

Server component reading `listQueue` from Task 3. Columns: priority, how overdue (from `dueAt`), risk level, the brief's first line, and when it was asked for. No names. An overdue urgent row must be visibly distinct without relying on colour alone.

- [ ] **Step 2: Claim, complete and reveal**

Client components posting to the Task 6 and Task 4 routes. The reveal asks for a reason before it will send, because the route requires one — do not let the UI discover that with a 400.

- [ ] **Step 3: Wire the dashboard card**

`src/app/staff/dashboard/page.tsx` counts `status: 'PENDING'` and links to `/admin/chatrestore-cases`. Point it at the new queue and count what is overdue as well as what is pending — a queue with nothing overdue is a different day from one with nine.

- [ ] **Step 4: Verify against the user's dev server on port 3001**

Do not start a second one. Confirm the queue renders, a claim moves a row, and the reveal writes a `CaseAccessEvent`.

- [ ] **Step 5: Full suite, typecheck, commit**

---

## Verification

1. `npx jest` green; `npm run typecheck` clean; `npm run db:check` no drift.
2. `docker exec myvow-pg psql -U postgres -d byhigm -tAc 'SELECT status, count(*) FROM human_reviews GROUP BY 1;'` shows only enum values.
3. A reviewer can work the queue end to end without a name appearing anywhere, and revealing one writes exactly one `case_access_events` row that cannot then be edited or deleted.
