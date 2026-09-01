# Provider Training Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let counselors buy and complete training that earns a public badge, without ever claiming a credential the platform is not accredited to give.

**Architecture:** The credential label is a pure function of two nullable columns, so a CEU claim is impossible to express without accreditation. Everything else reuses D's course machinery behind an audience discriminator.

**Tech Stack:** Next.js 15 (App Router), Prisma 5 + PostgreSQL, TypeScript 5, Jest 29, Zod 3, Stripe Node SDK 14.

**Spec:** `docs/superpowers/specs/2026-09-01-provider-training-design.md`

## Global Constraints

- **`credentialLabel` returns `CONTINUING_EDUCATION` only when both `accreditingBody` and `accreditationProviderNumber` are non-empty.** Nothing may hardcode "CEU" or "continuing education" anywhere in copy — all wording derives from this function.
- **Training records snapshot the accreditation state at completion** and are never recomputed from the live course.
- **A lapsed badge hides the badge only.** It must not affect listing, bookability, or existing bookings. If a task appears to need that, stop and raise it.
- **Reuse D's `Course`, `CourseModule`, `CourseQuestion`, scoring, review gate and certificates.** Do not duplicate them.
- **`contactHours` is `Decimal(4,2)`.** The integer-minor-units rule is a money rule; accrediting bodies work in halves and quarters of an hour.
- **A `PROVIDER` course on the `COUPLE` tier is rejected.**
- Money stays integer minor units.
- Follow existing conventions: `@/` alias, `@@map()` snake_case, `@db.Timestamptz(6)`, `@db.Uuid` for new keys, `///` comments explaining *why*.
- Schema changes follow `docs/schema-changes.md`. `npm run db:check` after each migration.
- Verify with `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` — piping into `head` reports head's status, not the compiler's.
- Commit after every task. `npm test` before each commit.

---

# Phase F1 — Training and badges

### Task 1: The credential label

The pure core, and the boundary this subsystem exists to hold.

**Files:**
- Create: `src/lib/training/credential.ts`
- Test: `__tests__/training-credential.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type CredentialLabelName = 'TRAINING' | 'CONTINUING_EDUCATION'`
  - `interface AccreditationSource { accreditingBody: string | null; accreditationProviderNumber: string | null }`
  - `credentialLabel(course: AccreditationSource): CredentialLabelName`
  - `credentialWording(label: CredentialLabelName): string`
  - `expiresAtFrom(completedAt: Date, validityMonths: number | null): Date | null`

- [ ] **Step 1: Write the failing test**

Create `__tests__/training-credential.test.ts`:

```ts
import {
  credentialLabel,
  credentialWording,
  expiresAtFrom,
} from '@/lib/training/credential'

describe('credentialLabel', () => {
  // THE regression test for this subsystem. Calling something a CEU without
  // NBCC, APA or state-board approval is a false credentialing claim, and a
  // clinician who relied on it to satisfy a licence requirement would have a
  // real complaint. A partial claim is no claim.
  it('REGRESSION: only both fields together produce a continuing-education claim', () => {
    const cases: [string | null, string | null, string][] = [
      ['NBCC', 'ACEP-1234', 'CONTINUING_EDUCATION'],
      ['NBCC', null, 'TRAINING'],
      [null, 'ACEP-1234', 'TRAINING'],
      [null, null, 'TRAINING'],
    ]
    for (const [body, number, expected] of cases) {
      expect(
        credentialLabel({ accreditingBody: body, accreditationProviderNumber: number })
      ).toBe(expected)
    }
  })

  it('REGRESSION: whitespace-only fields do not count as accreditation', () => {
    expect(
      credentialLabel({ accreditingBody: '   ', accreditationProviderNumber: 'ACEP-1234' })
    ).toBe('TRAINING')
    expect(credentialLabel({ accreditingBody: 'NBCC', accreditationProviderNumber: '' })).toBe(
      'TRAINING'
    )
  })
})

describe('credentialWording', () => {
  it('never says continuing education for an unaccredited course', () => {
    const wording = credentialWording('TRAINING').toLowerCase()
    expect(wording).toContain('training')
    expect(wording).not.toContain('continuing education')
    expect(wording).not.toContain('ceu')
  })

  it('says continuing education when accredited', () => {
    expect(credentialWording('CONTINUING_EDUCATION').toLowerCase()).toContain(
      'continuing education'
    )
  })
})

describe('expiresAtFrom', () => {
  const completed = new Date('2026-09-01T00:00:00Z')

  it('adds the validity period', () => {
    expect(expiresAtFrom(completed, 24)?.toISOString()).toBe('2028-09-01T00:00:00.000Z')
  })

  it('handles a twelve-month period', () => {
    expect(expiresAtFrom(completed, 12)?.toISOString()).toBe('2027-09-01T00:00:00.000Z')
  })

  // Some training genuinely is one-off; a course with no period never lapses.
  it('returns null when the course sets no validity period', () => {
    expect(expiresAtFrom(completed, null)).toBeNull()
  })

  it('rejects a nonsensical period', () => {
    expect(() => expiresAtFrom(completed, 0)).toThrow()
    expect(() => expiresAtFrom(completed, -6)).toThrow()
    expect(() => expiresAtFrom(completed, 1.5)).toThrow()
  })

  it('handles a month-end completion without rolling into the wrong month', () => {
    // 31 Jan + 1 month must not become 3 March.
    const jan31 = new Date('2026-01-31T00:00:00Z')
    const result = expiresAtFrom(jan31, 1)
    expect(result?.toISOString().slice(0, 7)).toBe('2026-02')
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/training-credential.test.ts`
Expected: FAIL — `Cannot find module '@/lib/training/credential'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/training/credential.ts`:

```ts
/**
 * What a completed training course may be called.
 *
 * "CEU" and "continuing education" are credentialing claims, not marketing
 * words. Saying either without NBCC, APA or state-board approval is a false
 * claim, and a clinician who relied on it to satisfy a licence requirement
 * would have a real complaint against the platform.
 *
 * So the label is computed from the accreditation columns rather than written
 * anywhere. Certificate wording, catalogue copy and the counselor's badge all
 * derive from this function, which makes the claim impossible to express
 * without the accreditation actually existing -- stronger than a style guide a
 * marketing edit can quietly break.
 */

export type CredentialLabelName = 'TRAINING' | 'CONTINUING_EDUCATION'

export interface AccreditationSource {
  accreditingBody: string | null
  accreditationProviderNumber: string | null
}

function present(value: string | null): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * Both fields, or it is training.
 *
 * A body without a provider number is an aspiration, not an accreditation.
 */
export function credentialLabel(course: AccreditationSource): CredentialLabelName {
  return present(course.accreditingBody) && present(course.accreditationProviderNumber)
    ? 'CONTINUING_EDUCATION'
    : 'TRAINING'
}

/** The phrase shown to humans. The only place this wording lives. */
export function credentialWording(label: CredentialLabelName): string {
  return label === 'CONTINUING_EDUCATION'
    ? 'Continuing education credit'
    : 'Professional training — not accredited continuing education'
}

/**
 * When a completion stops being current.
 *
 * Null when the course sets no period: some training genuinely is one-off, and
 * inventing an expiry for it would nag counselors about nothing.
 */
export function expiresAtFrom(completedAt: Date, validityMonths: number | null): Date | null {
  if (validityMonths === null) return null
  if (!Number.isInteger(validityMonths) || validityMonths < 1) {
    throw new Error(`validityMonths must be a positive integer, got ${validityMonths}`)
  }

  const expires = new Date(completedAt.getTime())
  // setUTCMonth handles the rollover, so 31 January plus one month lands in
  // February rather than overflowing into March.
  const targetMonth = expires.getUTCMonth() + validityMonths
  const day = expires.getUTCDate()
  expires.setUTCDate(1)
  expires.setUTCMonth(targetMonth)
  const lastDayOfTarget = new Date(
    Date.UTC(expires.getUTCFullYear(), expires.getUTCMonth() + 1, 0)
  ).getUTCDate()
  expires.setUTCDate(Math.min(day, lastDayOfTarget))
  return expires
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/training-credential.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/training/credential.ts __tests__/training-credential.test.ts
git commit -m "Add the credential label and make a CEU claim inexpressible without accreditation"
```

---

### Task 2: Schema

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260907000000_add_provider_training/migration.sql`

**Interfaces:**
- Consumes: existing `Course`, `Counselor`, `CourseEnrollment`, `Certificate`.
- Produces: enums `CourseAudience`, `CredentialLabel`; model `CounselorTrainingRecord`; new `Course` columns.

- [ ] **Step 1: Extend `Course`**

In `prisma/schema.prisma`, inside `model Course`, replace:

```prisma
  /// Two tiers: one seat or two. Integer minor units.
  singlePriceCents Int
  couplePriceCents Int
  currency         String @db.VarChar(3)
```

with:

```prisma
  /// Who this course is for. A PROVIDER course is professional training for
  /// counselors and has no couple tier.
  audience CourseAudience @default(CLIENT)

  /// Integer minor units. couplePriceCents is null on a PROVIDER course.
  singlePriceCents Int
  couplePriceCents Int?
  currency         String @db.VarChar(3)

  /// Accreditation. BOTH are required before this course may be described as
  /// continuing education -- see src/lib/training/credential.ts, which is the
  /// only place that decision is made.
  accreditingBody             String? @db.VarChar(120)
  accreditationProviderNumber String? @db.VarChar(60)

  /// Contact hours, as accrediting bodies count them -- halves and quarters
  /// are normal. Decimal here rather than integer minor units: that
  /// convention is a money rule, not a universal one.
  contactHours Decimal? @db.Decimal(4, 2)

  /// How long a completion stays current. Null means it never lapses.
  validityMonths Int?
```

and add to its relation block:

```prisma
  trainingRecords CounselorTrainingRecord[]
```

and change the index to include audience:

```prisma
  @@index([isPublished, audience])
  @@index([isPublished, slug])
```

- [ ] **Step 2: Add the new models**

Append to `prisma/schema.prisma`:

```prisma
enum CourseAudience {
  CLIENT
  PROVIDER
}

enum CredentialLabel {
  TRAINING
  CONTINUING_EDUCATION
}

/// A counselor's completed training.
///
/// Attaches to the professional profile rather than a pseudonymous subject:
/// the point is a public, verifiable mark of currency on their listing.
///
/// The accreditation fields are SNAPSHOTS taken at completion, never
/// recomputed from the live course. Gaining accreditation next year does not
/// retroactively accredit last year's completions, and a record implying
/// otherwise would be a false statement about a named person's credentials.
model CounselorTrainingRecord {
  id String @id @default(uuid()) @db.Uuid

  counselorId String    @db.Uuid
  counselor   Counselor @relation(fields: [counselorId], references: [id], onDelete: Cascade)

  courseId String @db.Uuid
  course   Course @relation(fields: [courseId], references: [id], onDelete: Restrict)

  /// One record per enrollment, so a course cannot be double-credited.
  enrollmentId String @unique @db.Uuid

  certificateId String? @db.Uuid

  completedAt DateTime  @db.Timestamptz(6)
  /// Null when the course sets no validity period.
  expiresAt   DateTime? @db.Timestamptz(6)

  // --- Snapshots, as at completion ---------------------------------------
  contactHoursAtCompletion       Decimal?        @db.Decimal(4, 2)
  accreditingBodyAtCompletion    String?         @db.VarChar(120)
  accreditationNumberAtCompletion String?        @db.VarChar(60)
  credentialLabelAtCompletion    CredentialLabel

  createdAt DateTime @default(now()) @db.Timestamptz(6)

  @@index([counselorId, expiresAt])
  @@map("counselor_training_records")
}
```

Add to `model Counselor`'s relation block:

```prisma
  trainingRecords CounselorTrainingRecord[]
```

- [ ] **Step 3: Generate and apply the migration**

Follow `docs/schema-changes.md`. Create the shadow database, generate the diff into `prisma/migrations/20260907000000_add_provider_training/migration.sql`, and prepend:

```sql
-- Provider training.
--
-- Reuses the course machinery behind an audience discriminator rather than
-- duplicating six models. couplePriceCents becomes nullable because a
-- PROVIDER course has no couple tier.
--
-- The accreditation columns are what src/lib/training/credential.ts reads to
-- decide whether a completion may be called continuing education. Both must
-- be present; a body without a provider number is an aspiration, not an
-- accreditation.
--
-- counselor_training_records snapshots that state at completion, so gaining
-- accreditation later does not retroactively accredit past completions.
```

Then:

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:check
```

Expected: applies cleanly, no drift. If `prisma generate` fails with `EPERM`, stop the dev server first — it holds the query engine DLL.

- [ ] **Step 4: Fix the couple-price call sites**

`couplePriceCents` is now nullable, so `priceForTier` in `src/lib/courses/enrollment.ts` no longer typechecks. Change its signature and body:

```ts
export function priceForTier(
  course: { singlePriceCents: number; couplePriceCents: number | null },
  tier: 'SINGLE' | 'COUPLE'
): number {
  if (tier === 'COUPLE') {
    if (course.couplePriceCents === null) {
      // A PROVIDER course has no couple tier. Falling back to the single price
      // would silently sell a seat nobody asked for.
      throw new Error('This course is not sold on a couple tier.')
    }
    return course.couplePriceCents
  }
  return course.singlePriceCents
}
```

Update `__tests__/course-enrollment.test.ts` to add a case:

```ts
  it('refuses a couple tier on a course that has no couple price', () => {
    expect(() => priceForTier({ singlePriceCents: 9900, couplePriceCents: null }, 'COUPLE')).toThrow()
  })
```

Run: `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"` and fix any remaining call sites the compiler names.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/courses/enrollment.ts __tests__/course-enrollment.test.ts
git commit -m "Add provider training schema and audience discriminator"
```

---

### Task 3: Training records and the badge

**Files:**
- Create: `src/lib/training/records.ts`
- Test: `__tests__/training-records.test.ts`

**Interfaces:**
- Consumes: `credentialLabel`, `expiresAtFrom` from `@/lib/training/credential`.
- Produces:
  - `interface BadgeRecord { expiresAt: Date | null }`
  - `hasCurrentBadge(records: BadgeRecord[], now: Date): boolean`
  - `canAccessProviderCourse(input: { hasActiveSubscription: boolean; hasPaidEnrollment: boolean }): boolean`
  - `recordTrainingCompletion(input: { counselorId: string; courseId: string; enrollmentId: string; certificateId: string | null; completedAt: Date }): Promise<string>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/training-records.test.ts`:

```ts
import { hasCurrentBadge, canAccessProviderCourse } from '@/lib/training/records'

const NOW = new Date('2026-09-01T12:00:00Z')

describe('hasCurrentBadge', () => {
  it('an unexpired record confers a badge', () => {
    expect(hasCurrentBadge([{ expiresAt: new Date('2027-01-01T00:00:00Z') }], NOW)).toBe(true)
  })

  it('an expired record does not', () => {
    expect(hasCurrentBadge([{ expiresAt: new Date('2026-08-01T00:00:00Z') }], NOW)).toBe(false)
  })

  // Some training genuinely is one-off.
  it('a record with no expiry always confers a badge', () => {
    expect(hasCurrentBadge([{ expiresAt: null }], NOW)).toBe(true)
  })

  it('one current record among expired ones is enough', () => {
    expect(
      hasCurrentBadge(
        [
          { expiresAt: new Date('2025-01-01T00:00:00Z') },
          { expiresAt: new Date('2026-08-31T00:00:00Z') },
          { expiresAt: new Date('2027-06-01T00:00:00Z') },
        ],
        NOW
      )
    ).toBe(true)
  })

  it('no records means no badge', () => {
    expect(hasCurrentBadge([], NOW)).toBe(false)
  })

  it('a record expiring exactly now has lapsed', () => {
    expect(hasCurrentBadge([{ expiresAt: NOW }], NOW)).toBe(false)
  })
})

describe('canAccessProviderCourse', () => {
  it('a subscription alone grants access', () => {
    expect(canAccessProviderCourse({ hasActiveSubscription: true, hasPaidEnrollment: false })).toBe(
      true
    )
  })

  it('a paid enrollment alone grants access', () => {
    expect(canAccessProviderCourse({ hasActiveSubscription: false, hasPaidEnrollment: true })).toBe(
      true
    )
  })

  it('both grants access', () => {
    expect(canAccessProviderCourse({ hasActiveSubscription: true, hasPaidEnrollment: true })).toBe(
      true
    )
  })

  // The one that matters: neither must not fall through to allowed.
  it('neither refuses access', () => {
    expect(
      canAccessProviderCourse({ hasActiveSubscription: false, hasPaidEnrollment: false })
    ).toBe(false)
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/training-records.test.ts`
Expected: FAIL — `Cannot find module '@/lib/training/records'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/training/records.ts`:

```ts
import { PrismaClient } from '@prisma/client'
import { credentialLabel, expiresAtFrom } from '@/lib/training/credential'

const prisma = new PrismaClient()

export interface BadgeRecord {
  expiresAt: Date | null
}

/**
 * Whether a counselor's training badge is current.
 *
 * A lapsed badge hides the badge and nothing else -- listing, bookability and
 * existing bookings are untouched. Training is a mark of currency, not a
 * licence, and MyVow is not anybody's licensing board.
 */
export function hasCurrentBadge(records: BadgeRecord[], now: Date): boolean {
  return records.some((r) => r.expiresAt === null || r.expiresAt > now)
}

/**
 * Whether a counselor may open a provider course.
 *
 * Either route grants it. Written as an explicit predicate rather than an
 * inline `||` so the "neither" case is a tested branch rather than a fallthrough.
 */
export function canAccessProviderCourse(input: {
  hasActiveSubscription: boolean
  hasPaidEnrollment: boolean
}): boolean {
  return input.hasActiveSubscription || input.hasPaidEnrollment
}

/**
 * Writes the completion onto the counselor's professional record.
 *
 * Snapshots the accreditation state as it stands right now. It is never
 * recomputed afterwards: gaining accreditation next year must not retroactively
 * accredit this completion.
 */
export async function recordTrainingCompletion(input: {
  counselorId: string
  courseId: string
  enrollmentId: string
  certificateId: string | null
  completedAt: Date
}): Promise<string> {
  const course = await prisma.course.findUnique({
    where: { id: input.courseId },
    select: {
      audience: true,
      accreditingBody: true,
      accreditationProviderNumber: true,
      contactHours: true,
      validityMonths: true,
    },
  })
  if (!course) throw new Error(`Unknown course ${input.courseId}`)
  if (course.audience !== 'PROVIDER') {
    throw new Error('Only a provider course produces a training record.')
  }

  const label = credentialLabel(course)

  const record = await prisma.counselorTrainingRecord.upsert({
    where: { enrollmentId: input.enrollmentId },
    create: {
      counselorId: input.counselorId,
      courseId: input.courseId,
      enrollmentId: input.enrollmentId,
      certificateId: input.certificateId,
      completedAt: input.completedAt,
      expiresAt: expiresAtFrom(input.completedAt, course.validityMonths),
      contactHoursAtCompletion: course.contactHours,
      accreditingBodyAtCompletion: course.accreditingBody,
      accreditationNumberAtCompletion: course.accreditationProviderNumber,
      credentialLabelAtCompletion: label,
    },
    // Re-running completion attaches the certificate but never rewrites the
    // snapshot -- that is the whole point of taking one.
    update: { certificateId: input.certificateId },
    select: { id: true },
  })

  return record.id
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/training-records.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/training/records.ts __tests__/training-records.test.ts
git commit -m "Add training records and badge currency"
```

---

### Task 4: Provider catalogue, enrollment gating and the badge on the profile

**Files:**
- Create: `src/app/api/training/courses/route.ts`
- Create: `src/app/api/training/courses/[courseId]/enroll/route.ts`
- Modify: `src/app/api/courses/route.ts`
- Modify: `src/lib/courses/completion.ts`

**Interfaces:**
- Consumes: `canAccessProviderCourse`, `recordTrainingCompletion` from `@/lib/training/records`; `credentialLabel`, `credentialWording` from `@/lib/training/credential`; `createEnrollment` from `@/lib/courses/enrollment`.
- Produces: `GET /api/training/courses`, `POST /api/training/courses/[courseId]/enroll`.

- [ ] **Step 1: Keep provider courses out of the client catalogue**

In `src/app/api/courses/route.ts`, change the query:

```ts
  const courses = await prisma.course.findMany({
    // Provider training is professional material and must not appear in the
    // catalogue couples browse.
    where: { isPublished: true, audience: 'CLIENT' },
```

- [ ] **Step 2: The provider catalogue**

Create `src/app/api/training/courses/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { credentialLabel, credentialWording } from '@/lib/training/credential'

/**
 * The training catalogue, for counselors.
 *
 * Every course carries its computed credential label rather than any stored
 * marketing string, so an unaccredited course cannot be listed as continuing
 * education even by mistake.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const courses = await prisma.course.findMany({
    where: { isPublished: true, audience: 'PROVIDER' },
    orderBy: { title: 'asc' },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      singlePriceCents: true,
      currency: true,
      contactHours: true,
      validityMonths: true,
      accreditingBody: true,
      accreditationProviderNumber: true,
      _count: { select: { modules: true } },
    },
  })

  return NextResponse.json({
    courses: courses.map((c) => {
      const label = credentialLabel(c)
      return {
        id: c.id,
        slug: c.slug,
        title: c.title,
        description: c.description,
        priceCents: c.singlePriceCents,
        currency: c.currency,
        moduleCount: c._count.modules,
        contactHours: c.contactHours ? Number(c.contactHours) : null,
        validityMonths: c.validityMonths,
        credentialLabel: label,
        credentialWording: credentialWording(label),
        // Only present when it is real; the catalogue must never imply one.
        accreditingBody: label === 'CONTINUING_EDUCATION' ? c.accreditingBody : null,
      }
    }),
  })
}
```

- [ ] **Step 3: Provider enrollment**

Create `src/app/api/training/courses/[courseId]/enroll/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createEnrollment } from '@/lib/courses/enrollment'

const bodySchema = z.object({ discountCode: z.string().max(40).optional() })

export async function POST(req: Request, { params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  // Training is for counselors. A member buying it would get a professional
  // badge they have no standing to hold.
  const counselor = await prisma.counselor.findUnique({
    where: { userId: user.id },
    select: { id: true },
  })
  if (!counselor) {
    return NextResponse.json(
      { error: 'Training is available to counselors on the platform.' },
      { status: 403 }
    )
  }

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, audience: true, isPublished: true },
  })
  if (!course || !course.isPublished || course.audience !== 'PROVIDER') {
    return NextResponse.json({ error: 'Unknown training course' }, { status: 404 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const { enrollmentId, checkoutUrl } = await createEnrollment({
      courseId: course.id,
      purchaserSubjectId: user.subjectId,
      // A provider course has no couple tier.
      tier: 'SINGLE',
      clientEmail: session.user.email,
      discountCode: parsed.data.discountCode ?? null,
      successUrl: `${baseUrl}/coach/provider-dashboard/training?enrolled=1`,
      cancelUrl: `${baseUrl}/coach/provider-dashboard/training`,
    })
    return NextResponse.json({ enrollmentId, checkoutUrl }, { status: 201 })
  } catch (err) {
    console.error('[training] enrollment failed', err)
    return NextResponse.json({ error: 'Could not start this enrollment.' }, { status: 500 })
  }
}
```

- [ ] **Step 4: Write the training record when a provider certificate is approved**

In `src/lib/courses/completion.ts`, add the import:

```ts
import { recordTrainingCompletion } from '@/lib/training/records'
```

Inside `approveReview`, extend the enrollment selection to carry what the record needs — change the nested `enrollment` select to include the course audience and the purchaser:

```ts
      enrollment: {
        select: {
          id: true,
          completedAt: true,
          purchaserSubjectId: true,
          partnerSubjectId: true,
          course: { select: { id: true, title: true, audience: true } },
        },
      },
```

Then, after the transaction that creates the certificate, add:

```ts
  // A provider completion also lands on the counselor's professional record,
  // which is what earns the public badge. Client courses have no such record.
  if (review.enrollment.course.audience === 'PROVIDER') {
    const user = await prisma.user.findFirst({
      where: { subjectId: review.enrollment.purchaserSubjectId },
      select: { id: true },
    })
    const counselor = user
      ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
      : null

    if (counselor) {
      const certificate = await prisma.certificate.findUnique({
        where: { enrollmentId: review.enrollmentId },
        select: { id: true },
      })
      await recordTrainingCompletion({
        counselorId: counselor.id,
        courseId: review.enrollment.course.id,
        enrollmentId: review.enrollmentId,
        certificateId: certificate?.id ?? null,
        completedAt,
      })
    }
  }
```

- [ ] **Step 5: Gate provider course access**

`canAccessProviderCourse` exists and is tested but nothing calls it yet, which would leave the subscription route granting nothing. Wire it into the answer route, which is where a counselor actually works through a course.

In `src/app/api/courses/enrollments/[enrollmentId]/answers/route.ts`, add the imports:

```ts
import { canAccessProviderCourse } from '@/lib/training/records'
```

extend the enrollment selection to carry the audience:

```ts
    select: {
      id: true,
      status: true,
      purchaserSubjectId: true,
      partnerSubjectId: true,
      course: { select: { audience: true } },
    },
```

and after the existing `enrolled` check, add:

```ts
  // A provider course opens on either route: an active subscription, or this
  // paid enrollment. The enrollment being ACTIVE already proves the second, so
  // this only has to look up the first.
  if (enrollment.course.audience === 'PROVIDER') {
    const me = await prisma.user.findFirst({
      where: { subjectId: user.subjectId },
      select: { id: true },
    })
    const counselor = me
      ? await prisma.counselor.findUnique({ where: { userId: me.id }, select: { id: true } })
      : null
    const subscription = counselor
      ? await prisma.trainingSubscription.findFirst({
          where: { counselorId: counselor.id, status: 'ACTIVE' },
          select: { id: true },
        })
      : null

    if (
      !canAccessProviderCourse({
        hasActiveSubscription: subscription !== null,
        hasPaidEnrollment: enrollment.status === 'ACTIVE',
      })
    ) {
      return NextResponse.json(
        { error: 'This training needs an active subscription or a purchase.' },
        { status: 403 }
      )
    }
  }
```

**Ordering note:** `trainingSubscription` does not exist until Task 6's migration. Do this step *after* Task 6 if working strictly in order, or add the model in Task 2 and leave the routes for Task 6. Either way `npx tsc --noEmit` will tell you immediately.

- [ ] **Step 6: Verify**

```bash
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
npm test
```

Then with the dev server running on port 3000 (never a second one):

```bash
echo "client catalogue   $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/api/courses)"
echo "training catalogue $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/api/training/courses)"
echo "training enroll    $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/training/courses/x/enroll -H 'Content-Type: application/json' -d '{}')"
```

Expected: client catalogue `200` (public), training catalogue `401`, enroll `401`.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/training src/app/api/courses src/lib/courses/completion.ts
git commit -m "Add the provider training catalogue, enrollment and completion record"
```

---

### Task 5: The badge on the counselor profile and the training dashboard

**Files:**
- Create: `src/app/api/counselor/training/route.ts`
- Create: `src/app/coach/provider-dashboard/training/page.tsx`
- Modify: `src/app/coach/provider-dashboard/layout.tsx`

**Interfaces:**
- Consumes: `hasCurrentBadge` from `@/lib/training/records`; `credentialWording` from `@/lib/training/credential`.
- Produces: `GET /api/counselor/training`, the page at `/coach/provider-dashboard/training`.

- [ ] **Step 1: The counselor's own training summary**

Create `src/app/api/counselor/training/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { hasCurrentBadge } from '@/lib/training/records'
import { credentialWording } from '@/lib/training/credential'

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const counselor = user
    ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
    : null
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const records = await prisma.counselorTrainingRecord.findMany({
    where: { counselorId: counselor.id },
    orderBy: { completedAt: 'desc' },
    select: {
      id: true,
      completedAt: true,
      expiresAt: true,
      contactHoursAtCompletion: true,
      accreditingBodyAtCompletion: true,
      credentialLabelAtCompletion: true,
      course: { select: { title: true } },
    },
  })

  return NextResponse.json({
    badgeCurrent: hasCurrentBadge(records, new Date()),
    records: records.map((r) => ({
      id: r.id,
      courseTitle: r.course.title,
      completedOn: r.completedAt.toISOString().slice(0, 10),
      expiresOn: r.expiresAt ? r.expiresAt.toISOString().slice(0, 10) : null,
      contactHours: r.contactHoursAtCompletion ? Number(r.contactHoursAtCompletion) : null,
      // The snapshot, not the live course. What this completion actually was.
      credentialWording: credentialWording(r.credentialLabelAtCompletion),
      accreditingBody: r.accreditingBodyAtCompletion,
    })),
  })
}
```

- [ ] **Step 2: Add the nav link**

`src/app/coach/provider-dashboard/layout.tsx:28` holds a `navigation` array of `{ name, href, icon }` with `lucide-react` icons. Add `GraduationCap` to the existing `lucide-react` import, then insert the entry immediately after `My Courses`:

```ts
  { name: 'My Courses', href: '/coach/provider-dashboard/courses', icon: BookOpen },
  { name: 'Training', href: '/coach/provider-dashboard/training', icon: GraduationCap },
```

- [ ] **Step 3: The training page**

Create `src/app/coach/provider-dashboard/training/page.tsx`:

```tsx
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { format } from 'date-fns'
import { hasCurrentBadge } from '@/lib/training/records'
import { credentialLabel, credentialWording } from '@/lib/training/credential'

export const metadata = { title: 'Training | MyVow Coach' }
export const dynamic = 'force-dynamic'

export default async function TrainingPage() {
  const session = await getServerSession(authOptions)
  const user = session?.user?.email
    ? await prisma.user.findUnique({
        where: { email: session.user.email },
        select: { id: true },
      })
    : null
  const counselor = user
    ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
    : null

  const records = counselor
    ? await prisma.counselorTrainingRecord.findMany({
        where: { counselorId: counselor.id },
        orderBy: { completedAt: 'desc' },
        select: {
          id: true,
          completedAt: true,
          expiresAt: true,
          contactHoursAtCompletion: true,
          credentialLabelAtCompletion: true,
          course: { select: { title: true } },
        },
      })
    : []

  const available = await prisma.course.findMany({
    where: { isPublished: true, audience: 'PROVIDER' },
    orderBy: { title: 'asc' },
    select: {
      id: true,
      title: true,
      description: true,
      singlePriceCents: true,
      currency: true,
      contactHours: true,
      accreditingBody: true,
      accreditationProviderNumber: true,
    },
  })

  const badgeCurrent = hasCurrentBadge(records, new Date())

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Training</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        Keep your practice current. Completed training shows as a badge on your public
        profile while it remains in date &mdash; your listing is never affected either way.
      </p>

      <Card className="mt-6 max-w-md">
        <CardHeader>
          <CardTitle className="text-base">Your badge</CardTitle>
        </CardHeader>
        <CardContent>
          <p className={badgeCurrent ? 'text-green-700' : 'text-slate-500'}>
            {badgeCurrent ? 'Current' : 'Not current'}
          </p>
          {!badgeCurrent && records.length > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              Your last training has lapsed. Completing a course below restores the badge.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Completed</CardTitle>
        </CardHeader>
        <CardContent>
          {records.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing completed yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-slate-500">
                    <th className="py-2">Course</th>
                    <th>Completed</th>
                    <th>Expires</th>
                    <th>Hours</th>
                    <th>Credential</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => (
                    <tr key={r.id} className="border-b">
                      <td className="py-2">{r.course.title}</td>
                      <td>{format(r.completedAt, 'd MMM yyyy')}</td>
                      <td className={r.expiresAt && r.expiresAt < new Date() ? 'text-amber-700' : ''}>
                        {r.expiresAt ? format(r.expiresAt, 'd MMM yyyy') : 'Does not expire'}
                      </td>
                      <td>
                        {r.contactHoursAtCompletion ? Number(r.contactHoursAtCompletion) : '—'}
                      </td>
                      <td className="text-slate-600">
                        {/* The snapshot, not the live course. */}
                        {credentialWording(r.credentialLabelAtCompletion)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Available</CardTitle>
        </CardHeader>
        <CardContent>
          {available.length === 0 ? (
            <p className="text-sm text-slate-500">No training courses are published yet.</p>
          ) : (
            <ul className="space-y-4">
              {available.map((c) => {
                const label = credentialLabel(c)
                return (
                  <li key={c.id} className="border-b pb-4 last:border-0">
                    <p className="font-medium">{c.title}</p>
                    <p className="mt-1 text-sm text-slate-600">{c.description}</p>
                    <p className="mt-2 text-xs text-slate-500">
                      {c.currency} {(c.singlePriceCents / 100).toFixed(2)}
                      {c.contactHours ? ` · ${Number(c.contactHours)} contact hours` : ''} ·{' '}
                      {credentialWording(label)}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
```

- [ ] **Step 4: Verify**

```bash
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
npm test
echo "training summary $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/api/counselor/training)"
echo "training page    $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/coach/provider-dashboard/training)"
```

Expected: no type errors, tests pass, summary `401`, page `307` to the coach login.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/counselor/training src/app/coach/provider-dashboard/training src/app/coach/provider-dashboard/layout.tsx
git commit -m "Add the counselor training dashboard and badge"
```

---

# Phase F2 — Annual subscription

### Task 6: Training subscriptions with ROSCA

**Files:**
- Modify: `src/lib/pricing/rosca.ts`
- Modify: `src/lib/pricing/retainer-ledger.ts`
- Modify: `__tests__/pricing-rosca.test.ts`
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260907010000_add_training_subscriptions/migration.sql`
- Create: `src/lib/training/subscription.ts`
- Create: `src/app/api/training/subscription/route.ts`
- Create: `src/app/api/training/subscription/[subscriptionId]/cancel/route.ts`

**Interfaces:**
- Consumes: `hashTerms`, `validateAutoRenewalConsent` from `@/lib/pricing/rosca`; `PaymentGatewayAdapter`.
- Produces: `buildTrainingTerms(input)`, `createTrainingSubscription(input)`, `cancelTrainingSubscription(input)`.

- [ ] **Step 1: Generalise the consent validator's name**

`rosca.ts` now serves two subscription types, so the retainer-specific name actively misleads. In `src/lib/pricing/rosca.ts` rename the export:

```ts
export function validateAutoRenewalConsent(input: {
  termsText: string
  termsHash: string
  acknowledged: boolean
}): { status: 'OK' } | { status: 'REJECTED'; reason: ConsentRejectionReason } {
```

Update the two references: `validateRetainerConsent` → `validateAutoRenewalConsent` in `src/lib/pricing/retainer-ledger.ts` (import and call), and in `__tests__/pricing-rosca.test.ts` (import and the three call sites in the `validateRetainerConsent` describe block, whose title should become `validateAutoRenewalConsent`).

Behaviour is unchanged; this is the one place merged code is touched.

- [ ] **Step 2: Add the training terms builder**

Append to `src/lib/pricing/rosca.ts`:

```ts
/**
 * The auto-renewal disclosure for an annual training subscription.
 *
 * Same obligations as a retainer: material terms before the payment field,
 * consent to renewal specifically, and cancellation as easy as signing up.
 */
export function buildTrainingTerms(input: { annualPriceCents: number; currency: string }): string {
  const amount = `${input.currency} ${(input.annualPriceCents / 100).toFixed(2)}`
  return [
    'You are subscribing to MyVow professional training.',
    '',
    `You will be charged ${amount} today and then ${amount} automatically every year,`,
    'on the same date, until you cancel. There is no minimum term.',
    '',
    'You can cancel at any time from your dashboard, in one step, without contacting',
    'anyone. Cancelling stops all future charges. It takes effect at the end of the',
    'year you have already paid for, so you keep the access you have bought.',
    '',
    'Training you have already completed stays on your record permanently, whether or',
    'not you remain subscribed.',
  ].join('\n')
}
```

- [ ] **Step 3: Add the schema**

Append to `prisma/schema.prisma`:

```prisma
enum TrainingSubscriptionStatus {
  ACTIVE
  CANCELED
  PAST_DUE
}

/// An annual subscription to the training library.
///
/// Carries its ROSCA evidence inline, the same shape as
/// RetainerSubscription: the obligation is to prove what THIS subscriber saw.
model TrainingSubscription {
  id String @id @default(uuid()) @db.Uuid

  counselorId String    @db.Uuid
  counselor   Counselor @relation(fields: [counselorId], references: [id], onDelete: Restrict)

  annualPriceCents Int
  currency         String @db.VarChar(3)

  stripeSubscriptionId String @unique @db.VarChar(100)

  status TrainingSubscriptionStatus @default(ACTIVE)

  currentPeriodStart DateTime? @db.Timestamptz(6)
  currentPeriodEnd   DateTime? @db.Timestamptz(6)
  canceledAt         DateTime? @db.Timestamptz(6)
  /// Always the end of a paid-for year, never earlier.
  cancelEffectiveAt  DateTime? @db.Timestamptz(6)

  consentTermsText String
  consentTermsHash String   @db.VarChar(64)
  consentedAt      DateTime @db.Timestamptz(6)
  consentIpAddress String?  @db.VarChar(45)
  consentUserAgent String?  @db.VarChar(300)

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([counselorId, status])
  @@map("training_subscriptions")
}
```

Add to `model Counselor`'s relation block:

```prisma
  trainingSubscriptions TrainingSubscription[]
```

Follow `docs/schema-changes.md` to create `prisma/migrations/20260907010000_add_training_subscriptions/migration.sql`, prepending:

```sql
-- Annual training subscriptions.
--
-- Recurring billing makes this a negative-option sale under FTC ROSCA, so the
-- consent evidence is stored inline exactly as RetainerSubscription does:
-- the exact disclosure text the subscriber saw, its hash, timestamp, IP and
-- user agent.
```

Then `npx prisma migrate deploy && npx prisma generate && npm run db:check`.

- [ ] **Step 4: The subscription ledger**

Create `src/lib/training/subscription.ts`:

```ts
import crypto from 'crypto'
import { PrismaClient } from '@prisma/client'
import { hashTerms, validateAutoRenewalConsent, buildTrainingTerms } from '@/lib/pricing/rosca'
import type { PaymentGatewayAdapter } from '@/lib/escrow/gateway'

const prisma = new PrismaClient()

/** The published annual price. One product, one rate. */
export const TRAINING_ANNUAL_PRICE_CENTS = 14900

export async function createTrainingSubscription(input: {
  counselorId: string
  clientEmail: string
  acknowledged: boolean
  ipAddress: string | null
  userAgent: string | null
  successUrl: string
  cancelUrl: string
  gateway: PaymentGatewayAdapter
}): Promise<{ subscriptionId: string; checkoutUrl: string }> {
  const termsText = buildTrainingTerms({
    annualPriceCents: TRAINING_ANNUAL_PRICE_CENTS,
    currency: 'USD',
  })

  const consent = validateAutoRenewalConsent({
    termsText,
    termsHash: hashTerms(termsText),
    acknowledged: input.acknowledged,
  })
  if (consent.status === 'REJECTED') {
    throw new Error(`Training consent invalid: ${consent.reason}`)
  }

  const record = await prisma.trainingSubscription.create({
    data: {
      counselorId: input.counselorId,
      annualPriceCents: TRAINING_ANNUAL_PRICE_CENTS,
      currency: 'USD',
      stripeSubscriptionId: `pending_${crypto.randomUUID()}`,
      consentTermsText: termsText,
      consentTermsHash: hashTerms(termsText),
      consentedAt: new Date(),
      consentIpAddress: input.ipAddress,
      consentUserAgent: input.userAgent,
    },
    select: { id: true },
  })

  const { checkoutUrl } = await input.gateway.createSubscriptionCheckout({
    subscriptionRecordId: record.id,
    monthlyAmountCents: TRAINING_ANNUAL_PRICE_CENTS,
    currency: 'USD',
    productName: 'MyVow professional training (annual)',
    clientEmail: input.clientEmail,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
  })

  return { subscriptionId: record.id, checkoutUrl }
}

/**
 * Stops future billing. One call, no retention flow -- ROSCA requires
 * cancellation to be at least as easy as signing up.
 */
export async function cancelTrainingSubscription(input: {
  subscriptionId: string
  gateway: PaymentGatewayAdapter
}): Promise<{ cancelEffectiveAt: Date | null }> {
  const sub = await prisma.trainingSubscription.findUnique({
    where: { id: input.subscriptionId },
    select: { id: true, stripeSubscriptionId: true, currentPeriodEnd: true, status: true },
  })
  if (!sub) throw new Error(`Unknown training subscription ${input.subscriptionId}`)
  if (sub.status === 'CANCELED') return { cancelEffectiveAt: sub.currentPeriodEnd }

  const { cancelAt } = await input.gateway.cancelSubscriptionAtPeriodEnd(sub.stripeSubscriptionId)
  const effective = cancelAt ?? sub.currentPeriodEnd

  await prisma.trainingSubscription.update({
    where: { id: sub.id },
    data: { status: 'CANCELED', canceledAt: new Date(), cancelEffectiveAt: effective },
  })

  return { cancelEffectiveAt: effective }
}
```

**The gateway needs a billing interval.** `createSubscriptionCheckout` was written for monthly retainers and hardcodes `interval: 'month'`, so an annual subscription would bill twelve times too often. Three edits:

In `src/lib/escrow/gateway.ts`, extend the request type:

```ts
  createSubscriptionCheckout(req: {
    subscriptionRecordId: string
    /** The recurring amount, per interval. */
    monthlyAmountCents: number
    currency: string
    productName: string
    clientEmail: string
    successUrl: string
    cancelUrl: string
    /** Billing interval. Defaults to monthly, which retainers rely on. */
    interval?: 'month' | 'year'
  }): Promise<{ checkoutUrl: string }>
```

In `src/lib/escrow/stripe-gateway.ts`, use it:

```ts
            unit_amount: req.monthlyAmountCents,
            recurring: { interval: req.interval ?? 'month' },
```

`FakeGateway.createSubscriptionCheckout` already destructures only `subscriptionRecordId`, so it needs no change.

Then in `createTrainingSubscription` above, add `interval: 'year'` to the `createSubscriptionCheckout` call.

- [ ] **Step 5: The routes**

Create `src/app/api/training/subscription/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { createTrainingSubscription } from '@/lib/training/subscription'
import { buildTrainingTerms } from '@/lib/pricing/rosca'
import { TRAINING_ANNUAL_PRICE_CENTS } from '@/lib/training/subscription'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

const bodySchema = z.object({
  /** Separate, affirmative consent to automatic renewal. ROSCA requires it to
   * be its own act, not bundled into terms acceptance. */
  acknowledgedAutoRenewal: z.literal(true),
})

/** The disclosure, readable before anyone commits to anything. */
export async function GET() {
  return NextResponse.json({
    annualPriceCents: TRAINING_ANNUAL_PRICE_CENTS,
    currency: 'USD',
    termsText: buildTrainingTerms({
      annualPriceCents: TRAINING_ANNUAL_PRICE_CENTS,
      currency: 'USD',
    }),
  })
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please confirm you understand this renews automatically each year.' },
      { status: 400 }
    )
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const counselor = user
    ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
    : null
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const result = await createTrainingSubscription({
      counselorId: counselor.id,
      clientEmail: session.user.email,
      acknowledged: parsed.data.acknowledgedAutoRenewal,
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: req.headers.get('user-agent')?.slice(0, 300) ?? null,
      successUrl: `${baseUrl}/coach/provider-dashboard/training?subscribed=1`,
      cancelUrl: `${baseUrl}/coach/provider-dashboard/training`,
      gateway: stripeGateway,
    })
    return NextResponse.json(result, { status: 201 })
  } catch (err) {
    console.error('[training] subscription failed', err)
    return NextResponse.json({ error: 'Could not start this subscription.' }, { status: 500 })
  }
}
```

Create `src/app/api/training/subscription/[subscriptionId]/cancel/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { cancelTrainingSubscription } from '@/lib/training/subscription'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Click-to-cancel. One POST, no body, no retention offer, no reason field.
 * ROSCA requires cancellation to be at least as easy as signing up.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ subscriptionId: string }> }
) {
  const { subscriptionId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const sub = await prisma.trainingSubscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, counselor: { select: { userId: true } } },
  })
  if (!sub) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user || user.id !== sub.counselor.userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const { cancelEffectiveAt } = await cancelTrainingSubscription({
      subscriptionId,
      gateway: stripeGateway,
    })
    return NextResponse.json({ ok: true, cancelEffectiveAt })
  } catch (err) {
    console.error('[training] cancel failed', err)
    return NextResponse.json({ error: 'Could not cancel this subscription.' }, { status: 500 })
  }
}
```

- [ ] **Step 6: Verify**

```bash
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
npm test
npm run db:check
echo "terms   $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/api/training/subscription)"
echo "sub     $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/training/subscription -H 'Content-Type: application/json' -d '{}')"
echo "cancel  $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/training/subscription/x/cancel)"
```

Expected: terms `200` (public by design — the disclosure must be readable before committing), the other two `401`.

- [ ] **Step 7: Commit**

```bash
git add src/lib/pricing/rosca.ts src/lib/pricing/retainer-ledger.ts __tests__/pricing-rosca.test.ts src/lib/training/subscription.ts src/lib/escrow/gateway.ts src/lib/escrow/stripe-gateway.ts src/app/api/training/subscription prisma/schema.prisma prisma/migrations
git commit -m "Add annual training subscriptions with ROSCA handling"
```

---

## Verification checklist

- [ ] `npm test` — all suites pass, including the credential-label regression across all four accreditation combinations
- [ ] `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` reports `0`
- [ ] `npm run db:check` — migration history rebuilds the schema exactly
- [ ] No string literal "CEU" or "continuing education" appears outside `credentialWording`: `grep -rn "CEU\|continuing education" src --include=*.ts --include=*.tsx | grep -v credential.ts`
- [ ] A course with only one accreditation field still reads `TRAINING`
- [ ] A training record's label never changes when the course's accreditation changes
- [ ] Provider courses do not appear in `/api/courses`; client courses do not appear in `/api/training/courses`
- [ ] A lapsed badge changes nothing about the counselor's listing
- [ ] A provider course refuses access with neither a subscription nor a paid enrollment
- [ ] Every authenticated training route returns 401 signed out; enrollment returns 403 for a non-counselor
