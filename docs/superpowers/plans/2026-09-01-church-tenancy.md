# Church Tenancy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make churches real on the platform — a roster, an invitation flow, and church-scoped discount codes — while guaranteeing a church can never see what its members do here.

**Architecture:** The member view is a pure function with a pinned key set, so the visibility boundary is enforced by a test rather than by reviewer discipline. Discount scoping extends the existing C2a engine rather than adding a second one.

**Tech Stack:** Next.js 15 (App Router), Prisma 5 + PostgreSQL, TypeScript 5, Jest 29, Zod 3.

**Spec:** `docs/superpowers/specs/2026-09-01-church-tenancy-design.md`

## Global Constraints

- **A church administrator sees a roster and nothing else.** No counseling activity, no AI usage, no journal, no crisis flags, no course progress. Enforced by a pinned key set with a regression test. If a task appears to need a member's activity, stop and raise it.
- **`ChurchMembership` keys on `userId`, not `subjectId`** — deliberate, because a roster is a list of named people. Safe because clinical tables key on `subjectId` with no foreign key back to `User`.
- **Invitation is church-initiated; membership is member-accepted.** An `INVITED` row confers nothing.
- **Invite tokens are 32 random bytes and single-use**, cleared on acceptance.
- **Only an `ADMIN` membership may invite or remove.**
- **Extend the existing `validateDiscountCode`; do not write a second engine.**
- **No church subscription columns.** The B2B billing line is unbuilt and a speculative column is worse than adding one later.
- **The church portal is gated by membership at the route and page level, not by `src/middleware.ts`.** Every other portal is gated in middleware; this one deliberately is not.
- Follow existing conventions: `@/` alias, `@@map()` snake_case, `@db.Timestamptz(6)`, `@db.Uuid` for new keys, `///` comments explaining *why*.
- Schema changes follow `docs/schema-changes.md`. `npm run db:check` after the migration.
- Verify with `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` — piping into `head` reports head's status, not the compiler's.
- Commit after every task. `npm test` before each commit.

---

### Task 1: The member view and its boundary

The pure core. This is the property the whole subsystem exists to guarantee, so it is built and pinned first.

**Files:**
- Create: `src/lib/church/member-view.ts`
- Test: `__tests__/church-member-view.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `CHURCH_MEMBER_VIEW_FIELDS: readonly ['memberName', 'role', 'status', 'joinedAt']`
  - `interface ChurchMemberSource { memberName: string; role: 'MEMBER' | 'LEADER' | 'ADMIN'; status: 'INVITED' | 'ACTIVE' | 'REMOVED'; joinedAt: Date | null }`
  - `churchMemberView(source: ChurchMemberSource & Record<string, unknown>): Record<string, unknown>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/church-member-view.test.ts`:

```ts
import { churchMemberView, CHURCH_MEMBER_VIEW_FIELDS } from '@/lib/church/member-view'

const base = {
  memberName: 'David Adeyemi',
  role: 'MEMBER' as const,
  status: 'ACTIVE' as const,
  joinedAt: new Date('2026-09-01T00:00:00Z'),
}

describe('churchMemberView', () => {
  it('returns the four roster fields', () => {
    const view = churchMemberView(base)
    expect(Object.keys(view).sort()).toEqual([...CHURCH_MEMBER_VIEW_FIELDS].sort())
    expect(view.memberName).toBe('David Adeyemi')
    expect(view.role).toBe('MEMBER')
    expect(view.status).toBe('ACTIVE')
  })

  it('renders joinedAt as a date string, and null while invited', () => {
    expect(churchMemberView(base).joinedAt).toBe('2026-09-01')
    expect(churchMemberView({ ...base, status: 'INVITED', joinedAt: null }).joinedAt).toBeNull()
  })

  // THE test for this subsystem. "Can we see which of our couples are
  // struggling" is a reasonable-sounding request from a pastor who wants to
  // help, and the answer has to be structurally no. If someone widens the
  // roster query later, this fails.
  it('REGRESSION: strips every field that is not on the roster', () => {
    const contaminated = {
      ...base,
      // Things that must never reach a church, drawn from the real models:
      subjectId: 'subject-token',
      userId: 'user-id',
      email: 'david@example.invalid',
      caseProfileId: 'case-1',
      riskLevel: 'URGENT',
      lastCrisisEventAt: new Date(),
      aiConversationCount: 12,
      journalEntryCount: 40,
      counselingSessionId: 'session-1',
      courseProgress: 0.5,
    }
    const view = churchMemberView(contaminated)
    expect(Object.keys(view).sort()).toEqual([...CHURCH_MEMBER_VIEW_FIELDS].sort())

    const serialised = JSON.stringify(view)
    for (const leak of [
      'subject-token',
      'user-id',
      'david@example.invalid',
      'case-1',
      'URGENT',
      'session-1',
    ]) {
      expect(serialised).not.toContain(leak)
    }
  })

  it('REGRESSION: the field list itself is exactly four entries', () => {
    // Guards against someone quietly appending to the constant.
    expect(CHURCH_MEMBER_VIEW_FIELDS).toHaveLength(4)
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/church-member-view.test.ts`
Expected: FAIL — `Cannot find module '@/lib/church/member-view'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/church/member-view.ts`:

```ts
/**
 * What a church may see about one of its members.
 *
 * This is the governing property of church tenancy: a church administrator
 * sees a roster and nothing else. No counseling activity, no AI usage, no
 * journal, no crisis flags, no course progress.
 *
 * It is a whitelist rather than a set of omissions, and it is pinned by a
 * regression test, because the request that erodes it will sound entirely
 * reasonable -- a pastor asking which of their couples are struggling, meaning
 * only to help. The answer has to be structurally no rather than a policy
 * someone can relax under pressure.
 */
export const CHURCH_MEMBER_VIEW_FIELDS = [
  'memberName',
  'role',
  'status',
  'joinedAt',
] as const

export interface ChurchMemberSource {
  memberName: string
  role: 'MEMBER' | 'LEADER' | 'ADMIN'
  status: 'INVITED' | 'ACTIVE' | 'REMOVED'
  /** Null until the invitation is accepted. */
  joinedAt: Date | null
}

/**
 * Projects a membership row onto the roster view.
 *
 * Takes a widened type on purpose: callers pass whole Prisma rows, and this
 * function is the place that guarantees nothing extra escapes. Adding a field
 * here is a deliberate act with a failing test attached.
 */
export function churchMemberView(
  source: ChurchMemberSource & Record<string, unknown>
): Record<string, unknown> {
  return {
    memberName: source.memberName,
    role: source.role,
    status: source.status,
    // Date only. A precise timestamp of when somebody joined their church is
    // more than a roster needs.
    joinedAt: source.joinedAt ? source.joinedAt.toISOString().slice(0, 10) : null,
  }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/church-member-view.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/church/member-view.ts __tests__/church-member-view.test.ts
git commit -m "Add the church member view and pin its boundary"
```

---

### Task 2: Church schema

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260906000000_add_church_tenancy/migration.sql`

**Interfaces:**
- Consumes: existing `User`, `PastoralExtension`, `DiscountCode`.
- Produces: enums `ChurchMemberRole`, `ChurchMemberStatus`; models `Church`, `ChurchMembership`; real foreign keys on the two reserved columns.

- [ ] **Step 1: Add the models**

Append to `prisma/schema.prisma`:

```prisma
// ===========================================================================
// CHURCH TENANCY
//
// The governing property: a church administrator sees a roster and nothing
// else. Enforced in src/lib/church/member-view.ts as a pinned whitelist, not
// by careful querying.
// ===========================================================================

enum ChurchMemberRole {
  MEMBER
  LEADER
  ADMIN
}

enum ChurchMemberStatus {
  /// Invited by the church, has not accepted. Confers nothing.
  INVITED
  ACTIVE
  REMOVED
}

/// A congregation on the platform.
///
/// Created by platform staff during B2B onboarding rather than self-service:
/// churches arrive through a sales conversation, and a public directory would
/// be a much larger surface than this needs.
model Church {
  id   String @id @default(uuid()) @db.Uuid
  name String @db.VarChar(200)
  slug String @unique @db.VarChar(80)

  city    String? @db.VarChar(120)
  region  String? @db.VarChar(120)
  country String? @db.VarChar(2)

  contactEmail String? @db.VarChar(200)

  isActive Boolean @default(true)

  memberships        ChurchMembership[]
  discountCodes      DiscountCode[]
  pastoralExtensions PastoralExtension[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([isActive, slug])
  @@map("churches")
}

/// Somebody's affiliation with a church.
///
/// Keys on userId rather than subjectId -- a deliberate departure from every
/// other ledger here. A church roster is by design a list of named people, so
/// the pseudonym would be indirection with no benefit: the church sees the
/// names either way.
///
/// It is safe precisely BECAUSE the clinical tables key on subjectId with no
/// foreign key back to User. There is no join path from a membership row to a
/// counseling record, an AI conversation or a case profile.
model ChurchMembership {
  id String @id @default(uuid()) @db.Uuid

  churchId String @db.Uuid
  church   Church @relation(fields: [churchId], references: [id], onDelete: Cascade)

  userId String
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  role   ChurchMemberRole   @default(MEMBER)
  status ChurchMemberStatus @default(INVITED)

  invitedByUserId String?
  invitedAt       DateTime  @default(now()) @db.Timestamptz(6)
  acceptedAt      DateTime? @db.Timestamptz(6)

  /// 32 random bytes as hex. Single-use: cleared on acceptance, so a forwarded
  /// invitation cannot enrol a third person.
  inviteToken String? @unique @db.VarChar(64)

  @@unique([churchId, userId])
  @@index([churchId, status])
  @@index([userId, status])
  @@map("church_memberships")
}
```

In `model User`, add to the relation block:

```prisma
  churchMemberships ChurchMembership[]
```

In `model PastoralExtension`, replace the bare column with a real relation:

```prisma
  /// The congregation this coach serves. SetNull rather than Cascade: a church
  /// leaving the platform must not delete a counselor's credential record.
  associatedLocalChurchId String? @db.Uuid
  associatedLocalChurch   Church? @relation(fields: [associatedLocalChurchId], references: [id], onDelete: SetNull)
```

In `model DiscountCode`, replace the bare column with a real relation:

```prisma
  ownerChurchId String? @db.Uuid
  ownerChurch   Church? @relation(fields: [ownerChurchId], references: [id], onDelete: Cascade)
```

and delete the `/// Reserved for subsystem D. Always null until church tenancy exists.` comment above it, replacing with:

```prisma
  /// Set when ownerType is CHURCH. Resolved against the buyer's active
  /// memberships in src/lib/pricing/discounts.ts.
```

- [ ] **Step 2: Generate and apply the migration**

Follow `docs/schema-changes.md`. Create the shadow database, generate the diff into `prisma/migrations/20260906000000_add_church_tenancy/migration.sql`, and prepend:

```sql
-- Church tenancy.
--
-- Makes two already-reserved columns real:
-- pastoral_extensions.associatedLocalChurchId and
-- discount_codes.ownerChurchId, both of which existed as bare uuids with
-- nothing to point at.
--
-- church_memberships keys on userId rather than subjectId, deliberately: a
-- roster is a list of named people. It is safe because the clinical tables
-- key on subjectId with no foreign key back to User, so no join path exists
-- from a membership to a counseling record.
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
git commit -m "Add church and membership schema"
```

---

### Task 3: Membership rules and church-scoped discounts

**Files:**
- Create: `src/lib/church/membership.ts`
- Modify: `src/lib/pricing/discounts.ts`
- Modify: `src/lib/pricing/redeem.ts`
- Test: `__tests__/church-membership.test.ts`
- Modify: `__tests__/pricing-discounts.test.ts`

**Interfaces:**
- Consumes: `validateDiscountCode` from `@/lib/pricing/discounts`.
- Produces:
  - `mintInviteToken(): string`
  - `canAdminister(role: 'MEMBER' | 'LEADER' | 'ADMIN'): boolean`
  - `confersMembership(status: 'INVITED' | 'ACTIVE' | 'REMOVED'): boolean`
  - `activeChurchIdsForSubject(subjectId: string): Promise<string[]>`
  - `DiscountContext` gains `subjectChurchIds: string[]`

- [ ] **Step 1: Write the failing test**

Create `__tests__/church-membership.test.ts`:

```ts
import { mintInviteToken, canAdminister, confersMembership } from '@/lib/church/membership'

describe('mintInviteToken', () => {
  it('is 64 hex characters, from 32 random bytes', () => {
    expect(mintInviteToken()).toMatch(/^[0-9a-f]{64}$/)
  })

  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 500 }, () => mintInviteToken()))
    expect(seen.size).toBe(500)
  })
})

describe('canAdminister', () => {
  it('allows an admin', () => {
    expect(canAdminister('ADMIN')).toBe(true)
  })

  // A leader helps run the congregation but does not control the roster.
  it('refuses a leader and a member', () => {
    expect(canAdminister('LEADER')).toBe(false)
    expect(canAdminister('MEMBER')).toBe(false)
  })
})

describe('confersMembership', () => {
  it('only an accepted membership counts', () => {
    expect(confersMembership('ACTIVE')).toBe(true)
  })

  // An invitation somebody never accepted is not an affiliation.
  it('an invitation confers nothing', () => {
    expect(confersMembership('INVITED')).toBe(false)
  })

  it('a removed member confers nothing', () => {
    expect(confersMembership('REMOVED')).toBe(false)
  })
})
```

Append to `__tests__/pricing-discounts.test.ts`:

```ts
// Church codes were rejected by construction until church tenancy existed.
// Now they resolve against the buyer's active memberships.
describe('validateDiscountCode — CHURCH scoping', () => {
  const CHURCH_A = '11111111-1111-1111-1111-111111111111'
  const CHURCH_B = '22222222-2222-2222-2222-222222222222'

  function churchCandidate(ownerChurchId: string): DiscountCandidate {
    return {
      ownerType: 'CHURCH',
      ownerCounselorId: null,
      ownerChurchId,
      discountType: 'PERCENTAGE',
      discountValue: 2500,
      currency: null,
      maxRedemptions: 100,
      currentRedemptions: 0,
      perClientLimit: 1,
      validFrom: new Date('2026-08-01T00:00:00Z'),
      validUntil: new Date('2026-10-01T00:00:00Z'),
      isActive: true,
    }
  }

  it('REGRESSION: a church code applies to that church and no other', () => {
    for (const owner of [CHURCH_A, CHURCH_B]) {
      for (const memberOf of [CHURCH_A, CHURCH_B]) {
        const verdict = validateDiscountCode(
          churchCandidate(owner),
          context({ subjectChurchIds: [memberOf] })
        )
        if (owner === memberOf) {
          expect(verdict.status).toBe('APPROVED')
        } else {
          expect(verdict).toEqual({ status: 'REJECTED', reason: 'OWNER_MISMATCH' })
        }
      }
    }
  })

  it('rejects a church code for someone in no church', () => {
    expect(validateDiscountCode(churchCandidate(CHURCH_A), context({ subjectChurchIds: [] }))).toEqual(
      { status: 'REJECTED', reason: 'OWNER_MISMATCH' }
    )
  })

  it('applies when the buyer belongs to several churches including the owner', () => {
    expect(
      validateDiscountCode(
        churchCandidate(CHURCH_A),
        context({ subjectChurchIds: [CHURCH_B, CHURCH_A] })
      ).status
    ).toBe('APPROVED')
  })

  it('rejects a church code with no owning church set', () => {
    const broken = { ...churchCandidate(CHURCH_A), ownerChurchId: null }
    expect(validateDiscountCode(broken, context({ subjectChurchIds: [CHURCH_A] }))).toEqual({
      status: 'REJECTED',
      reason: 'OWNER_MISMATCH',
    })
  })
})
```

In the same file, extend the existing `candidate()` helper to include `ownerChurchId: null`, and the `context()` helper to include `subjectChurchIds: []`.

- [ ] **Step 2: Run the tests and verify they fail**

Run: `npx jest __tests__/church-membership.test.ts __tests__/pricing-discounts.test.ts`
Expected: FAIL — missing module, and `ownerChurchId` / `subjectChurchIds` not on the types.

- [ ] **Step 3: Write the membership rules**

Create `src/lib/church/membership.ts`:

```ts
import crypto from 'crypto'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

/** Single-use invitation token. Cleared on acceptance. */
export function mintInviteToken(): string {
  return crypto.randomBytes(32).toString('hex')
}

/**
 * Whether a role may manage the roster.
 *
 * A LEADER helps run the congregation but does not control who is on the
 * platform roster or who holds a discount code.
 */
export function canAdminister(role: 'MEMBER' | 'LEADER' | 'ADMIN'): boolean {
  return role === 'ADMIN'
}

/**
 * Whether a membership status is an actual affiliation.
 *
 * An invitation somebody never accepted is not one, and neither is a removed
 * membership. Only ACTIVE confers church-scoped benefits or counts on the
 * roster as a member.
 */
export function confersMembership(status: 'INVITED' | 'ACTIVE' | 'REMOVED'): boolean {
  return status === 'ACTIVE'
}

/**
 * The churches a buyer actually belongs to, for discount scoping.
 *
 * Resolves the pseudonymous subject token to the user, then to their accepted
 * memberships. Invited and removed rows are excluded by the query, so a
 * pending invitation cannot be used to claim a church discount.
 */
export async function activeChurchIdsForSubject(subjectId: string): Promise<string[]> {
  const user = await prisma.user.findFirst({
    where: { subjectId },
    select: { id: true },
  })
  if (!user) return []

  const memberships = await prisma.churchMembership.findMany({
    where: { userId: user.id, status: 'ACTIVE' },
    select: { churchId: true },
  })
  return memberships.map((m) => m.churchId)
}
```

- [ ] **Step 4: Extend the discount engine**

In `src/lib/pricing/discounts.ts`, add `ownerChurchId` to `DiscountCandidate`:

```ts
  ownerCounselorId: string | null
  /** Set when ownerType is CHURCH. */
  ownerChurchId: string | null
```

Add `subjectChurchIds` to `DiscountContext`:

```ts
  counselorId: string
  /** Churches the buyer has an ACTIVE membership in. */
  subjectChurchIds: string[]
```

Replace the `ownsThisSale` CHURCH branch. The current body ends:

```ts
  return false
}
```

Change the whole function to:

```ts
function ownsThisSale(candidate: DiscountCandidate, context: DiscountContext): boolean {
  if (candidate.ownerType === 'PLATFORM') return true
  if (candidate.ownerType === 'COUNSELOR') {
    return (
      candidate.ownerCounselorId !== null && candidate.ownerCounselorId === context.counselorId
    )
  }
  // CHURCH: the buyer must actually belong to the owning church. An invited or
  // removed membership is excluded upstream, so only accepted affiliations
  // reach here.
  return (
    candidate.ownerChurchId !== null && context.subjectChurchIds.includes(candidate.ownerChurchId)
  )
}
```

and delete the comment above it that says CHURCH codes are rejected because there is no membership to check, replacing it with:

```ts
/**
 * Whether this code's owner sells the thing being bought.
 *
 * THIS IS A SECURITY BOUNDARY, not a filter. A code owned by counselor A
 * applying to counselor B's service would let one counselor spend another's
 * margin, and a church code applying outside its congregation would give away
 * a discount the church is funding. Named regression tests cover both.
 */
```

- [ ] **Step 5: Wire it at the call sites**

In `src/lib/pricing/redeem.ts`, add the import:

```ts
import { activeChurchIdsForSubject } from '@/lib/church/membership'
```

Inside `resolveDiscount`, after the `subjectRedemptions` count, add:

```ts
  const subjectChurchIds = await activeChurchIdsForSubject(input.subjectId)
```

and pass both new fields into `validateDiscountCode` — `ownerChurchId: record.ownerChurchId` in the candidate, and `subjectChurchIds` in the context.

Then in `src/lib/courses/enrollment.ts`, the course-sale call site builds the same two structures. Add the same import, resolve the memberships the same way, and pass `ownerChurchId: record.ownerChurchId` and `subjectChurchIds` there too — a church code should work on a course, which is the main reason churches want one.

- [ ] **Step 6: Run the tests and verify they pass**

```bash
npx jest __tests__/church-membership.test.ts __tests__/pricing-discounts.test.ts
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
```

Expected: PASS, no type errors.

- [ ] **Step 7: Commit**

```bash
git add src/lib/church/membership.ts src/lib/pricing/discounts.ts src/lib/pricing/redeem.ts src/lib/courses/enrollment.ts __tests__/church-membership.test.ts __tests__/pricing-discounts.test.ts
git commit -m "Add membership rules and church-scoped discount codes"
```

---

### Task 4: Church routes

**Files:**
- Create: `src/app/api/church/[churchId]/members/route.ts`
- Create: `src/app/api/church/[churchId]/invite/route.ts`
- Create: `src/app/api/church/invites/[token]/accept/route.ts`
- Create: `src/app/api/church/[churchId]/members/[membershipId]/route.ts`
- Create: `src/app/api/admin/churches/route.ts`

**Interfaces:**
- Consumes: `churchMemberView` from `@/lib/church/member-view`; `mintInviteToken`, `canAdminister` from `@/lib/church/membership`.
- Produces: five routes.

- [ ] **Step 1: A shared authorization helper**

Add to `src/lib/church/membership.ts`:

```ts
/**
 * Resolves the signed-in user's membership of one church.
 *
 * Every church route authorises through this rather than trusting anything in
 * the request, so a member of one church cannot act on another's roster.
 */
export async function membershipFor(
  email: string,
  churchId: string
): Promise<{ userId: string; role: 'MEMBER' | 'LEADER' | 'ADMIN'; status: string } | null> {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (!user) return null

  const membership = await prisma.churchMembership.findUnique({
    where: { churchId_userId: { churchId, userId: user.id } },
    select: { role: true, status: true },
  })
  if (!membership) return null

  return { userId: user.id, role: membership.role, status: membership.status }
}
```

- [ ] **Step 2: The roster route**

Create `src/app/api/church/[churchId]/members/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { churchMemberView } from '@/lib/church/member-view'
import { canAdminister, membershipFor } from '@/lib/church/membership'

/**
 * The roster.
 *
 * Every row goes through churchMemberView, which is a whitelist. Do not select
 * additional fields and return them directly -- the whole point of that
 * function is that widening the roster requires a deliberate change with a
 * failing test attached.
 */
export async function GET(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const membership = await membershipFor(session.user.email, churchId)
  if (!membership || membership.status !== 'ACTIVE' || !canAdminister(membership.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const rows = await prisma.churchMembership.findMany({
    where: { churchId, status: { in: ['INVITED', 'ACTIVE'] } },
    orderBy: [{ status: 'asc' }, { invitedAt: 'desc' }],
    select: {
      id: true,
      role: true,
      status: true,
      acceptedAt: true,
      user: { select: { firstName: true, lastName: true } },
    },
  })

  const members = rows.map((row) => ({
    id: row.id,
    ...churchMemberView({
      memberName: [row.user.firstName, row.user.lastName].filter(Boolean).join(' ').trim() || 'Member',
      role: row.role,
      status: row.status,
      joinedAt: row.acceptedAt,
    }),
  }))

  return NextResponse.json({ members })
}
```

- [ ] **Step 3: Invite and accept**

Create `src/app/api/church/[churchId]/invite/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor, mintInviteToken } from '@/lib/church/membership'

const bodySchema = z.object({
  email: z.string().email(),
  role: z.enum(['MEMBER', 'LEADER', 'ADMIN']).default('MEMBER'),
})

/**
 * Invites somebody to a church.
 *
 * The church initiates, but the invited person accepts. Appearing on a
 * congregation's roster is a public-facing affiliation inside their own
 * church, so it should be an act they took -- the row confers nothing until
 * they do.
 */
export async function POST(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please give a valid email address.' }, { status: 400 })
  }

  const invitee = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true },
  })
  if (!invitee) {
    // Deliberate: the invitation needs an account to attach to. Saying so is
    // more useful than a silent pending row nobody can act on.
    return NextResponse.json(
      { error: 'No MyVow account found for that email address. Ask them to sign up first.' },
      { status: 404 }
    )
  }

  const token = mintInviteToken()
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  await prisma.churchMembership.upsert({
    where: { churchId_userId: { churchId, userId: invitee.id } },
    create: {
      churchId,
      userId: invitee.id,
      role: parsed.data.role,
      status: 'INVITED',
      invitedByUserId: actor.userId,
      inviteToken: token,
    },
    // Re-inviting a removed or pending member issues a fresh token rather
    // than failing on the unique constraint.
    update: {
      role: parsed.data.role,
      status: 'INVITED',
      invitedByUserId: actor.userId,
      invitedAt: new Date(),
      acceptedAt: null,
      inviteToken: token,
    },
  })

  return NextResponse.json({ inviteUrl: `${baseUrl}/church/invite/${token}` }, { status: 201 })
}
```

Create `src/app/api/church/invites/[token]/accept/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const membership = await prisma.churchMembership.findUnique({
    where: { inviteToken: token },
    select: { id: true, userId: true, churchId: true, status: true },
  })

  // One message for an unknown, used, or mis-addressed token, so a forwarded
  // link reveals nothing about which invitations exist.
  const invalid = NextResponse.json(
    { error: 'That invitation is no longer valid.' },
    { status: 409 }
  )
  if (!membership || membership.status !== 'INVITED') return invalid
  // The invitation was addressed to one account; it is not transferable.
  if (membership.userId !== user.id) return invalid

  await prisma.churchMembership.update({
    where: { id: membership.id },
    data: { status: 'ACTIVE', acceptedAt: new Date(), inviteToken: null },
  })

  return NextResponse.json({ churchId: membership.churchId })
}
```

- [ ] **Step 4: Removal**

Create `src/app/api/church/[churchId]/members/[membershipId]/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'

/**
 * Removes somebody from the roster.
 *
 * Marks REMOVED rather than deleting: the row is the record that they were
 * once affiliated, which matters if a church discount they used is ever
 * questioned.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ churchId: string; membershipId: string }> }
) {
  const { churchId, membershipId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const target = await prisma.churchMembership.findUnique({
    where: { id: membershipId },
    select: { id: true, churchId: true, userId: true },
  })
  // Scoped to this church: an admin of one church must not be able to remove
  // somebody from another by guessing a membership id.
  if (!target || target.churchId !== churchId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  if (target.userId === actor.userId) {
    return NextResponse.json(
      { error: 'You cannot remove yourself. Ask another administrator.' },
      { status: 409 }
    )
  }

  await prisma.churchMembership.update({
    where: { id: membershipId },
    data: { status: 'REMOVED', inviteToken: null },
  })

  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 5: Platform staff create churches**

Create `src/app/api/admin/churches/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

const bodySchema = z.object({
  name: z.string().min(2).max(200),
  slug: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Lowercase letters, numbers and hyphens only.'),
  city: z.string().max(120).optional(),
  region: z.string().max(120).optional(),
  country: z.string().length(2).optional(),
  contactEmail: z.string().email().optional(),
  /** The first administrator. Churches arrive through a sales conversation. */
  adminEmail: z.string().email(),
})

export async function POST(req: Request) {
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
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  const admin = await prisma.user.findUnique({
    where: { email: parsed.data.adminEmail },
    select: { id: true },
  })
  if (!admin) {
    return NextResponse.json(
      { error: 'No MyVow account found for that administrator email.' },
      { status: 404 }
    )
  }

  try {
    const church = await prisma.$transaction(async (tx) => {
      const created = await tx.church.create({
        data: {
          name: parsed.data.name,
          slug: parsed.data.slug,
          city: parsed.data.city ?? null,
          region: parsed.data.region ?? null,
          country: parsed.data.country ?? null,
          contactEmail: parsed.data.contactEmail ?? null,
        },
        select: { id: true, slug: true },
      })
      // The first admin is active immediately: they are the person the sale
      // was made to, and somebody has to be able to invite everyone else.
      await tx.churchMembership.create({
        data: {
          churchId: created.id,
          userId: admin.id,
          role: 'ADMIN',
          status: 'ACTIVE',
          invitedByUserId: user.id,
          acceptedAt: new Date(),
        },
      })
      return created
    })
    return NextResponse.json(church, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'That slug is already taken.' }, { status: 409 })
  }
}
```

- [ ] **Step 6: Verify**

```bash
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
npm test
```

Then with the dev server running on port 3000 (never a second one):

```bash
CID=00000000-0000-0000-0000-000000000000
echo "roster        $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/api/church/$CID/members)"
echo "invite        $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/church/$CID/invite -H 'Content-Type: application/json' -d '{"email":"a@b.co"}')"
echo "accept        $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/church/invites/abc/accept)"
echo "remove        $(curl -s -o /dev/null -w '%{http_code}' -X DELETE http://localhost:3000/api/church/$CID/members/xyz)"
echo "create church $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/admin/churches -H 'Content-Type: application/json' -d '{}')"
```

Expected: `401` for all five.

- [ ] **Step 7: Commit**

```bash
git add src/lib/church/membership.ts src/app/api/church src/app/api/admin/churches
git commit -m "Add church roster, invitation and administration routes"
```

---

### Task 5: The church portal page

**Files:**
- Create: `src/app/church/dashboard/page.tsx`
- Create: `src/components/church/ChurchRoster.tsx`

**Interfaces:**
- Consumes: the routes from Task 4; `churchMemberView`, `canAdminister`, `membershipFor`.
- Produces: the page at `/church/dashboard`.

- [ ] **Step 1: Build the roster component**

Create `src/components/church/ChurchRoster.tsx`:

```tsx
'use client'

import { useState } from 'react'

interface RosterRow {
  id: string
  memberName: string
  role: 'MEMBER' | 'LEADER' | 'ADMIN'
  status: 'INVITED' | 'ACTIVE' | 'REMOVED'
  joinedAt: string | null
}

export function ChurchRoster({ churchId, initial }: { churchId: string; initial: RosterRow[] }) {
  const [rows, setRows] = useState(initial)
  const [email, setEmail] = useState('')
  const [inviteUrl, setInviteUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function invite() {
    setBusy(true)
    setError(null)
    setInviteUrl(null)
    try {
      const res = await fetch(`/api/church/${churchId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error ?? 'Could not send that invitation.')
      setInviteUrl(payload.inviteUrl)
      setEmail('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/church/${churchId}/members/${id}`, { method: 'DELETE' })
    if (res.ok) setRows((prev) => prev.filter((r) => r.id !== id))
  }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-1">
          <span className="block text-sm font-medium text-slate-700">Invite by email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="member@example.com"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <button
          type="button"
          onClick={invite}
          disabled={busy || !email}
          className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? 'Sending…' : 'Invite'}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
      {inviteUrl && (
        <p className="mt-3 break-all rounded bg-slate-50 p-3 text-xs text-slate-700">
          Share this link with them: <span className="font-mono">{inviteUrl}</span>
        </p>
      )}

      <table className="mt-6 w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase text-slate-500">
            <th className="py-2">Member</th>
            <th>Role</th>
            <th>Status</th>
            <th>Joined</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b">
              <td className="py-2">{row.memberName}</td>
              <td className="text-slate-600">{row.role.toLowerCase()}</td>
              <td>
                <span className={row.status === 'ACTIVE' ? 'text-green-700' : 'text-amber-700'}>
                  {row.status === 'ACTIVE' ? 'Joined' : 'Invited'}
                </span>
              </td>
              <td className="text-slate-600">{row.joinedAt ?? '—'}</td>
              <td className="text-right">
                <button
                  type="button"
                  onClick={() => remove(row.id)}
                  className="text-xs underline"
                >
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {rows.length === 0 && (
        <p className="mt-4 text-sm text-slate-500">
          Nobody has joined yet. Invite your first member above.
        </p>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Build the page**

Create `src/app/church/dashboard/page.tsx`:

```tsx
import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { churchMemberView } from '@/lib/church/member-view'
import { canAdminister } from '@/lib/church/membership'
import { ChurchRoster } from '@/components/church/ChurchRoster'

export const metadata = { title: 'Church | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * The church portal.
 *
 * Gated here rather than in src/middleware.ts, deliberately: church
 * administrators are not a global Role, they are users holding an ADMIN
 * membership. Every other portal in this codebase is gated by the role
 * hierarchy in middleware, and this one cannot be.
 */
export default async function ChurchDashboardPage() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) redirect('/auth/c/login?callbackUrl=/church/dashboard')

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const membership = user
    ? await prisma.churchMembership.findFirst({
        where: { userId: user.id, status: 'ACTIVE' },
        select: { churchId: true, role: true, church: { select: { name: true } } },
      })
    : null

  if (!membership || !canAdminister(membership.role)) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <h1 className="font-serif text-2xl">Church</h1>
        <p className="mt-3 text-sm text-slate-600">
          You do not administer a church on MyVow. If your church uses MyVow and you should
          have access, ask an existing administrator to invite you.
        </p>
      </div>
    )
  }

  const rows = await prisma.churchMembership.findMany({
    where: { churchId: membership.churchId, status: { in: ['INVITED', 'ACTIVE'] } },
    orderBy: [{ status: 'asc' }, { invitedAt: 'desc' }],
    select: {
      id: true,
      role: true,
      status: true,
      acceptedAt: true,
      user: { select: { firstName: true, lastName: true } },
    },
  })

  const members = rows.map((row) => ({
    id: row.id,
    ...churchMemberView({
      memberName:
        [row.user.firstName, row.user.lastName].filter(Boolean).join(' ').trim() || 'Member',
      role: row.role,
      status: row.status,
      joinedAt: row.acceptedAt,
    }),
  })) as {
    id: string
    memberName: string
    role: 'MEMBER' | 'LEADER' | 'ADMIN'
    status: 'INVITED' | 'ACTIVE' | 'REMOVED'
    joinedAt: string | null
  }[]

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">{membership.church.name}</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        Your congregation on MyVow. You can see who has joined and invite others.
      </p>

      <Card className="mt-4 max-w-2xl border-slate-200 bg-slate-50">
        <CardContent className="pt-6">
          <p className="text-sm text-slate-700">
            MyVow does not show you what your members do here. Whether someone is using the
            assistant, journalling, or working with a counselor is between them, their
            counselor and God &mdash; not something this page will ever tell you.
          </p>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Members</CardTitle>
        </CardHeader>
        <CardContent>
          <ChurchRoster churchId={membership.churchId} initial={members} />
        </CardContent>
      </Card>
    </div>
  )
}
```

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
npm test
curl -s -o /dev/null -w 'church dashboard %{http_code}\n' http://localhost:3000/church/dashboard
```

Expected: no type errors, tests pass, dashboard `307` to the member login (the page redirects when signed out).

- [ ] **Step 4: Commit**

```bash
git add src/app/church src/components/church
git commit -m "Add the church portal"
```

---

## Verification checklist

- [ ] `npm test` — all suites pass, including the member-view regression tests and the church discount pairings
- [ ] `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` reports `0`
- [ ] `npm run db:check` — migration history rebuilds the schema exactly
- [ ] `churchMemberView` returns exactly four fields, and strips counseling-shaped input
- [ ] A `CHURCH` code applies only to members of that church; an `INVITED` membership does not qualify
- [ ] All five church routes return 401 signed out
- [ ] `/church/dashboard` redirects when signed out, and tells a non-administrator they have no access rather than erroring
- [ ] The portal states plainly that MyVow does not show churches what members do
