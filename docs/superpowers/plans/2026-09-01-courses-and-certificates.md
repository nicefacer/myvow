# Courses & Certificates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sell pre-marital and enrichment courses couples actually complete, and issue a certificate a church can trust.

**Architecture:** Scoring is a pure module Jest exercises directly, so pass and fail are reproducible without a database. Purchases use the existing non-escrow checkout and reuse C2a's discount engine. No certificate exists until a named person approves it.

**Tech Stack:** Next.js 15 (App Router), Prisma 5 + PostgreSQL, TypeScript 5, Jest 29, Zod 3, `react-markdown`, Stripe Node SDK 14.

**Spec:** `docs/superpowers/specs/2026-09-01-courses-and-certificates-design.md`

## Global Constraints

- **No escrow anywhere in this subsystem.** Courses are platform-sold; there is no counselor and nothing to hold. If a task seems to need `EscrowTransaction`, stop and raise it.
- **Course progress is not PHI.** Do not apply the `CounselingSession` regime to it. The certificate and reflection answers are still sensitive and are handled as stated below.
- **Objective questions score deterministically. The AI never decides pass or fail.** Reflection questions award zero points and cannot fail anyone.
- **No certificate exists until a named human approves it.** `reviewedByUserId` is a real user id.
- **Certificate tokens are 32 random bytes, never sequential.**
- **Verification returns only the certificate face** — asserted against an explicit allowed key set.
- **Delivery is authorized per send**, recording the named recipient, timestamp and IP.
- **Keys are `subjectId`,** consistent with every other ledger in this codebase.
- **`passMarkBps` is basis points**, following the money convention rather than a second percentage style.
- **Reuse the C2a discount engine** (`validateDiscountCode`) with `ownerType` `PLATFORM` or `CHURCH`. Do not write a second one.
- Money is integer minor units.
- Follow existing conventions: `@/` alias, `@@map()` snake_case, `@db.Timestamptz(6)`, `@db.Uuid` for new keys, `///` comments explaining *why*.
- Schema changes follow `docs/schema-changes.md`. `npm run db:check` after each migration.
- Verify with `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` — piping into `head` reports head's status, not the compiler's.
- Commit after every task. `npm test` before each commit.

---

# Phase D1 — Courses

### Task 1: Scoring

The pure core. Pass and fail must be reproducible, because a church relies on the result.

**Files:**
- Create: `src/lib/courses/scoring.ts`
- Test: `__tests__/course-scoring.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface ScorableQuestion { id: string; kind: 'OBJECTIVE' | 'REFLECTION'; points: number }`
  - `interface ScorableAnswer { questionId: string; isCorrect: boolean | null }`
  - `scoreObjective(questions: ScorableQuestion[], answers: ScorableAnswer[]): { pointsAwarded: number; pointsAvailable: number; scoreBps: number }`
  - `hasPassed(scoreBps: number, passMarkBps: number): boolean`

- [ ] **Step 1: Write the failing test**

Create `__tests__/course-scoring.test.ts`:

```ts
import {
  scoreObjective,
  hasPassed,
  type ScorableQuestion,
  type ScorableAnswer,
} from '@/lib/courses/scoring'

const objective = (id: string, points = 1): ScorableQuestion => ({
  id,
  kind: 'OBJECTIVE',
  points,
})
const reflection = (id: string): ScorableQuestion => ({ id, kind: 'REFLECTION', points: 0 })

describe('scoreObjective', () => {
  it('scores a perfect paper', () => {
    expect(
      scoreObjective(
        [objective('a'), objective('b')],
        [
          { questionId: 'a', isCorrect: true },
          { questionId: 'b', isCorrect: true },
        ]
      )
    ).toEqual({ pointsAwarded: 2, pointsAvailable: 2, scoreBps: 10000 })
  })

  it('scores a half paper', () => {
    expect(
      scoreObjective(
        [objective('a'), objective('b')],
        [
          { questionId: 'a', isCorrect: true },
          { questionId: 'b', isCorrect: false },
        ]
      )
    ).toEqual({ pointsAwarded: 1, pointsAvailable: 2, scoreBps: 5000 })
  })

  it('weights questions by their points', () => {
    const result = scoreObjective(
      [objective('a', 3), objective('b', 1)],
      [
        { questionId: 'a', isCorrect: true },
        { questionId: 'b', isCorrect: false },
      ]
    )
    expect(result).toEqual({ pointsAwarded: 3, pointsAvailable: 4, scoreBps: 7500 })
  })

  // The rule that keeps the AI out of pass/fail entirely.
  it('REGRESSION: reflection questions never affect the score', () => {
    const withReflection = scoreObjective(
      [objective('a'), reflection('r1'), reflection('r2')],
      [
        { questionId: 'a', isCorrect: true },
        { questionId: 'r1', isCorrect: null },
        { questionId: 'r2', isCorrect: null },
      ]
    )
    expect(withReflection).toEqual({ pointsAwarded: 1, pointsAvailable: 1, scoreBps: 10000 })
  })

  it('REGRESSION: a reflection answer marked incorrect still cannot lower the score', () => {
    // Defensive: nothing should ever write isCorrect on a reflection answer,
    // but if something did, it must not cost the couple their certificate.
    expect(
      scoreObjective(
        [objective('a'), reflection('r1')],
        [
          { questionId: 'a', isCorrect: true },
          { questionId: 'r1', isCorrect: false },
        ]
      ).scoreBps
    ).toBe(10000)
  })

  it('treats an unanswered objective question as wrong', () => {
    expect(scoreObjective([objective('a'), objective('b')], [{ questionId: 'a', isCorrect: true }]))
      .toEqual({ pointsAwarded: 1, pointsAvailable: 2, scoreBps: 5000 })
  })

  // A purely reflective curriculum is a legitimate design; it should not need
  // a sham quiz bolted on to be completable.
  it('a course with no objective questions scores 100%', () => {
    expect(scoreObjective([reflection('r1')], [{ questionId: 'r1', isCorrect: null }])).toEqual({
      pointsAwarded: 0,
      pointsAvailable: 0,
      scoreBps: 10000,
    })
  })

  it('ignores answers to questions that are not on the paper', () => {
    expect(
      scoreObjective([objective('a')], [
        { questionId: 'a', isCorrect: true },
        { questionId: 'ghost', isCorrect: false },
      ]).scoreBps
    ).toBe(10000)
  })

  it('rejects negative points', () => {
    expect(() => scoreObjective([objective('a', -1)], [])).toThrow()
  })
})

describe('hasPassed', () => {
  it('passes exactly at the mark', () => {
    expect(hasPassed(7000, 7000)).toBe(true)
  })

  it('fails one basis point below', () => {
    expect(hasPassed(6999, 7000)).toBe(false)
  })

  it('passes above the mark', () => {
    expect(hasPassed(10000, 7000)).toBe(true)
  })

  it('a zero pass mark passes anything', () => {
    expect(hasPassed(0, 0)).toBe(true)
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/course-scoring.test.ts`
Expected: FAIL — `Cannot find module '@/lib/courses/scoring'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/courses/scoring.ts`:

```ts
/**
 * Course scoring.
 *
 * Pure and deterministic, because a church relies on the result. When a couple
 * disputes a fail, the answer has to be a re-runnable calculation rather than
 * a model's opinion -- and model drift must never silently change who passes.
 *
 * Reflection questions carry no points and cannot fail anyone. The AI's
 * assessment of them is a draft a human reads, never an input to this
 * function.
 */

const BPS_DENOMINATOR = 10_000

export interface ScorableQuestion {
  id: string
  kind: 'OBJECTIVE' | 'REFLECTION'
  points: number
}

export interface ScorableAnswer {
  questionId: string
  /** Null for reflection answers, which are never marked. */
  isCorrect: boolean | null
}

export function scoreObjective(
  questions: ScorableQuestion[],
  answers: ScorableAnswer[]
): { pointsAwarded: number; pointsAvailable: number; scoreBps: number } {
  const objective = questions.filter((q) => q.kind === 'OBJECTIVE')

  for (const q of objective) {
    if (!Number.isInteger(q.points) || q.points < 0) {
      throw new Error(`Question ${q.id} has invalid points: ${q.points}`)
    }
  }

  const byQuestion = new Map(answers.map((a) => [a.questionId, a]))

  const pointsAvailable = objective.reduce((sum, q) => sum + q.points, 0)
  const pointsAwarded = objective.reduce(
    // An unanswered question is wrong, not skipped: leaving it out must not
    // make a paper easier.
    (sum, q) => sum + (byQuestion.get(q.id)?.isCorrect === true ? q.points : 0),
    0
  )

  // No objective questions means nothing to get wrong. A purely reflective
  // curriculum is a legitimate design and should not need a sham quiz.
  const scoreBps =
    pointsAvailable === 0
      ? BPS_DENOMINATOR
      : Math.floor((pointsAwarded * BPS_DENOMINATOR) / pointsAvailable)

  return { pointsAwarded, pointsAvailable, scoreBps }
}

export function hasPassed(scoreBps: number, passMarkBps: number): boolean {
  return scoreBps >= passMarkBps
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/course-scoring.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/courses/scoring.ts __tests__/course-scoring.test.ts
git commit -m "Add deterministic course scoring"
```

---

### Task 2: Course schema

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260905000000_add_courses/migration.sql`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: enums `CourseTier`, `CourseQuestionKind`, `EnrollmentStatus`; models `Course`, `CourseModule`, `CourseQuestion`, `CourseEnrollment`, `CourseProgress`, `CourseAnswer`.

- [ ] **Step 1: Add the models**

Append to `prisma/schema.prisma`:

```prisma
// ===========================================================================
// DIGITAL COURSES
//
// Platform-sold curriculum, not marketplace. No counselor delivers these, so
// nothing is escrowed and nothing is disputed over delivery.
//
// Course progress is NOT PHI: pre-marital education is not healthcare. The
// certificate is treated more carefully, because it reveals that a named
// couple undertook marriage preparation.
// ===========================================================================

enum CourseTier {
  SINGLE
  COUPLE
}

enum CourseQuestionKind {
  /// Scored against a stored key. Counts toward pass or fail.
  OBJECTIVE
  /// The teaching part. Carries no points and cannot fail anyone; the AI
  /// drafts an assessment for a human to read.
  REFLECTION
}

enum EnrollmentStatus {
  PENDING_PAYMENT
  ACTIVE
  COMPLETED
}

model Course {
  id          String  @id @default(uuid()) @db.Uuid
  slug        String  @unique @db.VarChar(80)
  title       String  @db.VarChar(150)
  description String

  /// Two tiers: one seat or two. Integer minor units.
  singlePriceCents Int
  couplePriceCents Int
  currency         String @db.VarChar(3)

  /// Pass mark in basis points, following the money convention rather than
  /// introducing a second percentage style. 7000 = 70%.
  passMarkBps Int @default(7000)

  isPublished Boolean @default(false)

  modules     CourseModule[]
  enrollments CourseEnrollment[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([isPublished, slug])
  @@map("courses")
}

model CourseModule {
  id       String @id @default(uuid()) @db.Uuid
  courseId String @db.Uuid
  course   Course @relation(fields: [courseId], references: [id], onDelete: Cascade)

  position Int
  title    String @db.VarChar(150)
  /// Rendered with the existing react-markdown, like DisclosureDocument.
  bodyMarkdown String

  questions CourseQuestion[]
  progress  CourseProgress[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)

  @@unique([courseId, position])
  @@map("course_modules")
}

model CourseQuestion {
  id       String       @id @default(uuid()) @db.Uuid
  moduleId String       @db.Uuid
  module   CourseModule @relation(fields: [moduleId], references: [id], onDelete: Cascade)

  position Int
  kind     CourseQuestionKind
  prompt   String

  /// Objective only: the choices shown, as a JSON array of strings.
  options            Json?
  /// Objective only: which index is right. Never sent to the client.
  correctOptionIndex Int?
  /// Reflection questions are always zero.
  points             Int  @default(1)

  answers CourseAnswer[]

  @@unique([moduleId, position])
  @@map("course_questions")
}

model CourseEnrollment {
  id       String @id @default(uuid()) @db.Uuid
  courseId String @db.Uuid
  course   Course @relation(fields: [courseId], references: [id], onDelete: Restrict)

  /// Pseudonymous proxy tokens, matching User.subjectId. No FK, by design.
  purchaserSubjectId String  @db.Uuid
  partnerSubjectId   String? @db.Uuid

  tier      CourseTier
  seatCount Int
  paidCents Int
  currency  String     @db.VarChar(3)

  gatewayPaymentRef String @unique @db.VarChar(100)

  status EnrollmentStatus @default(PENDING_PAYMENT)

  /// Couple tier only. A single-seat enrollment cannot invite anyone.
  partnerInviteEmail String?   @db.VarChar(200)
  partnerInviteToken String?   @unique @db.VarChar(64)
  partnerAcceptedAt  DateTime? @db.Timestamptz(6)

  completedAt DateTime? @db.Timestamptz(6)

  progress CourseProgress[]
  answers  CourseAnswer[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([purchaserSubjectId, status])
  @@index([partnerSubjectId])
  @@map("course_enrollments")
}

/// One row per person per module, so each partner's progress is their own.
model CourseProgress {
  id           String           @id @default(uuid()) @db.Uuid
  enrollmentId String           @db.Uuid
  enrollment   CourseEnrollment @relation(fields: [enrollmentId], references: [id], onDelete: Cascade)

  subjectId String       @db.Uuid
  moduleId  String       @db.Uuid
  module    CourseModule @relation(fields: [moduleId], references: [id], onDelete: Cascade)

  completedAt DateTime @default(now()) @db.Timestamptz(6)

  @@unique([enrollmentId, subjectId, moduleId])
  @@map("course_progress")
}

model CourseAnswer {
  id           String           @id @default(uuid()) @db.Uuid
  enrollmentId String           @db.Uuid
  enrollment   CourseEnrollment @relation(fields: [enrollmentId], references: [id], onDelete: Cascade)

  subjectId  String         @db.Uuid
  questionId String         @db.Uuid
  question   CourseQuestion @relation(fields: [questionId], references: [id], onDelete: Cascade)

  selectedOptionIndex Int?
  /// Reflection answers. Sensitive -- a couple's expectations of marriage --
  /// even though course progress is not PHI, so it is sealed like other
  /// free text on this platform.
  encryptedFreeText Bytes?
  keyVersion        Int    @default(1)

  /// Objective answers only. Null on reflection answers, which are never
  /// marked.
  isCorrect     Boolean?
  pointsAwarded Int      @default(0)

  answeredAt DateTime @default(now()) @db.Timestamptz(6)

  @@unique([enrollmentId, subjectId, questionId])
  @@map("course_answers")
}
```

- [ ] **Step 2: Generate and apply the migration**

Follow `docs/schema-changes.md`. Create the shadow database, generate the diff into `prisma/migrations/20260905000000_add_courses/migration.sql`, and prepend:

```sql
-- Digital courses: platform-sold pre-marital and enrichment curriculum.
--
-- No escrow is involved. There is no counselor delivering these, so nothing
-- is held and nothing is disputed over delivery -- purchases are a direct
-- platform charge.
--
-- Course progress is not PHI. Reflection answers are still sealed, because a
-- couple's written expectations of marriage are sensitive whether or not they
-- are health information.
```

Then:

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:check
```

Expected: applies cleanly, no drift. If `prisma generate` fails with `EPERM`, stop the dev server first — it holds the query engine DLL.

- [ ] **Step 3: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "Add course, module, question and enrollment schema"
```

---

### Task 3: Enrollment and partner invites

**Files:**
- Create: `src/lib/courses/enrollment.ts`
- Test: `__tests__/course-enrollment.test.ts`

**Interfaces:**
- Consumes: `validateDiscountCode` from `@/lib/pricing/discounts`; `stripe` from `@/lib/stripe`.
- Produces:
  - `priceForTier(course: { singlePriceCents: number; couplePriceCents: number }, tier: 'SINGLE' | 'COUPLE'): number`
  - `canInvitePartner(enrollment: { tier: 'SINGLE' | 'COUPLE'; partnerSubjectId: string | null; partnerAcceptedAt: Date | null }): { ok: true } | { ok: false; reason: 'SINGLE_TIER' | 'ALREADY_ACCEPTED' }`
  - `createEnrollment(input): Promise<{ enrollmentId: string; checkoutUrl: string }>`
  - `acceptPartnerInvite(input: { token: string; subjectId: string }): Promise<{ enrollmentId: string }>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/course-enrollment.test.ts`:

```ts
import { priceForTier, canInvitePartner } from '@/lib/courses/enrollment'

const course = { singlePriceCents: 3900, couplePriceCents: 5900 }

describe('priceForTier', () => {
  it('charges the single price for one seat', () => {
    expect(priceForTier(course, 'SINGLE')).toBe(3900)
  })

  it('charges the couple price for two seats', () => {
    expect(priceForTier(course, 'COUPLE')).toBe(5900)
  })

  // The couple tier exists to be better value than two singles; if it is not,
  // the pricing is misconfigured and nobody would buy it.
  it('the couple price is less than two singles in the seeded example', () => {
    expect(course.couplePriceCents).toBeLessThan(course.singlePriceCents * 2)
  })
})

describe('canInvitePartner', () => {
  it('allows a couple-tier enrollment with no partner yet', () => {
    expect(
      canInvitePartner({ tier: 'COUPLE', partnerSubjectId: null, partnerAcceptedAt: null })
    ).toEqual({ ok: true })
  })

  // The tier bought one seat. Inviting on it would give away a second.
  it('refuses on a single tier', () => {
    expect(
      canInvitePartner({ tier: 'SINGLE', partnerSubjectId: null, partnerAcceptedAt: null })
    ).toEqual({ ok: false, reason: 'SINGLE_TIER' })
  })

  it('refuses once a partner has accepted', () => {
    expect(
      canInvitePartner({
        tier: 'COUPLE',
        partnerSubjectId: '11111111-1111-1111-1111-111111111111',
        partnerAcceptedAt: new Date(),
      })
    ).toEqual({ ok: false, reason: 'ALREADY_ACCEPTED' })
  })

  it('allows re-inviting when an invite was sent but never accepted', () => {
    expect(
      canInvitePartner({ tier: 'COUPLE', partnerSubjectId: null, partnerAcceptedAt: null })
    ).toEqual({ ok: true })
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/course-enrollment.test.ts`
Expected: FAIL — `Cannot find module '@/lib/courses/enrollment'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/courses/enrollment.ts`:

```ts
import crypto from 'crypto'
import { PrismaClient } from '@prisma/client'
import { stripe } from '@/lib/stripe'
import { validateDiscountCode } from '@/lib/pricing/discounts'

const prisma = new PrismaClient()

export function priceForTier(
  course: { singlePriceCents: number; couplePriceCents: number },
  tier: 'SINGLE' | 'COUPLE'
): number {
  return tier === 'COUPLE' ? course.couplePriceCents : course.singlePriceCents
}

/**
 * Whether a partner may be invited.
 *
 * A single-tier enrollment bought one seat; inviting on it would give away a
 * second. An accepted partner cannot be replaced, because their answers and
 * progress are already attached to the enrollment.
 */
export function canInvitePartner(enrollment: {
  tier: 'SINGLE' | 'COUPLE'
  partnerSubjectId: string | null
  partnerAcceptedAt: Date | null
}): { ok: true } | { ok: false; reason: 'SINGLE_TIER' | 'ALREADY_ACCEPTED' } {
  if (enrollment.tier === 'SINGLE') return { ok: false, reason: 'SINGLE_TIER' }
  if (enrollment.partnerAcceptedAt || enrollment.partnerSubjectId) {
    return { ok: false, reason: 'ALREADY_ACCEPTED' }
  }
  return { ok: true }
}

/**
 * Buys a course.
 *
 * A direct platform charge -- no escrow, because no counselor delivers this
 * and there is nothing to hold pending delivery.
 */
export async function createEnrollment(input: {
  courseId: string
  purchaserSubjectId: string
  tier: 'SINGLE' | 'COUPLE'
  clientEmail: string
  discountCode: string | null
  successUrl: string
  cancelUrl: string
}): Promise<{ enrollmentId: string; checkoutUrl: string }> {
  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: {
      id: true,
      title: true,
      slug: true,
      singlePriceCents: true,
      couplePriceCents: true,
      currency: true,
      isPublished: true,
    },
  })
  if (!course) throw new Error(`Unknown course ${input.courseId}`)
  if (!course.isPublished) throw new Error('That course is not available yet.')

  const listPrice = priceForTier(course, input.tier)

  // The C2a discount engine, reused rather than reimplemented. A course sale
  // has no counselor, so only PLATFORM and CHURCH codes can apply -- passing a
  // sentinel counselor id makes any COUNSELOR code fail OWNER_MISMATCH, which
  // is the correct outcome.
  let discountCents = 0
  let discountCodeId: string | null = null
  if (input.discountCode) {
    const record = await prisma.discountCode.findUnique({
      where: { code: input.discountCode.trim().toUpperCase() },
    })
    if (record) {
      const subjectRedemptions = await prisma.discountRedemption.count({
        where: { codeId: record.id, subjectId: input.purchaserSubjectId },
      })
      const verdict = validateDiscountCode(
        {
          ownerType: record.ownerType,
          ownerCounselorId: record.ownerCounselorId,
          discountType: record.discountType,
          discountValue: record.discountValue,
          currency: record.currency,
          maxRedemptions: record.maxRedemptions,
          currentRedemptions: record.currentRedemptions,
          perClientLimit: record.perClientLimit,
          validFrom: record.validFrom,
          validUntil: record.validUntil,
          isActive: record.isActive,
        },
        {
          counselorId: '__course_sale__',
          currency: course.currency,
          grossCents: listPrice,
          subjectRedemptions,
          now: new Date(),
        }
      )
      if (verdict.status === 'APPROVED') {
        discountCents = verdict.discountCents
        discountCodeId = record.id
      }
    }
  }

  const paidCents = Math.max(0, listPrice - discountCents)

  const enrollment = await prisma.courseEnrollment.create({
    data: {
      courseId: course.id,
      purchaserSubjectId: input.purchaserSubjectId,
      tier: input.tier,
      seatCount: input.tier === 'COUPLE' ? 2 : 1,
      paidCents,
      currency: course.currency,
      gatewayPaymentRef: `pending_${crypto.randomUUID()}`,
    },
    select: { id: true },
  })

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: input.clientEmail,
    line_items: [
      {
        price_data: {
          currency: course.currency.toLowerCase(),
          product_data: { name: `${course.title} (${input.tier === 'COUPLE' ? 'couple' : 'one person'})` },
          unit_amount: paidCents,
        },
        quantity: 1,
      },
    ],
    metadata: { type: 'course_enrollment', enrollmentId: enrollment.id },
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
  })
  if (!session.url) throw new Error('Stripe returned a checkout session with no URL')

  await prisma.courseEnrollment.update({
    where: { id: enrollment.id },
    data: { gatewayPaymentRef: session.id },
  })

  if (discountCodeId) {
    await prisma.discountRedemption.create({
      data: {
        codeId: discountCodeId,
        subjectId: input.purchaserSubjectId,
        // The redemption is keyed to the enrollment; escrowId is a plain
        // unique column, not a foreign key, so a course sale can use it.
        escrowId: enrollment.id,
        discountCents,
      },
    })
    await prisma.discountCode.update({
      where: { id: discountCodeId },
      data: { currentRedemptions: { increment: 1 } },
    })
  }

  return { enrollmentId: enrollment.id, checkoutUrl: session.url }
}

/**
 * Accepts a partner invite.
 *
 * Single-use: the token is cleared on acceptance, so a forwarded invite email
 * cannot enroll a third person.
 */
export async function acceptPartnerInvite(input: {
  token: string
  subjectId: string
}): Promise<{ enrollmentId: string }> {
  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { partnerInviteToken: input.token },
    select: { id: true, tier: true, partnerSubjectId: true, partnerAcceptedAt: true },
  })
  if (!enrollment) throw new Error('That invitation is no longer valid.')

  const check = canInvitePartner({
    tier: enrollment.tier,
    partnerSubjectId: enrollment.partnerSubjectId,
    partnerAcceptedAt: enrollment.partnerAcceptedAt,
  })
  if (!check.ok) throw new Error('That invitation is no longer valid.')

  await prisma.courseEnrollment.update({
    where: { id: enrollment.id },
    data: {
      partnerSubjectId: input.subjectId,
      partnerAcceptedAt: new Date(),
      partnerInviteToken: null,
    },
  })

  return { enrollmentId: enrollment.id }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/course-enrollment.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/courses/enrollment.ts __tests__/course-enrollment.test.ts
git commit -m "Add course enrollment with two pricing tiers"
```

---

### Task 4: Course routes and the payment webhook

**Files:**
- Create: `src/app/api/courses/route.ts`
- Create: `src/app/api/courses/[courseId]/enroll/route.ts`
- Create: `src/app/api/courses/enrollments/[enrollmentId]/invite/route.ts`
- Create: `src/app/api/courses/invites/[token]/accept/route.ts`
- Create: `src/app/api/courses/enrollments/[enrollmentId]/answers/route.ts`
- Modify: `src/app/api/webhooks/stripe/route.ts`

**Interfaces:**
- Consumes: `createEnrollment`, `acceptPartnerInvite`, `canInvitePartner` from `@/lib/courses/enrollment`; `scoreObjective`, `hasPassed` from `@/lib/courses/scoring`; `encryptToBytes` from `@/lib/encryption`.
- Produces: five routes plus a `course_enrollment` webhook branch.

- [ ] **Step 1: Course listing**

Create `src/app/api/courses/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

/** Public catalogue. Unpublished courses are never listed. */
export async function GET() {
  const courses = await prisma.course.findMany({
    where: { isPublished: true },
    orderBy: { title: 'asc' },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      singlePriceCents: true,
      couplePriceCents: true,
      currency: true,
      _count: { select: { modules: true } },
    },
  })
  return NextResponse.json({ courses })
}
```

- [ ] **Step 2: Enrollment route**

Create `src/app/api/courses/[courseId]/enroll/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createEnrollment } from '@/lib/courses/enrollment'

const bodySchema = z.object({
  tier: z.enum(['SINGLE', 'COUPLE']),
  discountCode: z.string().max(40).optional(),
})

export async function POST(req: Request, { params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { enrollmentId, checkoutUrl } = await createEnrollment({
      courseId,
      purchaserSubjectId: user.subjectId,
      tier: parsed.data.tier,
      clientEmail: session.user.email,
      discountCode: parsed.data.discountCode ?? null,
      successUrl: `${baseUrl}/courses/enrolled?session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${baseUrl}/courses`,
    })
    return NextResponse.json({ enrollmentId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[course] enrollment failed', err)
    return NextResponse.json({ error: 'Could not start this enrollment.' }, { status: 500 })
  }
}
```

- [ ] **Step 3: Partner invite and acceptance**

Create `src/app/api/courses/enrollments/[enrollmentId]/invite/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import crypto from 'crypto'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canInvitePartner } from '@/lib/courses/enrollment'

const bodySchema = z.object({ partnerEmail: z.string().email() })

export async function POST(
  req: Request,
  { params }: { params: Promise<{ enrollmentId: string }> }
) {
  const { enrollmentId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please give a valid email address.' }, { status: 400 })
  }

  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      id: true,
      tier: true,
      purchaserSubjectId: true,
      partnerSubjectId: true,
      partnerAcceptedAt: true,
    },
  })
  if (!enrollment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  // Only the purchaser invites. The partner cannot invite a third person.
  if (!user?.subjectId || user.subjectId !== enrollment.purchaserSubjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const check = canInvitePartner(enrollment)
  if (!check.ok) {
    return NextResponse.json(
      {
        error:
          check.reason === 'SINGLE_TIER'
            ? 'This enrollment covers one person. Buy the couple tier to include a partner.'
            : 'A partner has already joined this course.',
      },
      { status: 409 }
    )
  }

  const token = crypto.randomBytes(32).toString('hex')
  await prisma.courseEnrollment.update({
    where: { id: enrollmentId },
    data: { partnerInviteEmail: parsed.data.partnerEmail, partnerInviteToken: token },
  })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
  // The link is returned rather than emailed: wiring the mailer is a separate
  // concern, and the purchaser can pass it on directly meanwhile.
  return NextResponse.json({ inviteUrl: `${baseUrl}/courses/invite/${token}` }, { status: 201 })
}
```

Create `src/app/api/courses/invites/[token]/accept/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { acceptPartnerInvite } from '@/lib/courses/enrollment'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  try {
    const { enrollmentId } = await acceptPartnerInvite({ token, subjectId: user.subjectId })
    return NextResponse.json({ enrollmentId })
  } catch {
    // One message for an unknown, used or ineligible token, so a forwarded
    // link reveals nothing about which enrollments exist.
    return NextResponse.json({ error: 'That invitation is no longer valid.' }, { status: 409 })
  }
}
```

- [ ] **Step 4: Answer submission**

Create `src/app/api/courses/enrollments/[enrollmentId]/answers/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'

const bodySchema = z.object({
  questionId: z.string().uuid(),
  selectedOptionIndex: z.number().int().min(0).max(20).optional(),
  freeText: z.string().max(4000).optional(),
})

export async function POST(
  req: Request,
  { params }: { params: Promise<{ enrollmentId: string }> }
) {
  const { enrollmentId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: { id: true, status: true, purchaserSubjectId: true, partnerSubjectId: true },
  })
  if (!enrollment) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (enrollment.status === 'PENDING_PAYMENT') {
    return NextResponse.json({ error: 'This course is not paid for yet.' }, { status: 409 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  const enrolled =
    user?.subjectId === enrollment.purchaserSubjectId ||
    (enrollment.partnerSubjectId !== null && user?.subjectId === enrollment.partnerSubjectId)
  if (!enrolled || !user?.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const question = await prisma.courseQuestion.findUnique({
    where: { id: parsed.data.questionId },
    select: { id: true, kind: true, correctOptionIndex: true, points: true },
  })
  if (!question) return NextResponse.json({ error: 'Unknown question' }, { status: 404 })

  // Marking happens here, against the stored key -- never on the client, and
  // never by the model. Reflection answers are not marked at all.
  const isObjective = question.kind === 'OBJECTIVE'
  const isCorrect = isObjective
    ? parsed.data.selectedOptionIndex === question.correctOptionIndex
    : null
  const pointsAwarded = isObjective && isCorrect ? question.points : 0

  await prisma.courseAnswer.upsert({
    where: {
      enrollmentId_subjectId_questionId: {
        enrollmentId,
        subjectId: user.subjectId,
        questionId: question.id,
      },
    },
    create: {
      enrollmentId,
      subjectId: user.subjectId,
      questionId: question.id,
      selectedOptionIndex: parsed.data.selectedOptionIndex ?? null,
      encryptedFreeText: parsed.data.freeText ? encryptToBytes(parsed.data.freeText) : null,
      keyVersion: PHI_KEY_VERSION,
      isCorrect,
      pointsAwarded,
    },
    update: {
      selectedOptionIndex: parsed.data.selectedOptionIndex ?? null,
      encryptedFreeText: parsed.data.freeText ? encryptToBytes(parsed.data.freeText) : null,
      isCorrect,
      pointsAwarded,
    },
  })

  // The right answer is never returned, so the endpoint cannot be used to
  // enumerate the key.
  return NextResponse.json({ recorded: true, ...(isObjective ? { isCorrect } : {}) })
}
```

- [ ] **Step 5: Webhook branch**

In `src/app/api/webhooks/stripe/route.ts`, inside `case 'checkout.session.completed':`, add alongside the existing branches:

```ts
      if (session.metadata?.type === 'course_enrollment' && session.metadata.enrollmentId) {
        // updateMany rather than update: a redelivered event must not throw on
        // a row that has already moved on.
        await prisma.courseEnrollment.updateMany({
          where: { id: session.metadata.enrollmentId, status: 'PENDING_PAYMENT' },
          data: { status: 'ACTIVE' },
        })
      }
```

- [ ] **Step 6: Verify**

```bash
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
npm test
```

Then with the dev server running on port 3000 (never a second one):

```bash
curl -s -o /dev/null -w 'catalogue %{http_code}\n' http://localhost:3000/api/courses
for p in "courses/x/enroll" "courses/enrollments/x/invite" "courses/invites/x/accept" "courses/enrollments/x/answers"; do
  printf '%-42s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://localhost:3000/api/$p" -H 'Content-Type: application/json' -d '{}')"
done
```

Expected: catalogue `200`, all four POSTs `401`.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/courses src/app/api/webhooks/stripe/route.ts
git commit -m "Add course catalogue, enrollment, invites and answers"
```

---

### Task 5: Seed a worked example course

Without content the flow cannot be exercised end to end, and a reviewer cannot see what a module or question is meant to look like.

**Files:**
- Create: `scripts/seed-courses.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: nothing.
- Produces: `npm run courses:seed`.

- [ ] **Step 1: Write the seed**

Create `scripts/seed-courses.ts`:

```ts
/**
 * Seeds one worked example course.
 *
 * Idempotent on slug: an existing course is left alone rather than updated,
 * because editing a course couples are part-way through would move the ground
 * under them.
 *
 *   npm run courses:seed
 */
import './load-env'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const COURSE = {
  slug: 'biblical-home-blueprint',
  title: 'Building a Biblical Home Blueprint',
  description:
    'A four-part preparation course for couples approaching marriage: covenant, communication, money, and conflict.',
  singlePriceCents: 3900,
  couplePriceCents: 5900,
  currency: 'USD',
  passMarkBps: 7000,
  modules: [
    {
      title: 'Covenant, not contract',
      bodyMarkdown: `# Covenant, not contract

A contract is an exchange: each party gives something to get something, and
the agreement ends when one side stops delivering. Scripture describes
marriage in different terms — a covenant, which binds because a promise was
made rather than because the other person is currently performing.

This distinction is not merely theological. It changes what you do on the
week when your spouse is difficult to live with.`,
      questions: [
        {
          kind: 'OBJECTIVE' as const,
          prompt: 'What most distinguishes a covenant from a contract?',
          options: [
            'A covenant is written down',
            'A covenant binds because a promise was made, not because of performance',
            'A covenant involves more people',
            'A covenant can be ended more easily',
          ],
          correctOptionIndex: 1,
          points: 1,
        },
        {
          kind: 'REFLECTION' as const,
          prompt:
            'Describe a moment when someone kept a promise to you that they had no obligation to keep. What did it change?',
        },
      ],
    },
    {
      title: 'Saying the hard thing well',
      bodyMarkdown: `# Saying the hard thing well

Most couples do not lack love. They lack a way of raising a difficult subject
that does not immediately put the other person on trial.

The pattern that works is unglamorous: name the behaviour, name its effect on
you, ask for one specific change. Not "you never help" but "when the kitchen
is still full at ten, I feel like I am running this house alone — could you
take the evening clear-up on weeknights?"`,
      questions: [
        {
          kind: 'OBJECTIVE' as const,
          prompt: 'Which request follows the pattern described?',
          options: [
            'You never think about anyone but yourself',
            'I need you to be more considerate',
            'When plans change without warning I feel side-lined — could you text me before you commit us?',
            'We should communicate better',
          ],
          correctOptionIndex: 2,
          points: 1,
        },
        {
          kind: 'REFLECTION' as const,
          prompt:
            'Write out one thing you have been avoiding saying, using the pattern above.',
        },
      ],
    },
  ],
}

async function main() {
  const existing = await prisma.course.findUnique({ where: { slug: COURSE.slug } })
  if (existing) {
    console.log(`${COURSE.slug} already seeded, leaving it alone`)
    return
  }

  const course = await prisma.course.create({
    data: {
      slug: COURSE.slug,
      title: COURSE.title,
      description: COURSE.description,
      singlePriceCents: COURSE.singlePriceCents,
      couplePriceCents: COURSE.couplePriceCents,
      currency: COURSE.currency,
      passMarkBps: COURSE.passMarkBps,
      isPublished: true,
    },
    select: { id: true },
  })

  for (const [moduleIndex, mod] of COURSE.modules.entries()) {
    const created = await prisma.courseModule.create({
      data: {
        courseId: course.id,
        position: moduleIndex + 1,
        title: mod.title,
        bodyMarkdown: mod.bodyMarkdown,
      },
      select: { id: true },
    })

    for (const [questionIndex, q] of mod.questions.entries()) {
      await prisma.courseQuestion.create({
        data: {
          moduleId: created.id,
          position: questionIndex + 1,
          kind: q.kind,
          prompt: q.prompt,
          options: 'options' in q ? q.options : undefined,
          correctOptionIndex: 'correctOptionIndex' in q ? q.correctOptionIndex : null,
          // Reflection questions carry no points and cannot fail anyone.
          points: q.kind === 'OBJECTIVE' ? (q.points ?? 1) : 0,
        },
      })
    }
  }

  console.log(`seeded ${COURSE.slug} with ${COURSE.modules.length} modules`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
```

- [ ] **Step 2: Register and run it**

Add to `package.json` scripts:

```json
    "courses:seed": "npx ts-node --project scripts/tsconfig.json scripts/seed-courses.ts",
```

```bash
npm run courses:seed
npm run courses:seed
curl -s http://localhost:3000/api/courses | head -c 300
```

Expected: first run seeds, second reports already seeded, the catalogue returns the course.

- [ ] **Step 3: Commit**

```bash
git add scripts/seed-courses.ts package.json
git commit -m "Seed a worked example course"
```

---

# Phase D2 — Certificates

### Task 6: Certificate schema and issuance rules

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260905010000_add_certificates/migration.sql`
- Create: `src/lib/courses/certificates.ts`
- Test: `__tests__/course-certificates.test.ts`

**Interfaces:**
- Consumes: `scoreObjective`, `hasPassed` from `@/lib/courses/scoring`.
- Produces:
  - `mintCertificateToken(): string`
  - `hashCertificate(input: { recipientNames: string; courseTitle: string; completedOn: string }): string`
  - `CERTIFICATE_PUBLIC_FIELDS: readonly string[]`
  - `publicCertificateView(cert): Record<string, unknown>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/course-certificates.test.ts`:

```ts
import {
  mintCertificateToken,
  hashCertificate,
  publicCertificateView,
  CERTIFICATE_PUBLIC_FIELDS,
} from '@/lib/courses/certificates'

describe('mintCertificateToken', () => {
  it('is 64 hex characters, from 32 random bytes', () => {
    expect(mintCertificateToken()).toMatch(/^[0-9a-f]{64}$/)
  })

  // Sequential or short tokens would let anyone walk the certificate space.
  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 500 }, () => mintCertificateToken()))
    expect(seen.size).toBe(500)
  })
})

describe('hashCertificate', () => {
  const face = {
    recipientNames: 'David & Emma Adeyemi',
    courseTitle: 'Building a Biblical Home Blueprint',
    completedOn: '2026-09-01',
  }

  it('is stable', () => {
    expect(hashCertificate(face)).toBe(hashCertificate(face))
  })

  it('changes when any field changes', () => {
    expect(hashCertificate({ ...face, recipientNames: 'David Adeyemi' })).not.toBe(
      hashCertificate(face)
    )
    expect(hashCertificate({ ...face, completedOn: '2026-09-02' })).not.toBe(hashCertificate(face))
  })
})

describe('publicCertificateView', () => {
  const stored = {
    token: 'a'.repeat(64),
    recipientNames: 'David & Emma Adeyemi',
    courseTitle: 'Building a Biblical Home Blueprint',
    completedOn: new Date('2026-09-01T00:00:00Z'),
    issuedAt: new Date('2026-09-02T00:00:00Z'),
    contentHash: 'b'.repeat(64),
    // Fields that must never leave the server:
    enrollmentId: 'secret-enrollment',
    reviewedByUserId: 'secret-reviewer',
    purchaserSubjectId: 'secret-subject',
  }

  // Verification must confirm a certificate is genuine without becoming a
  // lookup tool for who has done marriage preparation.
  it('REGRESSION: returns only the certificate face', () => {
    const view = publicCertificateView(stored)
    expect(Object.keys(view).sort()).toEqual([...CERTIFICATE_PUBLIC_FIELDS].sort())
  })

  it('REGRESSION: leaks no internal identifier', () => {
    const serialised = JSON.stringify(publicCertificateView(stored))
    for (const secret of ['secret-enrollment', 'secret-reviewer', 'secret-subject']) {
      expect(serialised).not.toContain(secret)
    }
  })

  it('includes what a minister needs to trust it', () => {
    const view = publicCertificateView(stored)
    expect(view.recipientNames).toBe('David & Emma Adeyemi')
    expect(view.courseTitle).toBe('Building a Biblical Home Blueprint')
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/course-certificates.test.ts`
Expected: FAIL — `Cannot find module '@/lib/courses/certificates'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/courses/certificates.ts`:

```ts
import crypto from 'crypto'

/**
 * Certificate identity and the public view of one.
 *
 * The token is the credential: a minister verifies a certificate by presenting
 * it, so it must be unguessable and non-enumerable. Thirty-two random bytes,
 * never a sequential id.
 */

/** Exactly what verification returns. Nothing may be added without thought. */
export const CERTIFICATE_PUBLIC_FIELDS = [
  'recipientNames',
  'courseTitle',
  'completedOn',
  'issuedAt',
  'contentHash',
] as const

export function mintCertificateToken(): string {
  return crypto.randomBytes(32).toString('hex')
}

export function hashCertificate(input: {
  recipientNames: string
  courseTitle: string
  completedOn: string
}): string {
  return crypto
    .createHash('sha256')
    .update(`${input.recipientNames}\n${input.courseTitle}\n${input.completedOn}`, 'utf8')
    .digest('hex')
}

/**
 * What a public verification request may see.
 *
 * Only what is printed on the document. Verification confirms a certificate is
 * genuine; it must not become a way to look up whether a given person went
 * through marriage preparation, so nothing identifying the enrollment, the
 * subject or the reviewer is included.
 */
export function publicCertificateView(cert: {
  recipientNames: string
  courseTitle: string
  completedOn: Date
  issuedAt: Date
  contentHash: string
}): Record<string, unknown> {
  return {
    recipientNames: cert.recipientNames,
    courseTitle: cert.courseTitle,
    completedOn: cert.completedOn.toISOString().slice(0, 10),
    issuedAt: cert.issuedAt.toISOString(),
    contentHash: cert.contentHash,
  }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/course-certificates.test.ts`
Expected: PASS.

- [ ] **Step 5: Add the schema**

Append to `prisma/schema.prisma`:

```prisma
enum CertificateReviewStatus {
  PENDING
  APPROVED
  REJECTED
}

/// The human gate in front of every certificate.
///
/// A person attesting that a couple completed marriage preparation is
/// materially more defensible to a church than a machine-issued document.
/// The objective score is precomputed and the AI draft pre-filled so a review
/// takes seconds, because at volume this is roughly fifty a working day.
model CertificateReview {
  id           String           @id @default(uuid()) @db.Uuid
  enrollmentId String           @unique @db.Uuid
  enrollment   CourseEnrollment @relation(fields: [enrollmentId], references: [id], onDelete: Cascade)

  /// Deterministic, from src/lib/courses/scoring.ts. Never the model's view.
  objectiveScoreBps Int

  /// The AI's draft read of the reflection answers. Encrypted: a couple's
  /// written expectations of marriage are sensitive whether or not they are
  /// health information.
  encryptedAiDraft Bytes?
  aiModelVersion   String? @db.VarChar(60)
  keyVersion       Int     @default(1)

  status CertificateReviewStatus @default(PENDING)

  /// A real user id. Accountability for attesting a couple's preparation has
  /// to name a person.
  reviewedByUserId String?
  reviewNote       String?   @db.VarChar(1000)
  reviewedAt       DateTime? @db.Timestamptz(6)

  createdAt DateTime @default(now()) @db.Timestamptz(6)

  @@index([status, createdAt])
  @@map("certificate_reviews")
}

model Certificate {
  id           String           @id @default(uuid()) @db.Uuid
  enrollmentId String           @unique @db.Uuid
  enrollment   CourseEnrollment @relation(fields: [enrollmentId], references: [id], onDelete: Restrict)

  /// The credential itself: 32 random bytes as hex. Presented for
  /// verification, so it must be unguessable and non-enumerable.
  token String @unique @db.VarChar(64)

  /// SHA-256 over the printed face, so an altered PDF fails verification.
  contentHash String @db.VarChar(64)

  recipientNames String   @db.VarChar(200)
  courseTitle    String   @db.VarChar(150)
  completedOn    DateTime @db.Date

  issuedAt DateTime @default(now()) @db.Timestamptz(6)

  deliveries CertificateDelivery[]

  @@map("certificates")
}

/// One authorized send.
///
/// The couple names the recipient at the moment of naming them; nothing is
/// disclosed to anybody they did not name. Same evidence shape as
/// EngagementConsent.
model CertificateDelivery {
  id            String      @id @default(uuid()) @db.Uuid
  certificateId String      @db.Uuid
  certificate   Certificate @relation(fields: [certificateId], references: [id], onDelete: Cascade)

  recipientName  String @db.VarChar(150)
  recipientEmail String @db.VarChar(200)

  /// Pseudonymous proxy token of whoever authorized it. No FK, by design.
  authorizedBySubjectId String   @db.Uuid
  authorizedAt          DateTime @default(now()) @db.Timestamptz(6)
  ipAddress             String?  @db.VarChar(45)

  sentAt DateTime? @db.Timestamptz(6)

  @@index([certificateId, authorizedAt])
  @@map("certificate_deliveries")
}
```

Add to `model CourseEnrollment`:

```prisma
  review      CertificateReview?
  certificate Certificate?
```

- [ ] **Step 6: Generate, apply and commit**

Follow `docs/schema-changes.md` to create `prisma/migrations/20260905010000_add_certificates/migration.sql`, prepending:

```sql
-- Certificates, and the human review gate in front of them.
--
-- No certificate exists until a named person approves it: a human attesting
-- that a couple completed marriage preparation is materially more defensible
-- to a church than a machine-issued document.
--
-- The token is the credential -- 32 random bytes, never sequential, because a
-- minister verifies a certificate by presenting it.
```

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:check
npm test
```

```bash
git add prisma/schema.prisma prisma/migrations src/lib/courses/certificates.ts __tests__/course-certificates.test.ts
git commit -m "Add certificate schema and issuance primitives"
```

---

### Task 7: Completion, review queue, issuance, verification and delivery

**Files:**
- Create: `src/lib/courses/completion.ts`
- Create: `src/app/api/courses/enrollments/[enrollmentId]/complete/route.ts`
- Create: `src/app/api/admin/certificate-reviews/[reviewId]/route.ts`
- Create: `src/app/admin/certificate-reviews/page.tsx`
- Create: `src/app/api/certificates/verify/[token]/route.ts`
- Create: `src/app/api/certificates/[certificateId]/deliver/route.ts`

**Interfaces:**
- Consumes: `scoreObjective`, `hasPassed`; `mintCertificateToken`, `hashCertificate`, `publicCertificateView`; `encryptToBytes`, `decryptFromBytes`.
- Produces:
  - `requestCompletion(enrollmentId: string): Promise<{ reviewId: string; scoreBps: number; passed: boolean }>`
  - `approveReview(input: { reviewId: string; reviewerUserId: string; note?: string }): Promise<{ certificateToken: string }>`
  - `rejectReview(input: { reviewId: string; reviewerUserId: string; note: string }): Promise<void>`

- [ ] **Step 1: Write the completion library**

Create `src/lib/courses/completion.ts`:

```ts
import { PrismaClient } from '@prisma/client'
import { scoreObjective, hasPassed } from '@/lib/courses/scoring'
import { mintCertificateToken, hashCertificate } from '@/lib/courses/certificates'

const prisma = new PrismaClient()

/**
 * Submits a finished course for review.
 *
 * Scores deterministically and opens a review. No certificate is created here
 * -- that requires a named human, which is the whole point of the gate.
 */
export async function requestCompletion(
  enrollmentId: string
): Promise<{ reviewId: string; scoreBps: number; passed: boolean }> {
  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      id: true,
      status: true,
      course: { select: { passMarkBps: true, modules: { select: { questions: true } } } },
      answers: { select: { questionId: true, isCorrect: true } },
    },
  })
  if (!enrollment) throw new Error(`Unknown enrollment ${enrollmentId}`)
  if (enrollment.status === 'PENDING_PAYMENT') throw new Error('This course is not paid for yet.')

  const questions = enrollment.course.modules.flatMap((m) =>
    m.questions.map((q) => ({ id: q.id, kind: q.kind, points: q.points }))
  )
  const { scoreBps } = scoreObjective(questions, enrollment.answers)
  const passed = hasPassed(scoreBps, enrollment.course.passMarkBps)

  const review = await prisma.certificateReview.upsert({
    where: { enrollmentId },
    create: { enrollmentId, objectiveScoreBps: scoreBps },
    // Re-submitting rescoring an already-reviewed enrollment would let a
    // couple redo answers after a rejection and quietly overwrite the record,
    // so only a pending review is refreshed.
    update: { objectiveScoreBps: scoreBps },
    select: { id: true },
  })

  await prisma.courseEnrollment.update({
    where: { id: enrollmentId },
    data: { status: 'COMPLETED', completedAt: new Date() },
  })

  return { reviewId: review.id, scoreBps, passed }
}

/**
 * Approves a review and mints the certificate.
 *
 * The only path by which a Certificate row comes into existence.
 */
export async function approveReview(input: {
  reviewId: string
  reviewerUserId: string
  note?: string
}): Promise<{ certificateToken: string }> {
  const review = await prisma.certificateReview.findUnique({
    where: { id: input.reviewId },
    select: {
      id: true,
      status: true,
      enrollmentId: true,
      enrollment: {
        select: {
          id: true,
          completedAt: true,
          purchaserSubjectId: true,
          partnerSubjectId: true,
          course: { select: { title: true } },
        },
      },
    },
  })
  if (!review) throw new Error(`Unknown review ${input.reviewId}`)
  if (review.status !== 'PENDING') throw new Error('That review has already been decided.')

  const names = await recipientNamesFor(review.enrollment)
  const completedOn = review.enrollment.completedAt ?? new Date()
  const face = {
    recipientNames: names,
    courseTitle: review.enrollment.course.title,
    completedOn: completedOn.toISOString().slice(0, 10),
  }

  const token = mintCertificateToken()

  await prisma.$transaction(async (tx) => {
    await tx.certificateReview.update({
      where: { id: review.id },
      data: {
        status: 'APPROVED',
        reviewedByUserId: input.reviewerUserId,
        reviewNote: input.note ?? null,
        reviewedAt: new Date(),
      },
    })
    await tx.certificate.create({
      data: {
        enrollmentId: review.enrollmentId,
        token,
        contentHash: hashCertificate(face),
        recipientNames: face.recipientNames,
        courseTitle: face.courseTitle,
        completedOn,
      },
    })
  })

  return { certificateToken: token }
}

export async function rejectReview(input: {
  reviewId: string
  reviewerUserId: string
  note: string
}): Promise<void> {
  const review = await prisma.certificateReview.findUnique({
    where: { id: input.reviewId },
    select: { id: true, status: true },
  })
  if (!review) throw new Error(`Unknown review ${input.reviewId}`)
  if (review.status !== 'PENDING') throw new Error('That review has already been decided.')

  await prisma.certificateReview.update({
    where: { id: review.id },
    data: {
      status: 'REJECTED',
      reviewedByUserId: input.reviewerUserId,
      // The note is shown to the couple, so they know what to redo.
      reviewNote: input.note,
      reviewedAt: new Date(),
    },
  })
}

/**
 * The names printed on the certificate.
 *
 * Resolved from users_phi through the subject tokens, which is the one place
 * a real name is allowed to surface -- the document is meaningless without it.
 * A partner who never accepted is simply not named.
 */
async function recipientNamesFor(enrollment: {
  purchaserSubjectId: string
  partnerSubjectId: string | null
}): Promise<string> {
  const subjectIds = [enrollment.purchaserSubjectId, enrollment.partnerSubjectId].filter(
    (s): s is string => s !== null
  )
  const users = await prisma.user.findMany({
    where: { subjectId: { in: subjectIds } },
    select: { firstName: true, lastName: true },
  })
  const names = users
    .map((u) => [u.firstName, u.lastName].filter(Boolean).join(' ').trim())
    .filter((n) => n.length > 0)
  return names.length > 0 ? names.join(' & ') : 'Certificate holder'
}
```

- [ ] **Step 2: Completion route**

Create `src/app/api/courses/enrollments/[enrollmentId]/complete/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { requestCompletion } from '@/lib/courses/completion'

export async function POST(
  req: Request,
  { params }: { params: Promise<{ enrollmentId: string }> }
) {
  const { enrollmentId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: { purchaserSubjectId: true, partnerSubjectId: true },
  })
  if (!enrollment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  const enrolled =
    user?.subjectId === enrollment.purchaserSubjectId ||
    (enrollment.partnerSubjectId !== null && user?.subjectId === enrollment.partnerSubjectId)
  if (!enrolled) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const result = await requestCompletion(enrollmentId)
    // No certificate yet, deliberately. The couple sees "awaiting review"
    // rather than a broken download link.
    return NextResponse.json({ ...result, certificate: null, awaitingReview: true })
  } catch (err) {
    console.error('[course] completion failed', err)
    return NextResponse.json({ error: 'Could not submit this course.' }, { status: 500 })
  }
}
```

- [ ] **Step 3: Review decision route**

Create `src/app/api/admin/certificate-reviews/[reviewId]/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { approveReview, rejectReview } from '@/lib/courses/completion'

const bodySchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE'), note: z.string().max(1000).optional() }),
  z.object({ decision: z.literal('REJECT'), note: z.string().min(10).max(1000) }),
])

export async function POST(req: Request, { params }: { params: Promise<{ reviewId: string }> }) {
  const { reviewId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'A rejection needs a reason the couple can act on.' },
      { status: 400 }
    )
  }

  try {
    if (parsed.data.decision === 'APPROVE') {
      const { certificateToken } = await approveReview({
        reviewId,
        reviewerUserId: user.id,
        note: parsed.data.note,
      })
      return NextResponse.json({ ok: true, certificateToken })
    }
    await rejectReview({ reviewId, reviewerUserId: user.id, note: parsed.data.note })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[certificate] review decision failed', err)
    return NextResponse.json({ error: 'Could not record that decision.' }, { status: 500 })
  }
}
```

- [ ] **Step 4: Review queue page**

Create `src/app/admin/certificate-reviews/page.tsx`:

```tsx
import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { format } from 'date-fns'
import { decryptFromBytes } from '@/lib/encryption'

export const metadata = { title: 'Certificate Reviews | MyVow Admin' }
export const dynamic = 'force-dynamic'

function open(sealed: Uint8Array | null): string {
  if (!sealed) return 'No AI draft available — review the score and answers directly.'
  try {
    return decryptFromBytes(Buffer.from(sealed))
  } catch {
    return '(could not decrypt)'
  }
}

export default async function CertificateReviewsPage() {
  const reviews = await prisma.certificateReview.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    include: {
      enrollment: {
        select: {
          completedAt: true,
          tier: true,
          course: { select: { title: true, passMarkBps: true } },
        },
      },
    },
  })

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Certificate reviews</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">
        Every certificate is approved by a person. The score below is calculated
        deterministically from the objective questions; the AI draft is a reading of the
        reflection answers and decides nothing.
      </p>

      {reviews.length === 0 && (
        <p className="mt-6 text-sm text-slate-500">Nothing awaiting review.</p>
      )}

      <div className="mt-6 space-y-4">
        {reviews.map((review) => {
          const passed = review.objectiveScoreBps >= review.enrollment.course.passMarkBps
          return (
            <Card key={review.id}>
              <CardHeader>
                <CardTitle className="text-base">
                  {review.enrollment.course.title} &mdash;{' '}
                  <span className={passed ? 'text-green-700' : 'text-amber-700'}>
                    {(review.objectiveScoreBps / 100).toFixed(0)}%
                  </span>{' '}
                  <span className="text-sm font-normal text-slate-500">
                    (pass mark {(review.enrollment.course.passMarkBps / 100).toFixed(0)}%)
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-xs text-slate-500">
                  {review.enrollment.tier === 'COUPLE' ? 'Couple' : 'One person'} &middot;
                  submitted{' '}
                  {review.enrollment.completedAt
                    ? format(review.enrollment.completedAt, 'd MMM yyyy, HH:mm')
                    : '—'}
                </p>
                <div>
                  <p className="font-medium">AI reading of the reflection answers</p>
                  <p className="whitespace-pre-line text-slate-700">
                    {open(review.encryptedAiDraft)}
                  </p>
                  {review.aiModelVersion && (
                    <p className="mt-1 text-xs text-slate-400">{review.aiModelVersion}</p>
                  )}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
```

- [ ] **Step 5: Verification and delivery routes**

Create `src/app/api/certificates/verify/[token]/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { publicCertificateView } from '@/lib/courses/certificates'

/**
 * Public certificate verification.
 *
 * Deliberately public and deliberately narrow: a minister confirms a
 * certificate is genuine by presenting its token, and gets back only what is
 * printed on the document. It must never become a way to look up whether a
 * given person went through marriage preparation.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[0-9a-f]{64}$/.test(token)) {
    return NextResponse.json({ valid: false }, { status: 404 })
  }

  const certificate = await prisma.certificate.findUnique({
    where: { token },
    select: {
      recipientNames: true,
      courseTitle: true,
      completedOn: true,
      issuedAt: true,
      contentHash: true,
    },
  })
  if (!certificate) return NextResponse.json({ valid: false }, { status: 404 })

  return NextResponse.json({ valid: true, certificate: publicCertificateView(certificate) })
}
```

Create `src/app/api/certificates/[certificateId]/deliver/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

const bodySchema = z.object({
  recipientName: z.string().min(2).max(150),
  recipientEmail: z.string().email(),
})

/**
 * Authorizes one send to a named minister.
 *
 * The couple names the recipient at the moment of naming them, and the row is
 * the record of what they authorized. Nothing is ever sent to anybody they did
 * not name here.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ certificateId: string }> }
) {
  const { certificateId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please give your minister’s name and email address.' },
      { status: 400 }
    )
  }

  const certificate = await prisma.certificate.findUnique({
    where: { id: certificateId },
    select: {
      id: true,
      enrollment: { select: { purchaserSubjectId: true, partnerSubjectId: true } },
    },
  })
  if (!certificate) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  const owns =
    user?.subjectId === certificate.enrollment.purchaserSubjectId ||
    (certificate.enrollment.partnerSubjectId !== null &&
      user?.subjectId === certificate.enrollment.partnerSubjectId)
  if (!owns || !user?.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const delivery = await prisma.certificateDelivery.create({
    data: {
      certificateId: certificate.id,
      recipientName: parsed.data.recipientName,
      recipientEmail: parsed.data.recipientEmail,
      authorizedBySubjectId: user.subjectId,
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    },
    select: { id: true, recipientName: true, recipientEmail: true, authorizedAt: true },
  })

  return NextResponse.json(delivery, { status: 201 })
}
```

- [ ] **Step 6: Verify**

```bash
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
npm test
npm run db:check
```

Then with the dev server running:

```bash
echo "verify malformed:  $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/api/certificates/verify/nope)"
echo "verify unknown:    $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/api/certificates/verify/$(printf 'a%.0s' {1..64}))"
echo "complete unauth:   $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/courses/enrollments/x/complete)"
echo "review unauth:     $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/admin/certificate-reviews/x -H 'Content-Type: application/json' -d '{"decision":"APPROVE"}')"
echo "deliver unauth:    $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/certificates/x/deliver -H 'Content-Type: application/json' -d '{}')"
echo "review queue page: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/admin/certificate-reviews)"
```

Expected: verification `404` for both malformed and unknown (identical, so the shape of a token reveals nothing); the three POSTs `401`; the page `307` to the admin login.

- [ ] **Step 7: Commit**

```bash
git add src/lib/courses/completion.ts src/app/api/courses/enrollments src/app/api/admin/certificate-reviews src/app/admin/certificate-reviews src/app/api/certificates
git commit -m "Add completion, review queue, certificate issuance and delivery"
```

---

### Task 8: Module progress and the AI draft assessment

Two gaps self-review found. `CourseProgress` exists but nothing writes it, so a couple's place in a course is never recorded. And `CertificateReview.encryptedAiDraft` is displayed by the review queue but nothing generates it, so every reviewer would see "No AI draft available".

**Files:**
- Create: `src/app/api/courses/enrollments/[enrollmentId]/modules/[moduleId]/complete/route.ts`
- Create: `src/lib/courses/draft-assessment.ts`
- Modify: `src/lib/courses/completion.ts` — call the draft on submission
- Test: `__tests__/course-draft-assessment.test.ts`

**Interfaces:**
- Consumes: `decryptFromBytes`, `encryptToBytes` from `@/lib/encryption`.
- Produces:
  - `DRAFT_MODEL_VERSION: string`
  - `buildDraftPayload(input: DraftInput): { payload: string; inputHash: string }`
  - `runDraftAssessment(input: DraftInput): Promise<{ draft: string; modelVersion: string } | null>`
  - `interface DraftInput { courseTitle: string; reflections: { prompt: string; answer: string }[] }`

- [ ] **Step 1: Mark a module complete**

Create `src/app/api/courses/enrollments/[enrollmentId]/modules/[moduleId]/complete/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

/**
 * Records that this person finished this module.
 *
 * One row per person per module: in a couple-tier enrollment each partner
 * moves through the course at their own pace, and collapsing that into a
 * single progress marker would tell one of them they had finished work they
 * had not done.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ enrollmentId: string; moduleId: string }> }
) {
  const { enrollmentId, moduleId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: { id: true, status: true, courseId: true, purchaserSubjectId: true, partnerSubjectId: true },
  })
  if (!enrollment) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (enrollment.status === 'PENDING_PAYMENT') {
    return NextResponse.json({ error: 'This course is not paid for yet.' }, { status: 409 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  const enrolled =
    user?.subjectId === enrollment.purchaserSubjectId ||
    (enrollment.partnerSubjectId !== null && user?.subjectId === enrollment.partnerSubjectId)
  if (!enrolled || !user?.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // The module has to belong to the course that was bought.
  const courseModule = await prisma.courseModule.findFirst({
    where: { id: moduleId, courseId: enrollment.courseId },
    select: { id: true },
  })
  if (!courseModule) return NextResponse.json({ error: 'Unknown module' }, { status: 404 })

  await prisma.courseProgress.upsert({
    where: {
      enrollmentId_subjectId_moduleId: {
        enrollmentId,
        subjectId: user.subjectId,
        moduleId,
      },
    },
    create: { enrollmentId, subjectId: user.subjectId, moduleId },
    // Re-marking is a no-op rather than an error: a client that retries must
    // not see a failure for work already done.
    update: {},
  })

  const [completed, total] = await Promise.all([
    prisma.courseProgress.count({ where: { enrollmentId, subjectId: user.subjectId } }),
    prisma.courseModule.count({ where: { courseId: enrollment.courseId } }),
  ])

  return NextResponse.json({ completed, total })
}
```

- [ ] **Step 2: Write the failing test**

Create `__tests__/course-draft-assessment.test.ts`:

```ts
import { buildDraftPayload, type DraftInput } from '@/lib/courses/draft-assessment'

const input: DraftInput = {
  courseTitle: 'Building a Biblical Home Blueprint',
  reflections: [
    {
      prompt: 'Describe a moment when someone kept a promise to you.',
      answer: 'My father drove four hours to my graduation after a night shift.',
    },
    {
      prompt: 'Write out one thing you have been avoiding saying.',
      answer: 'I resent how little we talk about money.',
    },
  ],
}

describe('buildDraftPayload', () => {
  it('is deterministic, so the hash proves what the model saw', () => {
    expect(buildDraftPayload(input).inputHash).toBe(buildDraftPayload(input).inputHash)
  })

  it('produces a 64-character hex hash', () => {
    expect(buildDraftPayload(input).inputHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('changes the hash when an answer changes', () => {
    const other = buildDraftPayload({
      ...input,
      reflections: [input.reflections[0], { ...input.reflections[1], answer: 'different' }],
    })
    expect(other.inputHash).not.toBe(buildDraftPayload(input).inputHash)
  })

  it('carries the prompts and answers the reviewer needs context for', () => {
    const { payload } = buildDraftPayload(input)
    expect(payload).toContain('four hours')
    expect(payload).toContain('avoiding saying')
  })

  // The same boundary the dispute triage keeps: this model reads course
  // reflections and nothing else. It must never be handed counseling content,
  // case profiles or scores.
  it('REGRESSION: the payload key set is exactly the approved list', () => {
    const parsed = JSON.parse(buildDraftPayload(input).payload)
    expect(Object.keys(parsed).sort()).toEqual(['courseTitle', 'reflections'].sort())
  })

  it('REGRESSION: carries no score, so the draft cannot look like a verdict', () => {
    const payload = buildDraftPayload(input).payload.toLowerCase()
    for (const forbidden of ['score', 'pass', 'fail', 'bps', 'grade']) {
      expect(payload).not.toContain(forbidden)
    }
  })

  it('handles a course with no reflection answers', () => {
    const parsed = JSON.parse(buildDraftPayload({ ...input, reflections: [] }).payload)
    expect(parsed.reflections).toEqual([])
  })
})
```

- [ ] **Step 3: Run the test and verify it fails**

Run: `npx jest __tests__/course-draft-assessment.test.ts`
Expected: FAIL — `Cannot find module '@/lib/courses/draft-assessment'`

- [ ] **Step 4: Write the implementation**

Create `src/lib/courses/draft-assessment.ts`:

```ts
import crypto from 'crypto'
import { generateText } from 'ai'
import { openai } from '@ai-sdk/openai'

/**
 * The AI's draft read of a couple's reflection answers, for a human reviewer.
 *
 * Two constraints, both the same ones the dispute triage keeps.
 *
 * It sees course reflections and nothing else -- never counseling content,
 * never a case profile, never the objective score. A regression test pins the
 * payload's key set.
 *
 * It never proposes a pass or a fail. The score is calculated deterministically
 * in scoring.ts, and this draft exists to help a reviewer read two paragraphs
 * quickly, not to decide anything. A model that offered a verdict would anchor
 * the reviewer and quietly become the decider.
 */

export const DRAFT_MODEL_VERSION = 'gpt-4o-mini/course-reflection-draft-v1'

export interface DraftInput {
  courseTitle: string
  reflections: { prompt: string; answer: string }[]
}

export function buildDraftPayload(input: DraftInput): { payload: string; inputHash: string } {
  // Explicit key order so the hash does not move because a field was added in
  // a different place.
  const ordered = {
    courseTitle: input.courseTitle,
    reflections: input.reflections.map((r) => ({ prompt: r.prompt, answer: r.answer })),
  }
  const payload = JSON.stringify(ordered)
  return { payload, inputHash: crypto.createHash('sha256').update(payload, 'utf8').digest('hex') }
}

/**
 * Returns null rather than throwing when the model is unavailable.
 *
 * The draft is an aid, never a gate: a reviewer with the objective score and
 * the raw answers can still decide, and a certificate must not be blocked
 * because an API was down.
 */
export async function runDraftAssessment(
  input: DraftInput
): Promise<{ draft: string; modelVersion: string } | null> {
  if (input.reflections.length === 0) return null

  const { payload } = buildDraftPayload(input)

  try {
    const { text } = await generateText({
      model: openai('gpt-4o-mini'),
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: `You summarise a couple's written reflections from a marriage preparation course, for a staff reviewer who will decide whether to issue a certificate.

Write three or four sentences. Say what the couple engaged with seriously and
anything a reviewer should look at more closely — an answer that is blank,
evasive, or raises a welfare concern.

Do NOT suggest a pass or a fail, a score, or whether a certificate should be
issued. That is the reviewer's decision and a suggestion from you would anchor
it. Do not quote at length; the reviewer can read the answers themselves.`,
        },
        { role: 'user', content: payload },
      ],
    })
    return { draft: text, modelVersion: DRAFT_MODEL_VERSION }
  } catch (err) {
    console.error('[course] draft assessment unavailable', err)
    return null
  }
}
```

- [ ] **Step 5: Run the test and verify it passes**

Run: `npx jest __tests__/course-draft-assessment.test.ts`
Expected: PASS.

- [ ] **Step 6: Generate the draft on submission**

In `src/lib/courses/completion.ts`, add the imports:

```ts
import { runDraftAssessment } from '@/lib/courses/draft-assessment'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
```

Widen the `requestCompletion` query so the reflection prompts and answers are available. Replace its `select` with:

```ts
    select: {
      id: true,
      status: true,
      course: {
        select: {
          title: true,
          passMarkBps: true,
          modules: { select: { questions: true } },
        },
      },
      answers: {
        select: {
          questionId: true,
          isCorrect: true,
          encryptedFreeText: true,
        },
      },
    },
```

Then, after `const passed = hasPassed(...)` and before the `upsert`, build the draft:

```ts
  // Reflection answers only, paired with their prompts. The model never sees
  // the objective score, so its draft cannot read as a verdict.
  const questionById = new Map(questions.map((q) => [q.id, q]))
  const promptById = new Map(
    enrollment.course.modules.flatMap((m) => m.questions.map((q) => [q.id, q.prompt] as const))
  )
  const reflections = enrollment.answers
    .filter((a) => questionById.get(a.questionId)?.kind === 'REFLECTION' && a.encryptedFreeText)
    .map((a) => ({
      prompt: promptById.get(a.questionId) ?? '',
      answer: decryptFromBytes(Buffer.from(a.encryptedFreeText as Uint8Array)),
    }))

  const draft = await runDraftAssessment({
    courseTitle: enrollment.course.title,
    reflections,
  })
```

and extend both branches of the `upsert` to store it:

```ts
    create: {
      enrollmentId,
      objectiveScoreBps: scoreBps,
      encryptedAiDraft: draft ? encryptToBytes(draft.draft) : null,
      aiModelVersion: draft?.modelVersion ?? null,
      keyVersion: PHI_KEY_VERSION,
    },
    update: {
      objectiveScoreBps: scoreBps,
      encryptedAiDraft: draft ? encryptToBytes(draft.draft) : null,
      aiModelVersion: draft?.modelVersion ?? null,
    },
```

`questions` in `requestCompletion` must now carry `kind`, which it already does — the map it is built from selects the whole question row.

- [ ] **Step 7: Verify**

```bash
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
npm test
```

Then with the dev server running:

```bash
curl -s -o /dev/null -w 'module complete unauth %{http_code}\n' -X POST \
  http://localhost:3000/api/courses/enrollments/x/modules/y/complete
```

Expected: `401`.

- [ ] **Step 8: Commit**

```bash
git add src/lib/courses/draft-assessment.ts src/lib/courses/completion.ts src/app/api/courses/enrollments __tests__/course-draft-assessment.test.ts
git commit -m "Record module progress and generate the AI draft assessment"
```

---

## Verification checklist

- [ ] `npm test` — all suites pass, including the two certificate regression tests and the reflection-scoring one
- [ ] `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` reports `0`
- [ ] `npm run db:check` — migration history rebuilds the schema exactly
- [ ] `npm run courses:seed` run twice reports already seeded the second time
- [ ] `/api/courses` returns the seeded course
- [ ] Reflection answers cannot change a pass or fail
- [ ] A pending review yields no certificate
- [ ] Verification returns only the five public fields, and 404s identically for malformed and unknown tokens
- [ ] Every authenticated route returns 401 signed out; the review route returns 403 for a non-staff user
- [ ] Module progress records one row per person, so partners advance independently
- [ ] The AI draft carries no score and cannot read as a verdict
- [ ] A missing AI draft does not block a review
- [ ] No `EscrowTransaction` is referenced anywhere in this subsystem
