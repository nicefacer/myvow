# Slice 22a: Storefront Unblock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an approved coach obtain, visually arrange and publish a real storefront on `/meet-your-coach/<handle>`, replacing the hardcoded sample coaches the marketplace shows today.

**Architecture:** A `CoachProfile` is auto-created as a DRAFT when an admin approves a coach application, and a one-off backfill gives existing coaches one. The coach edits it from My Services (`/coach/provider-dashboard/pricing`). `CoachProfileView` is refactored to render an ordered list of `CoachStorefrontSection` rows, falling back to today's fixed order when a profile has none, so existing published profiles render unchanged with no backfill. Session cards are `CoachService` rows, which the coach can finally create.

**Tech Stack:** Next.js App Router (RSC + client components), Prisma on Postgres, zod at the API boundary, jest (`--runInBand`), Tailwind.

**Spec:** `docs/superpowers/specs/2026-10-10-slice-22-coach-storefront-and-gigs-design.md` (sections 2, 4.1, 4.2, 4.3; build-order steps 1, 2, 2a)

## Scope

This plan covers spec build-order steps **1, 2 and 2a only**. Slice 22's other
subsystems get their own plans, because each produces working software on its
own and a single plan covering all four would not be executable:

- **22b** chatbox, presence, response time, custom offers (spec 4.4, 4.5)
- **22c** gig pipeline: order model, checkout, payouts (spec 5.1, 5.2)
- **22d** My Bookings and event capture (spec 6, 6.1, 6.2)
- **22e** the platform-fee form and the Boost consolidation (spec 6.3, 6.4)

On completion of this plan a coach can create, arrange and publish a real
storefront, and the marketplace stops showing invented coaches. Nothing in
22b-22e is a prerequisite.

## Global Constraints

- **Plain ASCII only.** Non-ASCII characters are silently transliterated in this repository. Write escapes (`&mdash;`, `&rsquo;`) in JSX; verify by codepoint count, not by eye.
- **Integer minor units for money.** `priceCents`, never a float or a Decimal round trip.
- **Run tests as:** `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude"` -- the bare command exhausts Postgres connections, and the `.claude` worktrees hold duplicate copies of every test file.
- **The suite is not green.** 19-32 suites fail from flaky infrastructure, and the count differs between identical runs. Judge your change by the suites you touch, baselined with `git stash` -- never by the total.
- **Integration tests** need `@jest-environment node`, `export {}` for module scope, the repoint-then-require pattern (set `process.env.DATABASE_URL` to the `myvow_test` database BEFORE `require`), and `npm run test:db:reset` beforehand.
- **Migrations:** `prisma migrate diff --from-migrations` then `migrate deploy`. Never `--from-schema-datasource`. Strip the pgvector `DROP INDEX` that every diff emits.
- **Every new Prisma model must be added to `MODEL_CLASSIFICATION`** in `src/lib/residency/classification.ts`, or `__tests__/residency-classification.test.ts` fails the build.
- **Dashboard layouts that pass lucide icon components into a shell need `'use client'`**, or the page renders blank (RSC boundary).
- **Ownership is fail-closed:** another coach's row is a **404**, never a 403, so an id's existence is never revealed.
- **Commit after every task.** Local `main`; do not push.

## Review Focus

Five input classes the spec implies but which no task's happy path exercises. Each has its test pinned to the task that owns the code.

1. **A coach approved twice** (an admin re-approves, or a webhook redelivers) must not get a second profile or a 500 from the unique `userId` -- Task 1.
2. **Two coaches whose names slugify identically** ("Dr. Sarah Jenkins" and "dr sarah jenkins") must both get a profile; the handle is `@unique` platform-wide, so the collision is across profiles, not within one -- Task 1.
3. **A profile with no section rows** (every existing published profile, and every freshly backfilled one) must render exactly as today, not blank -- Task 4.
4. **A `settings` JSON blob with an unknown key or a wrong type** (hand-edited, or left behind by an older section version) must render the default, not crash the public page -- Task 3.
5. **A `CoachService` with `priceCents` set and the deprecated `price` null** must render real money on the storefront. This is the live bug in spec 4.3: `toListing` reads the deprecated column, so every service a coach creates in Task 7 would render broken -- Task 6.

---

### Task 1: Auto-create a DRAFT profile on coach approval

**Files:**
- Create: `src/lib/coach-storefront/profile.ts`
- Create: `__tests__/coach-storefront-profile.integration.test.ts`
- Modify: `src/app/api/admin/coach-applications/route.ts` (the `status === 'APPROVED'` block, around line 49)

**Interfaces:**
- Consumes: `slugify`, `uniqueSlug` from `@/lib/coach-products/slug`; `prisma` from `@/lib/prisma`.
- Produces: `ensureProfileForUser(userId: string, nameHint: string): Promise<{ id: string; handle: string; created: boolean }>` -- idempotent; returns the existing profile with `created: false` when one exists.

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-storefront-profile.integration.test.ts`:

```ts
/**
 * @jest-environment node
 */

/**
 * ensureProfileForUser: the unblock. Before this, coachProfile.create existed
 * nowhere in src/, so no coach could ever have a storefront.
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { ensureProfileForUser } = require('@/lib/coach-storefront/profile') as typeof import('@/lib/coach-storefront/profile')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
async function makeUser(): Promise<string> {
  n += 1
  const user = await prisma.user.create({
    data: { email: `sfprof-${n}-${run}@example.test`, firstName: 'C', lastName: `U${n}`, role: 'COACH' },
    select: { id: true },
  })
  return user.id
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('ensureProfileForUser', () => {
  it('creates an unpublished profile with a slugified handle', async () => {
    const userId = await makeUser()
    const result = await ensureProfileForUser(userId, 'Dr. Sarah Jenkins')

    expect(result.created).toBe(true)
    expect(result.handle).toBe('dr-sarah-jenkins')

    const row = await prisma.coachProfile.findUnique({
      where: { id: result.id },
      select: { isPublished: true, displayName: true, userId: true },
    })
    // A storefront nobody has filled in must not be live on the marketplace.
    expect(row?.isPublished).toBe(false)
    expect(row?.displayName).toBe('Dr. Sarah Jenkins')
    expect(row?.userId).toBe(userId)
  })

  it('REGRESSION: is idempotent -- a second approval returns the same profile', async () => {
    // userId is @unique on CoachProfile, so a naive create throws on the
    // second call and a re-approval would 500.
    const userId = await makeUser()
    const first = await ensureProfileForUser(userId, 'Grace Adeyemi')
    const second = await ensureProfileForUser(userId, 'Grace Adeyemi')

    expect(second.id).toBe(first.id)
    expect(second.created).toBe(false)
    expect(await prisma.coachProfile.count({ where: { userId } })).toBe(1)
  })

  it('REGRESSION: two coaches whose names slugify identically both get a profile', async () => {
    // handle is @unique platform-wide, so this collision is across profiles.
    const a = await ensureProfileForUser(await makeUser(), 'Mary Okonkwo')
    const b = await ensureProfileForUser(await makeUser(), 'mary  okonkwo')

    expect(a.handle).toBe('mary-okonkwo')
    expect(b.handle).toBe('mary-okonkwo-2')
  })

  it('falls back to a usable handle when the name slugifies to nothing', async () => {
    const result = await ensureProfileForUser(await makeUser(), '!!!')
    expect(result.handle).toMatch(/^coach(-\d+)?$/)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-profile"`
Expected: FAIL -- `Cannot find module '@/lib/coach-storefront/profile'`.

- [ ] **Step 3: Write minimal implementation**

Create `src/lib/coach-storefront/profile.ts`:

```ts
/**
 * Creating a coach's storefront.
 *
 * Until this existed, `coachProfile.create` appeared nowhere in src/: the only
 * code that made one was a backfill REHEARSAL script. So no coach could obtain
 * a storefront, which meant the "New product" button in My Services was
 * unreachable by construction and the marketplace fell back to SAMPLE_COACHES
 * for every visitor.
 *
 * A profile is created UNPUBLISHED. An empty storefront on the public
 * marketplace is worse than no storefront: the coach publishes it herself once
 * it says something.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { slugify, uniqueSlug } from '@/lib/coach-products/slug'

export interface EnsuredProfile {
  id: string
  handle: string
  /** False when a profile already existed, so callers can skip a welcome notice. */
  created: boolean
}

/**
 * The caller's storefront, creating a DRAFT one if they have none.
 *
 * Idempotent: `userId` is `@unique` on CoachProfile, so an admin re-approving
 * an application -- or any redelivered call -- must return the existing row
 * rather than throwing a unique-constraint error and 500ing the approval.
 */
export async function ensureProfileForUser(
  userId: string,
  nameHint: string
): Promise<EnsuredProfile> {
  const existing = await prisma.coachProfile.findUnique({
    where: { userId },
    select: { id: true, handle: true },
  })
  if (existing) return { ...existing, created: false }

  // slugify() falls back to "product" for a name that reduces to nothing,
  // which would read oddly as a coach URL.
  const base = slugify(nameHint)
  const handleBase = base === 'product' ? 'coach' : base

  // The handle is unique platform-wide, not per profile, so the collision set
  // is every other coach's handle that shares this stem.
  const neighbours = await prisma.coachProfile.findMany({
    where: { handle: { startsWith: handleBase } },
    select: { handle: true },
  })
  const handle = uniqueSlug(handleBase, neighbours.map((p) => p.handle))

  const created = await prisma.coachProfile.create({
    data: {
      userId,
      handle,
      displayName: nameHint.trim() || 'MyVow coach',
      title: '',
      about: '',
      isPublished: false,
    },
    select: { id: true, handle: true },
  })
  return { ...created, created: true }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-profile"`
Expected: PASS, 4 tests.

- [ ] **Step 5: Wire it into the approval path**

In `src/app/api/admin/coach-applications/route.ts`, add the import:

```ts
import { ensureProfileForUser } from '@/lib/coach-storefront/profile'
```

Inside the `if (status === 'APPROVED')` block, after the `prisma.user.update` that sets `role: 'COACH'` and before the `prisma.notification.create`, insert:

```ts
      // Promotion alone left the coach with no storefront, so My Services
      // showed "Set up your public coach profile first" with nothing to
      // click. The profile is created unpublished; she fills it in and
      // publishes it herself.
      const storefront = await ensureProfileForUser(
        account.id,
        [account.firstName, account.lastName].filter(Boolean).join(' ') || application.email
      )
```

Then change the notification's `message` and `link` to point at the editor:

```ts
          message:
            'Welcome aboard. Your storefront has been created as a draft -- open My Services to fill it in and publish it.',
          link: '/coach/provider-dashboard/pricing',
```

Leave the unused-variable lint quiet by referencing it in the audit payload below: add `storefrontHandle: storefront.handle` to the `logAudit` `changes` object.

- [ ] **Step 6: Typecheck and run the admin suite**

Run: `npx tsc --noEmit`
Expected: exit 0.

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-applications|coach-storefront-profile"`
Expected: PASS. If no `coach-applications` suite exists, only the profile suite runs; that is expected.

- [ ] **Step 7: Commit**

```bash
git add src/lib/coach-storefront/profile.ts __tests__/coach-storefront-profile.integration.test.ts src/app/api/admin/coach-applications/route.ts
git commit -m "feat(coach): create a draft storefront when a coach is approved

coachProfile.create existed nowhere in src/, so no coach could ever obtain a
storefront and the My Services \"New product\" button was unreachable by
construction. Approval now creates an unpublished profile with a slugified,
collision-free handle. Idempotent, because userId is unique and a re-approval
must not 500."
```

---

### Task 2: Backfill storefronts for already-approved coaches

**Files:**
- Create: `scripts/backfill-coach-profiles.ts`
- Modify: `__tests__/coach-storefront-profile.integration.test.ts` (append a describe block)

**Interfaces:**
- Consumes: `ensureProfileForUser` from Task 1.
- Produces: `backfillCoachProfiles(): Promise<{ scanned: number; created: number }>` -- exported from the script so it is testable without spawning a process.

- [ ] **Step 1: Write the failing test**

Append to `__tests__/coach-storefront-profile.integration.test.ts`:

```ts
/* eslint-disable @typescript-eslint/no-require-imports */
const { backfillCoachProfiles } = require('@/../scripts/backfill-coach-profiles') as typeof import('../scripts/backfill-coach-profiles')
/* eslint-enable @typescript-eslint/no-require-imports */

describe('backfillCoachProfiles', () => {
  it('gives an existing COACH without a profile a draft one', async () => {
    const userId = await makeUser() // role: 'COACH', no profile
    const result = await backfillCoachProfiles()

    expect(result.created).toBeGreaterThanOrEqual(1)
    const row = await prisma.coachProfile.findUnique({
      where: { userId },
      select: { isPublished: true },
    })
    expect(row?.isPublished).toBe(false)
  })

  it('REGRESSION: is idempotent -- a second run creates nothing', async () => {
    await makeUser()
    await backfillCoachProfiles()
    const second = await backfillCoachProfiles()
    expect(second.created).toBe(0)
  })

  it('leaves non-coaches alone', async () => {
    const member = await prisma.user.create({
      data: { email: `sfmember-${run}@example.test`, firstName: 'M', lastName: 'M', role: 'MEMBER' },
      select: { id: true },
    })
    await backfillCoachProfiles()
    expect(await prisma.coachProfile.count({ where: { userId: member.id } })).toBe(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-profile"`
Expected: FAIL -- cannot find `scripts/backfill-coach-profiles`.

- [ ] **Step 3: Write minimal implementation**

Create `scripts/backfill-coach-profiles.ts`:

```ts
/**
 * One-off: give every already-approved coach a DRAFT storefront.
 *
 * Coaches approved before src/lib/coach-storefront/profile.ts existed have
 * role COACH and no CoachProfile, so their dashboards are dead ends. Safe to
 * re-run: ensureProfileForUser is idempotent.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '../src/lib/prisma'
import { ensureProfileForUser } from '../src/lib/coach-storefront/profile'

export async function backfillCoachProfiles(): Promise<{ scanned: number; created: number }> {
  const coaches = await prisma.user.findMany({
    where: { role: 'COACH', coachProfile: { is: null } },
    select: { id: true, firstName: true, lastName: true, email: true },
  })

  let created = 0
  for (const coach of coaches) {
    const name = [coach.firstName, coach.lastName].filter(Boolean).join(' ') || coach.email
    const result = await ensureProfileForUser(coach.id, name)
    if (result.created) created += 1
  }
  return { scanned: coaches.length, created }
}

if (require.main === module) {
  backfillCoachProfiles()
    .then((r) => {
      console.log(`[backfill-coach-profiles] scanned ${r.scanned}, created ${r.created}`)
      return prisma.$disconnect()
    })
    .catch(async (err) => {
      console.error('[backfill-coach-profiles] failed', err)
      await prisma.$disconnect()
      process.exit(1)
    })
}
```

If `User` has no `coachProfile` relation field, the `where` above will not
typecheck. In that case replace the query with:

```ts
  const withProfiles = await prisma.coachProfile.findMany({ select: { userId: true } })
  const taken = new Set(withProfiles.map((p) => p.userId))
  const all = await prisma.user.findMany({
    where: { role: 'COACH' },
    select: { id: true, firstName: true, lastName: true, email: true },
  })
  const coaches = all.filter((c) => !taken.has(c.id))
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-profile"`
Expected: PASS, 7 tests.

- [ ] **Step 5: Add the npm script**

In `package.json`, beside the other backfills, add:

```json
    "coaches:backfill-profiles": "npx ts-node --project scripts/tsconfig.json scripts/backfill-coach-profiles.ts",
```

- [ ] **Step 6: Commit**

```bash
git add scripts/backfill-coach-profiles.ts package.json __tests__/coach-storefront-profile.integration.test.ts
git commit -m "feat(coach): backfill draft storefronts for already-approved coaches

Coaches approved before the profile-creation path existed have role COACH and
no CoachProfile, so their dashboards are dead ends. Idempotent, so it is safe
to re-run."
```

---

### Task 3: The storefront section model

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `src/lib/coach-storefront/sections.ts`
- Create: `__tests__/coach-storefront-sections.test.ts`
- Modify: `src/lib/residency/classification.ts`
- Create: `prisma/migrations/<timestamp>_coach_storefront_sections/migration.sql`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces:
  - `SECTION_KINDS: readonly CoachStorefrontSectionKind[]` -- the canonical render order used as the fallback.
  - `ALWAYS_VISIBLE: readonly CoachStorefrontSectionKind[]` -- `['BANNER', 'IDENTITY']`.
  - `parseSettings(kind, raw: unknown): SectionSettings` -- never throws; returns defaults for anything unrecognized.
  - `type SectionSettings = { heading: string | null; body: string | null }`

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-storefront-sections.test.ts`:

```ts
import {
  SECTION_KINDS,
  ALWAYS_VISIBLE,
  parseSettings,
} from '@/lib/coach-storefront/sections'

describe('SECTION_KINDS', () => {
  it('is the storefront order, banner and identity first', () => {
    expect(SECTION_KINDS.slice(0, 2)).toEqual(['BANNER', 'IDENTITY'])
  })

  it('contains every kind exactly once', () => {
    expect(new Set(SECTION_KINDS).size).toBe(SECTION_KINDS.length)
  })

  it('includes SESSIONS and CONTACT_CTA', () => {
    expect(SECTION_KINDS).toContain('SESSIONS')
    expect(SECTION_KINDS).toContain('CONTACT_CTA')
  })
})

describe('ALWAYS_VISIBLE', () => {
  it('is banner and identity -- a storefront with no name or picture cannot convert', () => {
    expect([...ALWAYS_VISIBLE].sort()).toEqual(['BANNER', 'IDENTITY'])
  })
})

describe('parseSettings', () => {
  it('reads a well-formed blob', () => {
    expect(parseSettings('ABOUT', { heading: 'My story', body: 'Fifteen years.' })).toEqual({
      heading: 'My story',
      body: 'Fifteen years.',
    })
  })

  it('REGRESSION: an unknown key is ignored rather than passed through', () => {
    // A blob left behind by an older section version must not reach the page.
    const result = parseSettings('ABOUT', { heading: 'Hi', nonsense: { deeply: ['nested'] } })
    expect(result).toEqual({ heading: 'Hi', body: null })
  })

  it('REGRESSION: a wrong type yields the default, not a crash', () => {
    expect(parseSettings('ABOUT', { heading: 42, body: ['a'] })).toEqual({ heading: null, body: null })
  })

  it('REGRESSION: null, undefined and a non-object never throw', () => {
    for (const raw of [null, undefined, 'a string', 7, []]) {
      expect(parseSettings('ABOUT', raw)).toEqual({ heading: null, body: null })
    }
  })

  it('trims and caps a long heading rather than rejecting it', () => {
    const long = 'x'.repeat(500)
    const result = parseSettings('ABOUT', { heading: `  ${long}  ` })
    expect(result.heading).toHaveLength(120)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-sections"`
Expected: FAIL -- cannot find `@/lib/coach-storefront/sections`.

- [ ] **Step 3: Write the pure module**

Create `src/lib/coach-storefront/sections.ts`:

```ts
/**
 * The storefront's section palette.
 *
 * Pure and database-free, so every rule -- the fallback order, which sections
 * a coach may not hide, and how an unrecognized settings blob degrades -- is
 * unit-testable without Postgres.
 *
 * `settings` is a Json column a coach writes into. It is parsed through
 * parseSettings on EVERY read: a blob with an unknown key, a wrong type, or
 * left behind by an older version of a section must render the default rather
 * than break a public page.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type CoachStorefrontSectionKind =
  | 'BANNER'
  | 'IDENTITY'
  | 'ABOUT'
  | 'SERVICES'
  | 'SESSIONS'
  | 'COURSES'
  | 'CREDENTIALS'
  | 'TESTIMONIALS'
  | 'FAQ'
  | 'CONTACT_CTA'

/**
 * The canonical order, which is also the fallback for a profile with no
 * section rows -- it reproduces what CoachProfileView renders today, so an
 * existing published profile looks identical after the refactor.
 */
export const SECTION_KINDS: readonly CoachStorefrontSectionKind[] = [
  'BANNER',
  'IDENTITY',
  'ABOUT',
  'SERVICES',
  'SESSIONS',
  'COURSES',
  'CREDENTIALS',
  'TESTIMONIALS',
  'FAQ',
  'CONTACT_CTA',
]

/**
 * Sections a coach may reorder but not hide. A storefront with no name and no
 * picture is not a storefront, and a page that cannot convert is not a
 * customisation anyone wanted.
 */
export const ALWAYS_VISIBLE: readonly CoachStorefrontSectionKind[] = ['BANNER', 'IDENTITY']

export interface SectionSettings {
  heading: string | null
  body: string | null
}

const HEADING_MAX = 120
const BODY_MAX = 4000

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.slice(0, max)
}

/**
 * A section's coach-authored overrides. Never throws, for any input.
 *
 * `kind` is accepted now and unused: per-kind fields are expected (a
 * CONTACT_CTA prompt, a SESSIONS note), and threading the parameter from the
 * start means adding one does not change every call site.
 */
export function parseSettings(
  kind: CoachStorefrontSectionKind,
  raw: unknown
): SectionSettings {
  void kind
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { heading: null, body: null }
  }
  const obj = raw as Record<string, unknown>
  return {
    heading: text(obj.heading, HEADING_MAX),
    body: text(obj.body, BODY_MAX),
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-sections"`
Expected: PASS, 9 tests.

- [ ] **Step 5: Add the Prisma model**

In `prisma/schema.prisma`, directly after the `CoachProfile` model (which ends
with `@@map("coach_profiles")`), add:

```prisma
/// One arranged section of a coach's storefront.
///
/// A coach arranges a fixed palette of sections rather than composing
/// arbitrary blocks: @@unique([profileId, kind]) keeps each section's
/// `settings` shape knowable and the public page's structure predictable for
/// the directory and for SEO. If repeatable blocks are wanted later, drop the
/// constraint and add a label -- no migration of existing rows is needed.
model CoachStorefrontSection {
  id        String       @id @default(cuid())
  profileId String
  profile   CoachProfile @relation(fields: [profileId], references: [id], onDelete: Cascade)

  kind      CoachStorefrontSectionKind
  isVisible Boolean                    @default(true)
  sortOrder Int                        @default(0)

  /// Coach-authored overrides: heading, body, and kind-specific settings.
  /// Validated per kind at the API boundary and parsed through parseSettings
  /// on every read, never trusted as-is.
  settings Json @default("{}")

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([profileId, kind])
  @@index([profileId, sortOrder])
  @@map("coach_storefront_sections")
}

enum CoachStorefrontSectionKind {
  BANNER
  IDENTITY
  ABOUT
  SERVICES
  SESSIONS
  COURSES
  CREDENTIALS
  TESTIMONIALS
  FAQ
  CONTACT_CTA
}

enum CoachStorefrontTheme {
  PLUM
  LEAF
  ROSE
  SLATE
}
```

Then, inside the `CoachProfile` model, add the relation and the theme beside
`credentials`:

```prisma
  sections    CoachStorefrontSection[]
  theme       CoachStorefrontTheme     @default(PLUM)
```

- [ ] **Step 6: Classify the new model**

In `src/lib/residency/classification.ts`, beside the other coach entries
(around line 58-71), add:

```ts
  // A coach's own page arrangement: her layout choices and headings, which
  // describe her listing rather than any client.
  CoachStorefrontSection: 'REGIONAL',
```

- [ ] **Step 7: Generate and apply the migration**

Run:

```bash
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/temp.sql
```

Open `prisma/migrations/temp.sql`. **Delete any `DROP INDEX` line touching a
pgvector index** -- every diff emits one and applying it drops a production
index. Create the migration directory and move the cleaned file in:

```bash
mkdir -p prisma/migrations/20261010120000_coach_storefront_sections
mv prisma/migrations/temp.sql prisma/migrations/20261010120000_coach_storefront_sections/migration.sql
npx prisma migrate deploy
npx prisma generate
```

- [ ] **Step 8: Verify the residency guard and typecheck**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "residency-classification"`
Expected: PASS -- proves the new model is classified.

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 9: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/coach-storefront/sections.ts src/lib/residency/classification.ts __tests__/coach-storefront-sections.test.ts
git commit -m "feat(coach): storefront section model and the pure section rules

A coach arranges a fixed palette of sections; one row per kind keeps each
settings shape knowable and the page structure predictable. parseSettings is
total -- an unknown key, a wrong type or a non-object yields defaults, because
a hand-edited blob must not be able to break a public page."
```

---

### Task 4: Render the storefront from sections, with a fallback

**Files:**
- Create: `src/lib/coach-storefront/layout.ts`
- Create: `__tests__/coach-storefront-layout.test.ts`
- Modify: `src/components/coach/CoachProfileView.tsx`

**Interfaces:**
- Consumes: `SECTION_KINDS`, `ALWAYS_VISIBLE`, `parseSettings` from Task 3.
- Produces: `resolveLayout(rows: SectionRow[]): ResolvedSection[]` where
  `SectionRow = { kind: CoachStorefrontSectionKind; isVisible: boolean; sortOrder: number; settings: unknown }`
  and `ResolvedSection = { kind: CoachStorefrontSectionKind; settings: SectionSettings }` -- visible sections only, in render order.

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-storefront-layout.test.ts`:

```ts
import { resolveLayout } from '@/lib/coach-storefront/layout'
import { SECTION_KINDS } from '@/lib/coach-storefront/sections'

describe('resolveLayout', () => {
  it('REGRESSION: no rows falls back to the canonical order, not a blank page', () => {
    // Every existing published profile and every backfilled one has no rows.
    const result = resolveLayout([])
    expect(result.map((s) => s.kind)).toEqual([...SECTION_KINDS])
  })

  it('orders by sortOrder, not by insertion', () => {
    const result = resolveLayout([
      { kind: 'ABOUT', isVisible: true, sortOrder: 20, settings: {} },
      { kind: 'BANNER', isVisible: true, sortOrder: 5, settings: {} },
      { kind: 'IDENTITY', isVisible: true, sortOrder: 10, settings: {} },
    ])
    expect(result.map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY', 'ABOUT'])
  })

  it('drops a hidden section', () => {
    const result = resolveLayout([
      { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
      { kind: 'FAQ', isVisible: false, sortOrder: 2, settings: {} },
    ])
    expect(result.map((s) => s.kind)).not.toContain('FAQ')
  })

  it('REGRESSION: keeps BANNER and IDENTITY even when stored hidden', () => {
    // The API forbids hiding them, but a row written before that guard -- or
    // by hand -- must not produce a nameless, pictureless page.
    const result = resolveLayout([
      { kind: 'BANNER', isVisible: false, sortOrder: 0, settings: {} },
      { kind: 'IDENTITY', isVisible: false, sortOrder: 1, settings: {} },
      { kind: 'ABOUT', isVisible: true, sortOrder: 2, settings: {} },
    ])
    expect(result.map((s) => s.kind)).toEqual(['BANNER', 'IDENTITY', 'ABOUT'])
  })

  it('parses settings through parseSettings', () => {
    const result = resolveLayout([
      { kind: 'ABOUT', isVisible: true, sortOrder: 0, settings: { heading: 'My story', junk: 1 } },
    ])
    expect(result[0].settings).toEqual({ heading: 'My story', body: null })
  })

  it('REGRESSION: ties on sortOrder resolve by canonical order, deterministically', () => {
    // Two rows sharing a sortOrder must not reorder between requests.
    const rows = [
      { kind: 'ABOUT' as const, isVisible: true, sortOrder: 0, settings: {} },
      { kind: 'BANNER' as const, isVisible: true, sortOrder: 0, settings: {} },
    ]
    expect(resolveLayout(rows).map((s) => s.kind)).toEqual(['BANNER', 'ABOUT'])
    expect(resolveLayout([...rows].reverse()).map((s) => s.kind)).toEqual(['BANNER', 'ABOUT'])
  })

  it('ignores a kind it does not recognize', () => {
    const rows = [{ kind: 'LEGACY_BLOCK' as never, isVisible: true, sortOrder: 0, settings: {} }]
    expect(resolveLayout(rows)).toEqual([])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-layout"`
Expected: FAIL -- cannot find `@/lib/coach-storefront/layout`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/coach-storefront/layout.ts`:

```ts
/**
 * Turning stored section rows into a render order.
 *
 * Pure, so the fallback and the always-visible rule are tested without a
 * database or a React render.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import {
  SECTION_KINDS,
  ALWAYS_VISIBLE,
  parseSettings,
  type CoachStorefrontSectionKind,
  type SectionSettings,
} from './sections'

export interface SectionRow {
  kind: CoachStorefrontSectionKind
  isVisible: boolean
  sortOrder: number
  settings: unknown
}

export interface ResolvedSection {
  kind: CoachStorefrontSectionKind
  settings: SectionSettings
}

const CANONICAL_INDEX = new Map(SECTION_KINDS.map((kind, i) => [kind, i]))

/**
 * The sections to render, in order.
 *
 * No rows at all means this profile has never been arranged -- every existing
 * published profile, and every freshly backfilled one. That falls back to the
 * canonical order, which reproduces the page as it rendered before sections
 * existed. A blank storefront would otherwise be the upgrade's visible
 * outcome.
 */
export function resolveLayout(rows: SectionRow[]): ResolvedSection[] {
  const known = rows.filter((row) => CANONICAL_INDEX.has(row.kind))

  if (known.length === 0) {
    return SECTION_KINDS.map((kind) => ({ kind, settings: parseSettings(kind, {}) }))
  }

  return known
    .filter((row) => row.isVisible || ALWAYS_VISIBLE.includes(row.kind))
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
      // A tie must not reorder between requests, so fall back to the
      // canonical order rather than leaving it to sort stability.
      return (CANONICAL_INDEX.get(a.kind) ?? 0) - (CANONICAL_INDEX.get(b.kind) ?? 0)
    })
    .map((row) => ({ kind: row.kind, settings: parseSettings(row.kind, row.settings) }))
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-layout"`
Expected: PASS, 7 tests.

- [ ] **Step 5: Refactor CoachProfileView to render from the layout**

Open `src/components/coach/CoachProfileView.tsx`. The component currently
hardcodes the order: cover, identity card, then a two-column grid with About /
products / courses on the left and Sessions on the right.

Extract each existing block verbatim into a local function component in the
same file -- `BannerSection`, `IdentitySection`, `AboutSection`,
`ServicesSection`, `CoursesSection`, `CredentialsSection`,
`TestimonialsSection`, `FaqSection`, `ContactCtaSection` -- each taking the data
it already used plus `settings: SectionSettings`. Do not change any markup in
this step; the goal is that the page renders byte-identically when the layout
is the canonical order.

Then load the rows and render in order. Add the imports at the top of the file:

```tsx
import { resolveLayout, type SectionRow } from '@/lib/coach-storefront/layout'
import type { SectionSettings } from '@/lib/coach-storefront/sections'
```

and add to the data loading near the other queries:

```tsx
  const sectionRows = owner
    ? await prisma.coachStorefrontSection.findMany({
        where: { profileId: owner.id },
        select: { kind: true, isVisible: true, sortOrder: true, settings: true },
      })
    : []
  const layout = resolveLayout(sectionRows as SectionRow[])
```

Replace the hardcoded JSX body with a dispatch over `layout`:

```tsx
      {layout.map(({ kind, settings }) => {
        switch (kind) {
          case 'BANNER':
            return <BannerSection key={kind} coach={coach} settings={settings} />
          case 'IDENTITY':
            return <IdentitySection key={kind} coach={coach} handle={handle} settings={settings} />
          case 'ABOUT':
            return <AboutSection key={kind} coach={coach} settings={settings} />
          case 'SERVICES':
            return <ServicesSection key={kind} products={products} handle={handle} basePath={basePath} settings={settings} />
          case 'SESSIONS':
            return <SessionsSection key={kind} coach={coach} handle={handle} basePath={basePath} settings={settings} />
          case 'COURSES':
            return <CoursesSection key={kind} courses={courses} coach={coach} settings={settings} />
          case 'CREDENTIALS':
            return <CredentialsSection key={kind} credentials={credentials} settings={settings} />
          case 'TESTIMONIALS':
            return <TestimonialsSection key={kind} coach={coach} settings={settings} />
          case 'FAQ':
            return <FaqSection key={kind} settings={settings} />
          case 'CONTACT_CTA':
            return <ContactCtaSection key={kind} handle={handle} settings={settings} />
        }
      })}
```

`FaqSection` and `ContactCtaSection` have no existing markup. For this task
render each as a single section that shows `settings.heading` and
`settings.body` when present and **nothing at all** when both are null, so a
coach who has not written them sees no empty box. `ContactCtaSection` becomes
the chatbox in plan 22b; for now it renders the heading and body only.

Keep the responsive two-column grid by giving each section component a
`column: 'main' | 'aside'` constant and grouping before render, OR render
single-column. Prefer single-column if grouping complicates the dispatch: a
coach-arranged order is the point of this slice, and a fixed sidebar fights it.

- [ ] **Step 6: Typecheck and verify the page renders**

Run: `npx tsc --noEmit`
Expected: exit 0.

Then verify in the browser against the user's already-running dev server --
**do not start a second one**. Open the storefront of any coach and confirm the
page looks as it did before. If no profile is published, the page still falls
back to `SAMPLE_COACHES`, which is the correct behaviour until a coach
publishes.

- [ ] **Step 7: Commit**

```bash
git add src/lib/coach-storefront/layout.ts __tests__/coach-storefront-layout.test.ts src/components/coach/CoachProfileView.tsx
git commit -m "refactor(coach): render the storefront from arranged sections

Each existing block becomes a section component and the page renders them in
the coach's order. A profile with no rows -- every existing published profile
and every backfilled one -- falls back to the canonical order and renders
exactly as before, so no backfill of section rows is needed. Ties on sortOrder
resolve by canonical order so a page cannot reorder between requests."
```

---

### Task 5: The storefront API

**Files:**
- Create: `src/lib/coach-storefront/http.ts`
- Create: `src/lib/coach-storefront/store.ts`
- Create: `src/app/api/coach/storefront/route.ts`
- Create: `__tests__/coach-storefront-routes.integration.test.ts`

**Interfaces:**
- Consumes: `requireActor`, `limitWrites`, `parseBody`, `handle`, `HttpError` from `@/lib/course-builder/http`; `ensureProfileForUser` (Task 1); `SECTION_KINDS`, `ALWAYS_VISIBLE` (Task 3).
- Produces:
  - `requireOwnerProfile(): Promise<{ userId: string; profileId: string }>`
  - `readStorefront(profileId: string)` -- profile fields plus section rows.
  - `updateStorefront(profileId: string, input: StorefrontPatch): Promise<void>`
  - `StorefrontPatch = { profile?: {...}; sections?: Array<{ kind; isVisible; sortOrder; settings }>; publish?: boolean }`

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-storefront-routes.integration.test.ts`:

```ts
/**
 * @jest-environment node
 */

/**
 * Storefront routes end to end, session mocked. Proves the authz boundary and
 * the two invariants the public page depends on: sections replace atomically,
 * and BANNER/IDENTITY cannot be hidden.
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const route = require('@/app/api/coach/storefront/route') as typeof import('@/app/api/coach/storefront/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
function actAs(userId: string) {
  getServerSession.mockResolvedValue({ user: { id: userId } })
}
async function makeCoach() {
  n += 1
  const user = await prisma.user.create({
    data: { email: `sfrt-${n}-${run}@example.test`, firstName: 'C', lastName: `U${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `sfrt-${n}-${run}`, displayName: `Coach ${n}`, title: 'T', about: 'a' },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}
function patchReq(body: unknown): Request {
  return new Request('http://coach.localhost/api/coach/storefront', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('GET /api/coach/storefront', () => {
  it('returns the caller own profile and its sections', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.profile.handle).toContain('sfrt-')
    expect(body.sections).toEqual([])
  })

  it('403 for a user with no coach profile', async () => {
    const member = await prisma.user.create({
      data: { email: `sfmem-${run}@example.test`, firstName: 'M', lastName: 'M', role: 'MEMBER' },
      select: { id: true },
    })
    actAs(member.id)
    const res = await route.GET()
    expect(res.status).toBe(403)
  })
})

describe('PATCH /api/coach/storefront', () => {
  it('saves profile fields', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(patchReq({ profile: { title: 'LMFT', about: 'Fifteen years.' } }))
    expect(res.status).toBe(200)
    const row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { title: true, about: true },
    })
    expect(row).toEqual({ title: 'LMFT', about: 'Fifteen years.' })
  })

  it('REGRESSION: a sections patch replaces the whole ordered list atomically', async () => {
    // One PATCH of the list, not one request per move: a half-applied drag
    // must not leave two sections sharing a sortOrder.
    const coach = await makeCoach()
    actAs(coach.userId)
    await route.PATCH(
      patchReq({
        sections: [
          { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
          { kind: 'ABOUT', isVisible: true, sortOrder: 2, settings: { heading: 'My story' } },
        ],
      })
    )
    await route.PATCH(
      patchReq({
        sections: [
          { kind: 'BANNER', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'IDENTITY', isVisible: true, sortOrder: 1, settings: {} },
        ],
      })
    )
    const rows = await prisma.coachStorefrontSection.findMany({
      where: { profileId: coach.profileId },
      select: { kind: true, sortOrder: true },
      orderBy: { sortOrder: 'asc' },
    })
    expect(rows).toEqual([
      { kind: 'BANNER', sortOrder: 0 },
      { kind: 'IDENTITY', sortOrder: 1 },
    ])
    expect(new Set(rows.map((r) => r.sortOrder)).size).toBe(rows.length)
  })

  it('REGRESSION: refuses to hide BANNER or IDENTITY', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(
      patchReq({ sections: [{ kind: 'BANNER', isVisible: false, sortOrder: 0, settings: {} }] })
    )
    expect(res.status).toBe(400)
  })

  it('REGRESSION: rejects a duplicate kind rather than hitting the unique constraint', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(
      patchReq({
        sections: [
          { kind: 'ABOUT', isVisible: true, sortOrder: 0, settings: {} },
          { kind: 'ABOUT', isVisible: true, sortOrder: 1, settings: {} },
        ],
      })
    )
    expect(res.status).toBe(400)
  })

  it('rejects an unknown kind', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await route.PATCH(
      patchReq({ sections: [{ kind: 'LEGACY', isVisible: true, sortOrder: 0, settings: {} }] })
    )
    expect(res.status).toBe(400)
  })

  it('publishes and unpublishes', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    await route.PATCH(patchReq({ publish: true }))
    let row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { isPublished: true },
    })
    expect(row?.isPublished).toBe(true)

    await route.PATCH(patchReq({ publish: false }))
    row = await prisma.coachProfile.findUnique({
      where: { id: coach.profileId },
      select: { isPublished: true },
    })
    expect(row?.isPublished).toBe(false)
  })

  it('REGRESSION: never writes to another coach profile', async () => {
    const victim = await makeCoach()
    const attacker = await makeCoach()
    actAs(attacker.userId)
    await route.PATCH(patchReq({ profile: { title: 'HACKED' } }))
    const row = await prisma.coachProfile.findUnique({
      where: { id: victim.profileId },
      select: { title: true },
    })
    expect(row?.title).toBe('T')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-routes"`
Expected: FAIL -- cannot find `@/app/api/coach/storefront/route`.

- [ ] **Step 3: Write the http helper**

Create `src/lib/coach-storefront/http.ts`:

```ts
/**
 * HTTP plumbing for the storefront routes, mirroring
 * src/lib/coach-credentials/http.ts: reuse the course-builder actor,
 * rate-limit and parse helpers, and resolve the caller's own profile.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { HttpError, requireActor } from '@/lib/course-builder/http'
import { prisma } from '@/lib/prisma'

export { handle, HttpError, requireActor, limitWrites, parseBody } from '@/lib/course-builder/http'

export async function requireOwnerProfile(): Promise<{ userId: string; profileId: string }> {
  const actor = await requireActor()
  const profile = await prisma.coachProfile.findUnique({
    where: { userId: actor.userId },
    select: { id: true },
  })
  // Every approved coach now has one (src/lib/coach-storefront/profile.ts), so
  // this fires only for the STAFF/ADMIN roles the middleware also admits.
  if (!profile) throw new HttpError(403, 'You do not have a coach storefront yet.')
  return { userId: actor.userId, profileId: profile.id }
}
```

- [ ] **Step 4: Write the store module**

Create `src/lib/coach-storefront/store.ts`:

```ts
/**
 * Reading and writing a coach's own storefront.
 *
 * Every write is scoped to a profileId the caller already proved they own, so
 * nothing here re-checks ownership -- requireOwnerProfile is the only way in.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { type CoachStorefrontSectionKind } from './sections'

export interface SectionInput {
  kind: CoachStorefrontSectionKind
  isVisible: boolean
  sortOrder: number
  settings: Record<string, unknown>
}

export interface StorefrontPatch {
  profile?: {
    displayName?: string
    title?: string
    about?: string
    avatar?: string | null
    coverImage?: string | null
    location?: string | null
    languages?: string[]
    specialties?: string[]
    theme?: 'PLUM' | 'LEAF' | 'ROSE' | 'SLATE'
    acceptingClients?: boolean
  }
  sections?: SectionInput[]
  publish?: boolean
}

export async function readStorefront(profileId: string) {
  const [profile, sections] = await Promise.all([
    prisma.coachProfile.findUnique({
      where: { id: profileId },
      select: {
        handle: true,
        displayName: true,
        title: true,
        about: true,
        avatar: true,
        coverImage: true,
        location: true,
        languages: true,
        specialties: true,
        theme: true,
        acceptingClients: true,
        isPublished: true,
      },
    }),
    prisma.coachStorefrontSection.findMany({
      where: { profileId },
      select: { kind: true, isVisible: true, sortOrder: true, settings: true },
      orderBy: { sortOrder: 'asc' },
    }),
  ])
  return { profile, sections }
}

/**
 * Applies a patch in one transaction.
 *
 * A sections patch REPLACES the whole ordered list rather than updating rows
 * one at a time: a half-applied reorder would leave two sections sharing a
 * sortOrder, and the public page's order would then depend on sort stability.
 */
export async function updateStorefront(profileId: string, input: StorefrontPatch): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const data: Prisma.CoachProfileUpdateInput = { ...(input.profile ?? {}) }
    if (input.publish !== undefined) data.isPublished = input.publish
    if (Object.keys(data).length > 0) {
      await tx.coachProfile.update({ where: { id: profileId }, data })
    }

    if (input.sections) {
      await tx.coachStorefrontSection.deleteMany({ where: { profileId } })
      if (input.sections.length > 0) {
        await tx.coachStorefrontSection.createMany({
          data: input.sections.map((s) => ({
            profileId,
            kind: s.kind,
            isVisible: s.isVisible,
            sortOrder: s.sortOrder,
            settings: s.settings as Prisma.InputJsonValue,
          })),
        })
      }
    }
  })
}
```

- [ ] **Step 5: Write the route**

Create `src/app/api/coach/storefront/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { readStorefront, updateStorefront } from '@/lib/coach-storefront/store'
import { SECTION_KINDS, ALWAYS_VISIBLE } from '@/lib/coach-storefront/sections'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const { profileId } = await requireOwnerProfile()
    return NextResponse.json(await readStorefront(profileId))
  })
}

const kindSchema = z.enum(SECTION_KINDS as unknown as [string, ...string[]])

const sectionSchema = z.object({
  kind: kindSchema,
  isVisible: z.boolean(),
  sortOrder: z.number().int().min(0).max(999),
  settings: z.record(z.unknown()).default({}),
})

const patchSchema = z.object({
  profile: z
    .object({
      displayName: z.string().trim().min(1).max(120),
      title: z.string().trim().max(160),
      about: z.string().trim().max(4000),
      avatar: z.string().trim().max(2000).nullable(),
      coverImage: z.string().trim().max(2000).nullable(),
      location: z.string().trim().max(160).nullable(),
      languages: z.array(z.string().trim().min(1).max(40)).max(12),
      specialties: z.array(z.string().trim().min(1).max(60)).max(20),
      theme: z.enum(['PLUM', 'LEAF', 'ROSE', 'SLATE']),
      acceptingClients: z.boolean(),
    })
    .partial()
    .optional(),
  sections: z.array(sectionSchema).max(SECTION_KINDS.length).optional(),
  publish: z.boolean().optional(),
})

export async function PATCH(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-storefront')
    const { profileId } = await requireOwnerProfile()
    const input = await parseBody(req, patchSchema)

    if (input.sections) {
      const kinds = input.sections.map((s) => s.kind)
      // Rejected here rather than left to the unique constraint, so the coach
      // gets a sentence instead of a 500.
      if (new Set(kinds).size !== kinds.length) {
        return NextResponse.json({ error: 'Each section may appear only once.' }, { status: 400 })
      }
      // A storefront with no name and no picture is not a storefront.
      const hidden = input.sections.filter(
        (s) => !s.isVisible && ALWAYS_VISIBLE.includes(s.kind as never)
      )
      if (hidden.length > 0) {
        return NextResponse.json(
          { error: 'The banner and your details cannot be hidden.' },
          { status: 400 }
        )
      }
    }

    await updateStorefront(profileId, input as Parameters<typeof updateStorefront>[1])
    return NextResponse.json({ ok: true })
  })
}
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront-routes"`
Expected: PASS, 9 tests.

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 7: Commit**

```bash
git add src/lib/coach-storefront/http.ts src/lib/coach-storefront/store.ts src/app/api/coach/storefront/route.ts __tests__/coach-storefront-routes.integration.test.ts
git commit -m "feat(coach): storefront read/write API

A sections patch replaces the whole ordered list in one transaction, so a
half-applied reorder cannot leave two sections sharing a sortOrder. Duplicate
kinds and hiding BANNER/IDENTITY are refused with a sentence rather than left
to a unique constraint or an unconvertible page. Writes are scoped to the
caller own profile only."
```

---

### Task 6: Fix the deprecated price read, and the duration label

**Files:**
- Modify: `prisma/schema.prisma` (`CoachService`)
- Modify: `src/lib/coach-directory.ts` (`toListing`, around line 280)
- Create: `__tests__/coach-directory-listing.test.ts`
- Create: `prisma/migrations/<timestamp>_coach_service_duration_label/migration.sql`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `serviceLabel(service: { durationLabel: string | null; durationMinutes: number | null }): string` and `servicePrice(service: { priceCents: number; currency: string }): string`, both exported from `src/lib/coach-directory.ts` so they are unit-testable without a database.

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-directory-listing.test.ts`:

```ts
import { serviceLabel, servicePrice } from '@/lib/coach-directory'

describe('servicePrice', () => {
  it('REGRESSION: formats from priceCents, not the deprecated price Decimal', () => {
    // toListing read `service.price`, whose schema comment says
    // "@deprecated read priceCents instead" and which is NULLABLE, while
    // priceCents is non-null with @default(0). Every service a coach creates
    // sets priceCents only, so reading `price` rendered broken money on the
    // public storefront.
    expect(servicePrice({ priceCents: 12000, currency: 'USD' })).toBe('$120.00')
  })

  it('formats a zero price without crashing', () => {
    expect(servicePrice({ priceCents: 0, currency: 'USD' })).toBe('$0.00')
  })

  it('respects the currency', () => {
    expect(servicePrice({ priceCents: 4500, currency: 'NGN' })).toContain('4,500.00')
  })
})

describe('serviceLabel', () => {
  it('prefers the coach own words', () => {
    expect(serviceLabel({ durationLabel: '3 hours', durationMinutes: 180 })).toBe('3 hours')
  })

  it('REGRESSION: a cadence has no durationMinutes and must still render', () => {
    // "Between-session support / Weekly / $45" is a RETAINER: no duration at
    // all. The derived "<n> min" produced an empty string for it.
    expect(serviceLabel({ durationLabel: 'Weekly', durationMinutes: null })).toBe('Weekly')
  })

  it('falls back to minutes when no label is set', () => {
    expect(serviceLabel({ durationLabel: null, durationMinutes: 60 })).toBe('60 min')
  })

  it('returns an empty string when there is nothing to say', () => {
    expect(serviceLabel({ durationLabel: null, durationMinutes: null })).toBe('')
  })

  it('ignores a blank label rather than rendering whitespace', () => {
    expect(serviceLabel({ durationLabel: '   ', durationMinutes: 90 })).toBe('90 min')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-directory-listing"`
Expected: FAIL -- `serviceLabel` / `servicePrice` are not exported.

- [ ] **Step 3: Add `durationLabel` to the schema**

In `prisma/schema.prisma`, inside `CoachService`, directly after
`durationMinutes Int?`, add:

```prisma
  /// The coach's own words for how long or how often: "3 hours", "Weekly",
  /// "6 sessions". A derived "<n> min" cannot express a cadence, and a
  /// RETAINER has no durationMinutes at all, so the label is the only thing
  /// that can describe every pricingModel. Falls back to the derived minutes
  /// when unset.
  durationLabel String?
  /// False for a service created by accepting a custom offer in chat: a price
  /// agreed with one client must never appear on the public storefront.
  isListed      Boolean @default(true)
```

- [ ] **Step 4: Write the helpers and repoint `toListing`**

In `src/lib/coach-directory.ts`, add above `toListing`:

```ts
/**
 * A session card's price.
 *
 * Reads priceCents, NOT the `price` Decimal: that column's own schema comment
 * says "@deprecated read priceCents instead" and it is nullable, while
 * priceCents is non-null with @default(0). toListing used to read `price`, so
 * a CoachService created with only priceCents set rendered broken money on the
 * public storefront -- which is every service a coach creates.
 */
export function servicePrice(service: { priceCents: number; currency: string }): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: service.currency || 'USD',
  }).format(service.priceCents / 100)
}

/**
 * How long or how often, in the coach's words where she gave them.
 *
 * The derived "<n> min" cannot say "3 hours" and says nothing at all for a
 * RETAINER, which has no durationMinutes.
 */
export function serviceLabel(service: {
  durationLabel: string | null
  durationMinutes: number | null
}): string {
  const label = service.durationLabel?.trim()
  if (label) return label
  return service.durationMinutes ? `${service.durationMinutes} min` : ''
}
```

Then in `toListing`, replace the services mapping with:

```ts
    services: (profile.services ?? [])
      // A one-client price agreed in chat is not part of the public storefront.
      .filter((service: any) => service.isListed !== false)
      .map((service: any) => ({
        id: service.id,
        title: service.title,
        price: servicePrice(service),
        type: DELIVERY_MODE[service.deliveryMode] ?? 'video',
        duration: serviceLabel(service),
      })),
```

- [ ] **Step 5: Generate and apply the migration**

```bash
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/temp.sql
```

Delete any pgvector `DROP INDEX` line from `temp.sql`, then:

```bash
mkdir -p prisma/migrations/20261010130000_coach_service_duration_label
mv prisma/migrations/temp.sql prisma/migrations/20261010130000_coach_service_duration_label/migration.sql
npx prisma migrate deploy
npx prisma generate
```

- [ ] **Step 6: Run the tests**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-directory-listing|residency-classification"`
Expected: PASS, 8 + 3 tests. (`CoachService` is already classified, so no
classification change is needed for this task.)

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 7: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/coach-directory.ts __tests__/coach-directory-listing.test.ts
git commit -m "fix(coach): read session prices from priceCents, add a duration label

toListing formatted money from the price Decimal whose own schema comment says
@deprecated read priceCents instead. That column is nullable and priceCents is
non-null, so every service a coach creates would have rendered broken money on
the public storefront.

durationLabel lets a coach write \"3 hours\" or \"Weekly\": the derived
\"<n> min\" cannot express a cadence and renders empty for a RETAINER, which
has no durationMinutes. isListed hides a price agreed with one client."
```

---

### Task 7: Session-card CRUD

**Files:**
- Create: `src/lib/coach-storefront/services.ts`
- Create: `src/app/api/coach/sessions/route.ts`
- Create: `src/app/api/coach/sessions/[serviceId]/route.ts`
- Create: `__tests__/coach-sessions-routes.integration.test.ts`

**Interfaces:**
- Consumes: `requireOwnerProfile`, `handle`, `requireActor`, `limitWrites`, `parseBody` from `src/lib/coach-storefront/http` (Task 5).
- Produces:
  - `listServices(profileId: string)`
  - `createService(profileId: string, input: ServiceInput)`
  - `updateService(profileId: string, serviceId: string, input: Partial<ServiceInput>)` -- returns `null` when not owned.
  - `deleteService(profileId: string, serviceId: string): Promise<boolean>`
  - `ServiceInput = { title: string; description: string | null; priceCents: number; currency: string; pricingModel: 'FIXED' | 'SLIDING_SCALE' | 'INTRO' | 'PACKAGE' | 'RETAINER'; durationMinutes: number | null; durationLabel: string | null; deliveryMode: string; sortOrder: number }`

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-sessions-routes.integration.test.ts`:

```ts
/**
 * @jest-environment node
 */

/**
 * Session-card CRUD. Before this, coachService.create appeared nowhere in
 * src/, so the Sessions cards on every storefront were SAMPLE_COACHES mock
 * data and no coach could make a real one.
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

const getServerSession = jest.fn()
jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const collection = require('@/app/api/coach/sessions/route') as typeof import('@/app/api/coach/sessions/route')
const item = require('@/app/api/coach/sessions/[serviceId]/route') as typeof import('@/app/api/coach/sessions/[serviceId]/route')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
function actAs(userId: string) {
  getServerSession.mockResolvedValue({ user: { id: userId } })
}
async function makeCoach() {
  n += 1
  const user = await prisma.user.create({
    data: { email: `sess-${n}-${run}@example.test`, firstName: 'C', lastName: `U${n}`, role: 'COACH' },
    select: { id: true },
  })
  const profile = await prisma.coachProfile.create({
    data: { userId: user.id, handle: `sess-${n}-${run}`, displayName: `Coach ${n}`, title: 'T', about: 'a' },
    select: { id: true },
  })
  return { userId: user.id, profileId: profile.id }
}
function jsonReq(body: unknown, method = 'POST'): Request {
  return new Request('http://coach.localhost/api/coach/sessions', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

afterAll(async () => {
  await prisma.$disconnect()
})

describe('POST /api/coach/sessions', () => {
  it('creates the owner three session cards', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)

    // The three cards the owner asked for, which until now were mock data.
    const cards = [
      { title: 'Initial consultation', priceCents: 12000, durationMinutes: 60, durationLabel: null },
      { title: 'Couples intensive', priceCents: 30000, durationMinutes: 180, durationLabel: '3 hours' },
      { title: 'Between-session support', priceCents: 4500, durationMinutes: null, durationLabel: 'Weekly', pricingModel: 'RETAINER' },
    ]
    for (const card of cards) {
      const res = await collection.POST(jsonReq(card))
      expect(res.status).toBe(201)
    }

    const rows = await prisma.coachService.findMany({
      where: { profileId: coach.profileId },
      select: { title: true, priceCents: true, durationLabel: true, isListed: true },
      orderBy: { sortOrder: 'asc' },
    })
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.isListed)).toBe(true)
    expect(rows.find((r) => r.title === 'Between-session support')?.durationLabel).toBe('Weekly')
  })

  it('REGRESSION: rejects a negative price', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await collection.POST(jsonReq({ title: 'Bad', priceCents: -100 }))
    expect(res.status).toBe(400)
  })

  it('REGRESSION: rejects a fractional priceCents', async () => {
    // Minor units are integers; 12000.5 cents is a float that slipped in.
    const coach = await makeCoach()
    actAs(coach.userId)
    const res = await collection.POST(jsonReq({ title: 'Bad', priceCents: 12000.5 }))
    expect(res.status).toBe(400)
  })

  it('403 for a user with no coach profile', async () => {
    const member = await prisma.user.create({
      data: { email: `sessmem-${run}@example.test`, firstName: 'M', lastName: 'M', role: 'MEMBER' },
      select: { id: true },
    })
    actAs(member.id)
    const res = await collection.POST(jsonReq({ title: 'X', priceCents: 100 }))
    expect(res.status).toBe(403)
  })
})

describe('PATCH and DELETE /api/coach/sessions/[serviceId]', () => {
  it('updates the owner card', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const created = await (await collection.POST(jsonReq({ title: 'Intro', priceCents: 9000 }))).json()

    const res = await item.PATCH(jsonReq({ priceCents: 9500 }, 'PATCH'), {
      params: Promise.resolve({ serviceId: created.service.id }),
    })
    expect(res.status).toBe(200)
    const row = await prisma.coachService.findUnique({
      where: { id: created.service.id },
      select: { priceCents: true },
    })
    expect(row?.priceCents).toBe(9500)
  })

  it('REGRESSION: another coach card is a 404, never a 403', async () => {
    // A 403 would confirm the id exists.
    const victim = await makeCoach()
    actAs(victim.userId)
    const created = await (await collection.POST(jsonReq({ title: 'Private', priceCents: 100 }))).json()

    const attacker = await makeCoach()
    actAs(attacker.userId)
    const res = await item.PATCH(jsonReq({ priceCents: 1 }, 'PATCH'), {
      params: Promise.resolve({ serviceId: created.service.id }),
    })
    expect(res.status).toBe(404)

    const row = await prisma.coachService.findUnique({
      where: { id: created.service.id },
      select: { priceCents: true },
    })
    expect(row?.priceCents).toBe(100)
  })

  it('deletes the owner card', async () => {
    const coach = await makeCoach()
    actAs(coach.userId)
    const created = await (await collection.POST(jsonReq({ title: 'Gone', priceCents: 100 }))).json()

    const res = await item.DELETE(new Request('http://coach.localhost/api', { method: 'DELETE' }), {
      params: Promise.resolve({ serviceId: created.service.id }),
    })
    expect(res.status).toBe(200)
    expect(await prisma.coachService.count({ where: { id: created.service.id } })).toBe(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-sessions-routes"`
Expected: FAIL -- cannot find `@/app/api/coach/sessions/route`.

- [ ] **Step 3: Write the repository**

Create `src/lib/coach-storefront/services.ts`:

```ts
/**
 * Session cards: a coach's CoachService rows.
 *
 * Until this existed, coachService.create appeared nowhere in src/, so the
 * Sessions cards on every storefront came from SAMPLE_COACHES and no coach
 * could create a real one.
 *
 * Reads for a service the caller does not own return null rather than
 * throwing, and the route turns that into a 404 -- a coach must not even learn
 * that another coach's service id exists.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export type ServicePricingModel = 'FIXED' | 'SLIDING_SCALE' | 'INTRO' | 'PACKAGE' | 'RETAINER'

export interface ServiceInput {
  title: string
  description: string | null
  priceCents: number
  currency: string
  pricingModel: ServicePricingModel
  durationMinutes: number | null
  durationLabel: string | null
  deliveryMode: string
  sortOrder: number
}

const SELECT = {
  id: true,
  title: true,
  description: true,
  priceCents: true,
  currency: true,
  pricingModel: true,
  durationMinutes: true,
  durationLabel: true,
  deliveryMode: true,
  sortOrder: true,
  isListed: true,
} as const

export async function listServices(profileId: string) {
  return prisma.coachService.findMany({
    where: { profileId },
    select: SELECT,
    orderBy: { sortOrder: 'asc' },
  })
}

export async function createService(profileId: string, input: ServiceInput) {
  return prisma.coachService.create({
    data: { profileId, ...input },
    select: SELECT,
  })
}

/** The updated service, or null when the caller does not own it. */
export async function updateService(
  profileId: string,
  serviceId: string,
  input: Partial<ServiceInput>
) {
  // updateMany scoped by profileId, so a row the caller does not own matches
  // nothing and the count tells us to 404 without a second query revealing it.
  const { count } = await prisma.coachService.updateMany({
    where: { id: serviceId, profileId },
    data: input,
  })
  if (count === 0) return null
  return prisma.coachService.findUnique({ where: { id: serviceId }, select: SELECT })
}

export async function deleteService(profileId: string, serviceId: string): Promise<boolean> {
  const { count } = await prisma.coachService.deleteMany({ where: { id: serviceId, profileId } })
  return count > 0
}
```

- [ ] **Step 4: Write the routes**

Create `src/app/api/coach/sessions/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { listServices, createService } from '@/lib/coach-storefront/services'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const { profileId } = await requireOwnerProfile()
    return NextResponse.json({ services: await listServices(profileId) })
  })
}

const createSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).nullable().optional(),
  // Integer minor units. A fractional value is a float that slipped in.
  priceCents: z.number().int().min(0).max(100_000_000),
  currency: z.string().trim().length(3).toUpperCase().default('USD'),
  pricingModel: z.enum(['FIXED', 'SLIDING_SCALE', 'INTRO', 'PACKAGE', 'RETAINER']).default('FIXED'),
  durationMinutes: z.number().int().min(1).max(10_080).nullable().optional(),
  durationLabel: z.string().trim().max(60).nullable().optional(),
  deliveryMode: z.enum(['VIDEO', 'IN_PERSON', 'ASYNC']).default('VIDEO'),
  sortOrder: z.number().int().min(0).max(999).default(0),
})

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-sessions')
    const { profileId } = await requireOwnerProfile()
    const input = await parseBody(req, createSchema)
    const service = await createService(profileId, {
      title: input.title,
      description: input.description ?? null,
      priceCents: input.priceCents,
      currency: input.currency,
      pricingModel: input.pricingModel,
      durationMinutes: input.durationMinutes ?? null,
      durationLabel: input.durationLabel ?? null,
      deliveryMode: input.deliveryMode,
      sortOrder: input.sortOrder,
    })
    return NextResponse.json({ service }, { status: 201 })
  })
}
```

Create `src/app/api/coach/sessions/[serviceId]/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerProfile, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { updateService, deleteService } from '@/lib/coach-storefront/services'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ serviceId: string }> }

const patchSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(2000).nullable(),
    priceCents: z.number().int().min(0).max(100_000_000),
    currency: z.string().trim().length(3).toUpperCase(),
    pricingModel: z.enum(['FIXED', 'SLIDING_SCALE', 'INTRO', 'PACKAGE', 'RETAINER']),
    durationMinutes: z.number().int().min(1).max(10_080).nullable(),
    durationLabel: z.string().trim().max(60).nullable(),
    deliveryMode: z.enum(['VIDEO', 'IN_PERSON', 'ASYNC']),
    sortOrder: z.number().int().min(0).max(999),
  })
  .partial()

export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-sessions')
    const { profileId } = await requireOwnerProfile()
    const { serviceId } = await ctx.params
    const input = await parseBody(req, patchSchema)
    const service = await updateService(profileId, serviceId, input)
    // 404, not 403: a 403 would confirm that another coach's id exists.
    if (!service) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ service })
  })
}

export async function DELETE(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-sessions')
    const { profileId } = await requireOwnerProfile()
    const { serviceId } = await ctx.params
    const removed = await deleteService(profileId, serviceId)
    if (!removed) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ ok: true })
  })
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-sessions-routes"`
Expected: PASS, 7 tests.

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/coach-storefront/services.ts src/app/api/coach/sessions __tests__/coach-sessions-routes.integration.test.ts
git commit -m "feat(coach): session-card CRUD

coachService.create appeared nowhere in src/, so the Sessions cards on every
storefront were SAMPLE_COACHES mock data and no coach could make a real one.
Ownership is fail-closed: another coach service id is a 404, never a 403."
```

---

### Task 8: The My Services editor

**Files:**
- Modify: `src/app/coach/provider-dashboard/pricing/page.tsx`
- Create: `src/components/coach/storefront/StorefrontEditor.tsx`
- Create: `src/components/coach/storefront/SectionList.tsx`
- Create: `src/components/coach/storefront/SessionCardList.tsx`

**Interfaces:**
- Consumes: `GET`/`PATCH /api/coach/storefront` (Task 5), `/api/coach/sessions` (Task 7), `readStorefront` (Task 5), `listServices` (Task 7), `SECTION_KINDS`/`ALWAYS_VISIBLE` (Task 3).
- Produces: nothing other tasks consume. This is the top of the stack.

- [ ] **Step 1: Replace the dead-end empty state**

In `src/app/coach/provider-dashboard/pricing/page.tsx`, the `!profile` branch
currently renders a card reading "Set up your public coach profile first, then
you can add services here." -- with nothing to click. Every approved coach now
has a profile (Task 1) and every pre-existing one was backfilled (Task 2), so
this branch is now only reachable by the STAFF/ADMIN roles the middleware also
admits to the portal. Replace its body with:

```tsx
          <CardContent className="py-6">
            <p className="text-sm text-slate-500">
              Storefronts belong to coaches. This page is empty because this account is
              staff or admin rather than an approved coach.
            </p>
          </CardContent>
```

- [ ] **Step 2: Load the storefront and services server-side**

Still in `page.tsx`, beside the existing `listProducts` call, add:

```tsx
  const storefront = profile ? await readStorefront(profile.id) : null
  const services = profile ? await listServices(profile.id) : []
```

with the imports:

```tsx
import { readStorefront } from '@/lib/coach-storefront/store'
import { listServices } from '@/lib/coach-storefront/services'
import { StorefrontEditor } from '@/components/coach/storefront/StorefrontEditor'
```

Render the editor above the existing "Your products" card, inside the
`profile` branch:

```tsx
          <StorefrontEditor
            initialProfile={storefront!.profile!}
            initialSections={storefront!.sections}
            initialServices={services}
            handle={handleRow?.handle ?? null}
          />
```

Update the page's intro copy, which currently promises a storefront with no way
to build one:

```tsx
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Build your storefront: arrange the sections, write your details, set your
            session cards and your products. Discounts you set come out of your share,
            not the platform&rsquo;s.
          </p>
```

- [ ] **Step 3: Write the editor shell**

Create `src/components/coach/storefront/StorefrontEditor.tsx`. It must start
with `'use client'` -- it holds form state and passes lucide icon components to
its children, and a dashboard component that does either without the directive
renders blank.

The component holds three concerns in one card stack:

1. **Details** -- controlled inputs for `displayName`, `title`, `about`,
   `location`, `languages` (comma-separated), `specialties`
   (comma-separated), `acceptingClients`, and a `theme` select over
   `['PLUM', 'LEAF', 'ROSE', 'SLATE']`.
2. **Sections** -- `<SectionList>`.
3. **Session cards** -- `<SessionCardList>`.

Plus a publish toggle and a "Preview" link to
`/coach/meet-your-coach/<handle>` when `handle` is set.

Saving details or sections issues ONE `PATCH /api/coach/storefront` with the
full ordered section list, never one request per change:

```tsx
  async function save(patch: unknown) {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/coach/storefront', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setError(body.error ?? 'Could not save. Please try again.')
        return
      }
      setDirty(false)
    } finally {
      setSaving(false)
    }
  }
```

Surface `error` in a visible banner rather than a toast alone: a storefront a
coach believes she saved and did not is worse than a loud failure.

- [ ] **Step 4: Write the section list**

Create `src/components/coach/storefront/SectionList.tsx` (`'use client'`).

Props: `sections` (the current ordered list), `onChange(next)`.

It renders one row per kind in `SECTION_KINDS`, each with:
- the kind's human label,
- a show/hide checkbox, **disabled** with the title "Always shown" when the
  kind is in `ALWAYS_VISIBLE`,
- Move up / Move down buttons,
- a heading input and a body textarea bound into that row's `settings`.

Reorder moves an element within the array and then **renumbers every
`sortOrder` from its index**, so the list the editor sends is always
contiguous and the API's atomic replace cannot leave a gap:

```tsx
  function move(index: number, delta: number) {
    const next = [...sections]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next.map((s, i) => ({ ...s, sortOrder: i })))
  }
```

When `sections` arrives empty -- a coach who has never arranged her page -- seed
the local state from `SECTION_KINDS` with everything visible and
`sortOrder: index`, so the editor shows the same order the public page is
already falling back to.

- [ ] **Step 5: Write the session-card list**

Create `src/components/coach/storefront/SessionCardList.tsx` (`'use client'`).

Props: `initial` (from `listServices`).

Renders each card as `title` / duration label / price, with Edit and Delete,
plus an "Add a session" form with: title, price (entered as a decimal amount
and converted with `Math.round(Number(amount) * 100)` so `priceCents` is
always an integer), a pricing-model select, an optional duration in minutes, a
free-text duration label, and a delivery-mode select.

Place the duration-label field directly beneath the minutes field with the
helper text: `Your own words, like "3 hours" or "Weekly". Leave blank to show
the minutes.`

Create posts to `/api/coach/sessions`; edit `PATCH`es and delete `DELETE`s
`/api/coach/sessions/<id>`. On a non-OK response, show the response's `error`
string beside the form.

- [ ] **Step 6: Typecheck and verify in the browser**

Run: `npx tsc --noEmit`
Expected: exit 0.

Then, against the user's already-running dev server -- **do not start a second
one** -- open `/coach/provider-dashboard/pricing` as a coach and confirm:
the page is not blank (the `'use client'` check), details save, hiding BANNER
is impossible, reordering then saving persists, a session card can be created
with "Weekly" as its label, and Preview shows the storefront with the sections
in the chosen order.

- [ ] **Step 7: Commit**

```bash
git add src/app/coach/provider-dashboard/pricing/page.tsx src/components/coach/storefront
git commit -m "feat(coach): the My Services storefront editor

My Services becomes the one page where a coach builds her storefront: details,
section order and visibility, session cards and products. Replaces the empty
state that told coaches to set up a profile first while offering nothing to
click. Reorder renumbers every sortOrder from its index and saves the whole
list in one PATCH, so a half-applied drag cannot leave a gap."
```

---

### Task 9: Retire the sample coaches from the public marketplace

**Files:**
- Modify: `src/lib/coach-directory.ts` (`getCoaches`, `getCoachByHandle`, `getCoachHandles`)
- Create: `__tests__/coach-directory-samples.integration.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: no new exports. `SAMPLE_COACHES` stays exported for the marketing pages that may use it, but the data-access functions stop falling back to it in production.

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-directory-samples.integration.test.ts`:

```ts
/**
 * @jest-environment node
 */

/**
 * The marketplace must stop presenting invented coaches as real listings once
 * real ones exist, and must not present them at all in production.
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const dir = require('@/lib/coach-directory') as typeof import('@/lib/coach-directory')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

afterAll(async () => {
  await prisma.$disconnect()
})

describe('getCoaches', () => {
  it('returns real published coaches and reports that samples are not in use', async () => {
    const user = await prisma.user.create({
      data: { email: `dirs-${run}@example.test`, firstName: 'Real', lastName: 'Coach', role: 'COACH' },
      select: { id: true },
    })
    await prisma.coachProfile.create({
      data: {
        userId: user.id,
        handle: `dirs-${run}`,
        displayName: 'Real Coach',
        title: 'LMFT',
        about: 'Real',
        isPublished: true,
      },
    })

    const result = await dir.getCoaches()
    expect(result.usingSamples).toBe(false)
    expect(result.coaches.some((c) => c.handle === `dirs-${run}`)).toBe(true)
    // A real listing must never be shown alongside invented ones.
    expect(result.coaches.some((c) => c.id.startsWith('sample-'))).toBe(false)
  })

  it('REGRESSION: in production, no published coaches yields an empty list, not samples', async () => {
    const prev = process.env.NODE_ENV
    // @ts-expect-error -- NODE_ENV is readonly in the types, writable at runtime
    process.env.NODE_ENV = 'production'
    try {
      await prisma.coachProfile.updateMany({ data: { isPublished: false } })
      const result = await dir.getCoaches()
      expect(result.usingSamples).toBe(false)
      expect(result.coaches).toEqual([])
    } finally {
      // @ts-expect-error -- restore
      process.env.NODE_ENV = prev
    }
  })
})

describe('getCoachByHandle', () => {
  it('REGRESSION: in production, a sample handle is not found', async () => {
    const prev = process.env.NODE_ENV
    // @ts-expect-error -- NODE_ENV is readonly in the types, writable at runtime
    process.env.NODE_ENV = 'production'
    try {
      // dr-sarah-jenkins is SAMPLE_COACHES[0]; it must not resolve as a real
      // coach, or a visitor can book a person who does not exist.
      expect(await dir.getCoachByHandle('dr-sarah-jenkins')).toBeUndefined()
    } finally {
      // @ts-expect-error -- restore
      process.env.NODE_ENV = prev
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-directory-samples"`
Expected: FAIL -- the production cases return `SAMPLE_COACHES`.

- [ ] **Step 3: Gate the fallback**

In `src/lib/coach-directory.ts`, add near the top of the data-access block:

```ts
/**
 * Whether invented listings may stand in for real ones.
 *
 * The samples exist so a local or preview environment has something to render
 * before any coach has published. In production they are a liability: a
 * visitor could open a storefront, read a rating and try to book a person who
 * does not exist. Now that a coach can actually create and publish a
 * storefront, the fallback is development-only.
 */
function samplesAllowed(): boolean {
  return process.env.NODE_ENV !== 'production'
}
```

Then in `getCoaches`, replace the final `return { coaches: SAMPLE_COACHES, usingSamples: true }` with:

```ts
  return samplesAllowed()
    ? { coaches: SAMPLE_COACHES, usingSamples: true }
    : { coaches: [], usingSamples: false }
```

In `getCoachByHandle`, replace the final return with:

```ts
  return samplesAllowed()
    ? SAMPLE_COACHES.find((coach) => coach.handle === handle)
    : undefined
```

In `getCoachHandles`, make the sample fallback conditional in the same way,
returning `[]` in production so no sample handle is pre-rendered.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-directory"`
Expected: PASS -- both the listing suite from Task 6 and this one.

- [ ] **Step 5: Check the directory page handles an empty list**

Open the page that calls `getCoaches` (`/coach/(main)/meet-your-coach`). If it
assumes a non-empty array, add an empty state: a short line saying coaches are
being onboarded and no listing is available yet. Do NOT render a zero state
that looks like an error.

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/lib/coach-directory.ts __tests__/coach-directory-samples.integration.test.ts src/app/coach/\(main\)/meet-your-coach
git commit -m "fix(coach): stop serving invented coaches in production

getCoaches and getCoachByHandle fell back to SAMPLE_COACHES whenever no
published profile existed, which was always, because nothing could create one.
Every coach, rating, price and session card on the marketplace was mock data,
and a visitor could open a sample storefront and try to book a person who does
not exist. The fallback is now development-only."
```

---

### Task 10: Full-suite check and handoff

**Files:** none modified.

- [ ] **Step 1: Run every suite this plan touched**

Run:

```bash
npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-storefront|coach-sessions|coach-directory|residency"
```

Expected: PASS, all suites.

- [ ] **Step 2: Baseline the rest of the suite**

The project suite is NOT green and its failures are flaky, so a total is not
evidence. Capture the current totals:

```bash
npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" > /tmp/after.txt 2>&1
grep -E "Tests:|Test Suites:" /tmp/after.txt
```

Then stash this branch's work and capture the same totals on the base:

```bash
git stash push --include-untracked
npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" > /tmp/before.txt 2>&1
grep -E "Tests:|Test Suites:" /tmp/before.txt
git stash pop
```

Compare the FAILING SUITE NAMES, not the counts:

```bash
grep -oE "^FAIL .*" /tmp/before.txt | sort -u > /tmp/before-fails.txt
grep -oE "^FAIL .*" /tmp/after.txt | sort -u > /tmp/after-fails.txt
diff /tmp/before-fails.txt /tmp/after-fails.txt
```

Any suite present only in `after-fails.txt` is a regression this plan caused
and must be fixed before handoff. Report every such suite by name.

- [ ] **Step 3: Verify the whole flow in the browser**

Against the user's already-running dev server -- **do not start a second one** --
walk the path a real coach takes:

1. Approve a coach application in the admin dashboard; confirm the notification
   links to My Services.
2. As that coach, open My Services; confirm the editor renders and is not blank.
3. Fill in details, add the three session cards including "Weekly", reorder two
   sections, hide one that is allowed to be hidden, save.
4. Publish.
5. Open `/coach/meet-your-coach/<handle>` and confirm the sections appear in the
   chosen order with real prices (not blank money) and the real duration labels.
6. Confirm the directory lists the real coach and no sample coach.

- [ ] **Step 4: Report**

State plainly: which tasks landed, the suites that pass, any suite in
`after-fails.txt` that is not in `before-fails.txt`, and anything in the plan
that was skipped and why. Do not describe the work as complete if step 2 showed
a new failing suite.
