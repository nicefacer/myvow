# Data Residency Seam Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Know where every user is, which rows would have to move, and which of the 104 models hold somebody's personal data — before there is data to migrate.

**Architecture:** Country mapping and model classification are pure modules. The classification is enforced by a test that parses `schema.prisma` in both directions, so a new model cannot be added without deciding what it holds.

**Tech Stack:** Next.js 15 (App Router), Prisma 5 + PostgreSQL, TypeScript 5, Jest 29, Zod 3.

**Spec:** `docs/superpowers/specs/2026-09-01-data-residency-seam-design.md`

## Global Constraints

- **This is not compliance and the code must not imply it is.** No bytes move. Comments and copy say what this actually does.
- **`residencyCountry` and `dataRegion` are separate fields.** Never collapse them.
- **`residencyCountry` is a two-character ISO-3166 string, not an enum.**
- **`dataRegion` is always derived via `regionForCountry()`, never accepted from a request body.**
- **Records follow the data subject, not the practitioner.**
- **Every model in `schema.prisma` must appear in the classification, and every classification entry must be a real model.** Both directions are tested.
- **An unmapped country resolves to `US_EAST`**, pinned by a test so it is a decision rather than a surprise.
- Follow existing conventions: `@/` alias, `@@map()` snake_case, `///` comments explaining *why*.
- Schema changes follow `docs/schema-changes.md`. `npm run db:check` after the migration.
- Verify with `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` — piping into `head` reports head's status, not the compiler's.
- Commit after every task. `npm test` before each commit.

---

### Task 1: Country to region mapping

**Files:**
- Create: `src/lib/residency/regions.ts`
- Test: `__tests__/residency-regions.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type DataRegionName = 'US_EAST' | 'AFRICA_SOUTH'`
  - `COUNTRIES_REQUIRING_LOCAL_RESIDENCY: readonly string[]`
  - `regionForCountry(country: string | null): DataRegionName`
  - `requiresLocalResidency(country: string | null): boolean`
  - `assertSameRegion(a: DataRegionName, b: DataRegionName): void`

- [ ] **Step 1: Write the failing test**

Create `__tests__/residency-regions.test.ts`:

```ts
import {
  regionForCountry,
  requiresLocalResidency,
  assertSameRegion,
  COUNTRIES_REQUIRING_LOCAL_RESIDENCY,
} from '@/lib/residency/regions'

describe('regionForCountry', () => {
  it('maps Sub-Saharan markets to the African region', () => {
    for (const country of ['KE', 'NG', 'ZA', 'GH', 'UG', 'TZ']) {
      expect(regionForCountry(country)).toBe('AFRICA_SOUTH')
    }
  })

  it('maps the launch market to US_EAST', () => {
    expect(regionForCountry('US')).toBe('US_EAST')
  })

  // A decision, not a surprise: an unrecognised country lands in the only
  // deployment that exists.
  it('resolves an unmapped country to US_EAST', () => {
    expect(regionForCountry('JP')).toBe('US_EAST')
    expect(regionForCountry('XX')).toBe('US_EAST')
  })

  it('resolves a missing country to US_EAST', () => {
    expect(regionForCountry(null)).toBe('US_EAST')
    expect(regionForCountry('')).toBe('US_EAST')
  })

  it('normalises casing and whitespace', () => {
    expect(regionForCountry('ke')).toBe('AFRICA_SOUTH')
    expect(regionForCountry(' Ke ')).toBe('AFRICA_SOUTH')
  })
})

describe('requiresLocalResidency', () => {
  // Kenya's DPA 2019 and Nigeria's NDPA 2023 both condition transfer abroad.
  // Removing either from this list should be a deliberate act.
  it('flags Kenya and Nigeria', () => {
    expect(requiresLocalResidency('KE')).toBe(true)
    expect(requiresLocalResidency('NG')).toBe(true)
  })

  it('does not flag the launch market', () => {
    expect(requiresLocalResidency('US')).toBe(false)
  })

  it('does not flag an unknown or missing country', () => {
    expect(requiresLocalResidency('XX')).toBe(false)
    expect(requiresLocalResidency(null)).toBe(false)
  })

  it('the list contains at least Kenya and Nigeria', () => {
    expect(COUNTRIES_REQUIRING_LOCAL_RESIDENCY).toContain('KE')
    expect(COUNTRIES_REQUIRING_LOCAL_RESIDENCY).toContain('NG')
  })
})

describe('assertSameRegion', () => {
  it('passes when both sides match', () => {
    expect(() => assertSameRegion('US_EAST', 'US_EAST')).not.toThrow()
  })

  it('throws on a mismatch', () => {
    expect(() => assertSameRegion('US_EAST', 'AFRICA_SOUTH')).toThrow()
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/residency-regions.test.ts`
Expected: FAIL — `Cannot find module '@/lib/residency/regions'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/residency/regions.ts`:

```ts
/**
 * Where a person is, and which deployment holds their data.
 *
 * These are two different facts and are kept apart on purpose. The country is
 * what data protection law attaches to; the region is where the bytes live.
 * Storing a Kenyan user's records in Johannesburg is still a cross-border
 * transfer under Kenya's DPA -- "Africa" is not a jurisdiction.
 *
 * NOTE: none of this is compliance. No data moves. What it buys is knowing
 * which rows would have to move, and a guard against code that assumes one
 * database.
 */

/** Deployment targets. A region is added when a deployment is, not before. */
export type DataRegionName = 'US_EAST' | 'AFRICA_SOUTH'

/**
 * Countries whose law conditions transferring their residents' personal data
 * abroad.
 *
 * Kenya's Data Protection Act 2019 and Nigeria's NDPA 2023. Neither forbids
 * transfer outright -- both require a lawful basis for it -- so this list
 * marks where that question has to be answered, not where service is refused.
 */
export const COUNTRIES_REQUIRING_LOCAL_RESIDENCY: readonly string[] = ['KE', 'NG'] as const

/**
 * Countries served from the African deployment.
 *
 * Explicit rather than a continent lookup: which markets are actually served
 * is a business decision, and a table makes it reviewable.
 */
const AFRICA_SOUTH_COUNTRIES: readonly string[] = [
  'KE', // Kenya
  'NG', // Nigeria
  'ZA', // South Africa
  'GH', // Ghana
  'UG', // Uganda
  'TZ', // Tanzania
  'RW', // Rwanda
  'ZM', // Zambia
  'ZW', // Zimbabwe
  'BW', // Botswana
  'MW', // Malawi
] as const

function normalise(country: string | null): string {
  return (country ?? '').trim().toUpperCase()
}

/**
 * Which deployment should hold this person's data.
 *
 * An unmapped country resolves to US_EAST. That is a recorded default -- it is
 * the only deployment that exists -- rather than a silent fallback, and a test
 * pins it.
 */
export function regionForCountry(country: string | null): DataRegionName {
  return AFRICA_SOUTH_COUNTRIES.includes(normalise(country)) ? 'AFRICA_SOUTH' : 'US_EAST'
}

export function requiresLocalResidency(country: string | null): boolean {
  return COUNTRIES_REQUIRING_LOCAL_RESIDENCY.includes(normalise(country))
}

/**
 * Guards code that touches two data subjects.
 *
 * A counselor's caseload can legitimately span regions, so crossing them has
 * to be a deliberate act rather than something that happens by default.
 */
export function assertSameRegion(a: DataRegionName, b: DataRegionName): void {
  if (a !== b) {
    throw new Error(`Cross-region operation refused: ${a} and ${b} are separate deployments.`)
  }
}
```

- [ ] **Step 4: Run the test and verify it passes**

Run: `npx jest __tests__/residency-regions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/residency/regions.ts __tests__/residency-regions.test.ts
git commit -m "Add country-to-region mapping"
```

---

### Task 2: Model classification, enforced against the schema

The durable artifact. Getting this wrong is invisible until a migration, so the test parses the schema rather than trusting the list.

**Files:**
- Create: `src/lib/residency/classification.ts`
- Test: `__tests__/residency-classification.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type DataClass = 'REGIONAL' | 'GLOBAL'`
  - `MODEL_CLASSIFICATION: Readonly<Record<string, DataClass>>`
  - `classifyModel(model: string): DataClass`
  - `regionalModels(): string[]`

- [ ] **Step 1: Write the failing test**

Create `__tests__/residency-classification.test.ts`:

```ts
import fs from 'fs'
import path from 'path'
import {
  MODEL_CLASSIFICATION,
  classifyModel,
  regionalModels,
} from '@/lib/residency/classification'

/** Every `model X {` in the schema, which is the source of truth. */
function modelsInSchema(): string[] {
  const schema = fs.readFileSync(
    path.join(process.cwd(), 'prisma', 'schema.prisma'),
    'utf8'
  )
  return [...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map((m) => m[1])
}

describe('classification completeness', () => {
  // THE test for this subsystem. Adding a model without deciding whether it
  // holds somebody's personal data becomes a build failure rather than a
  // discovery made mid-migration.
  it('REGRESSION: every model in schema.prisma is classified', () => {
    const unclassified = modelsInSchema().filter((m) => !(m in MODEL_CLASSIFICATION))
    expect(unclassified).toEqual([])
  })

  // The other direction: a renamed or deleted model must not linger in the map
  // and give a false sense of coverage.
  it('REGRESSION: every classification entry is a real model', () => {
    const models = new Set(modelsInSchema())
    const stale = Object.keys(MODEL_CLASSIFICATION).filter((m) => !models.has(m))
    expect(stale).toEqual([])
  })

  it('classifies a meaningful number of models', () => {
    // Sanity check that the schema parse actually found models rather than
    // silently matching nothing and passing both tests above.
    expect(modelsInSchema().length).toBeGreaterThan(50)
  })
})

describe('classifyModel', () => {
  it('treats records naming a person as regional', () => {
    for (const model of [
      'User',
      'UserPhi',
      'CounselingSession',
      'AiConversation',
      'JournalEntry',
      'EscrowTransaction',
      'CourseEnrollment',
      'Certificate',
      'ChurchMembership',
    ]) {
      expect(classifyModel(model)).toBe('REGIONAL')
    }
  })

  it('treats curriculum and platform configuration as global', () => {
    for (const model of [
      'Course',
      'CourseModule',
      'CourseQuestion',
      'DisclosureDocument',
      'PlatformFeeSetting',
      'KnowledgeBaseArticle',
      'BoostPricing',
      'Church',
    ]) {
      expect(classifyModel(model)).toBe('GLOBAL')
    }
  })

  it('throws on a model it has never heard of', () => {
    expect(() => classifyModel('NotARealModel')).toThrow()
  })
})

describe('regionalModels', () => {
  it('returns only regional models, and a lot of them', () => {
    const regional = regionalModels()
    expect(regional).toContain('User')
    expect(regional).not.toContain('Course')
    expect(regional.length).toBeGreaterThan(20)
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `npx jest __tests__/residency-classification.test.ts`
Expected: FAIL — `Cannot find module '@/lib/residency/classification'`

- [ ] **Step 3: Enumerate the models**

Before writing the map, list what actually exists so nothing is guessed:

```bash
grep -oE '^model\s+(\w+)' prisma/schema.prisma | awk '{print $2}' | sort
```

Classify each result. The rule: **does a row name, describe, or belong to an identifiable person?** If yes it is `REGIONAL` and moves with them. If it is curriculum, configuration or reference data that reads the same in every country, it is `GLOBAL`.

- [ ] **Step 4: Write the implementation**

Create `src/lib/residency/classification.ts`, with an entry for every model the command above printed. The shape, and the entries whose classification is not obvious:

```ts
/**
 * Which models hold a data subject's personal data.
 *
 * REGIONAL rows move with the person they describe. GLOBAL rows are identical
 * in every deployment.
 *
 * A test parses schema.prisma and fails if any model is missing here, or if
 * any entry here no longer exists. That is the point of the file: adding a
 * model without deciding what it holds becomes a build failure rather than
 * something discovered halfway through a migration.
 *
 * It is also, incidentally, the inventory a data protection regulator asks
 * for first.
 */
export type DataClass = 'REGIONAL' | 'GLOBAL'

export const MODEL_CLASSIFICATION: Readonly<Record<string, DataClass>> = {
  // --- Identity and clinical -------------------------------------------
  User: 'REGIONAL',
  UserPhi: 'REGIONAL',
  Account: 'REGIONAL',
  Session: 'REGIONAL',
  VerificationToken: 'REGIONAL',
  Authenticator: 'REGIONAL',
  PasskeyCredential: 'REGIONAL',
  /// A counselor is a data subject in their own right, in their own country.
  Counselor: 'REGIONAL',
  ClinicalExtension: 'REGIONAL',
  PastoralExtension: 'REGIONAL',
  CounselingSession: 'REGIONAL',
  CounselingMessage: 'REGIONAL',
  EngagementConsent: 'REGIONAL',
  CovenantCaseProfile: 'REGIONAL',
  SafetyEvent: 'REGIONAL',
  CrisisEvent: 'REGIONAL',

  // --- Curriculum and configuration ------------------------------------
  /// Curriculum reads the same in every country.
  Course: 'GLOBAL',
  CourseModule: 'GLOBAL',
  CourseQuestion: 'GLOBAL',
  /// Someone's participation and their written answers about their marriage.
  CourseEnrollment: 'REGIONAL',
  CourseProgress: 'REGIONAL',
  CourseAnswer: 'REGIONAL',
  CertificateReview: 'REGIONAL',
  Certificate: 'REGIONAL',
  CertificateDelivery: 'REGIONAL',
  DisclosureDocument: 'GLOBAL',
  KnowledgeBaseArticle: 'GLOBAL',
  PlatformFeeSetting: 'GLOBAL',
  BoostPricing: 'GLOBAL',

  // --- Church ------------------------------------------------------------
  /// An organisation, not a person.
  Church: 'GLOBAL',
  /// Links a named person to an affiliation inside their own congregation.
  ChurchMembership: 'REGIONAL',

  // --- Commerce ----------------------------------------------------------
  /// A promotion. Its redemptions are the personal part.
  DiscountCode: 'GLOBAL',
  DiscountRedemption: 'REGIONAL',
  EscrowTransaction: 'REGIONAL',
  EscrowAuditTrail: 'REGIONAL',
  DisputeClaim: 'REGIONAL',
  DisputeTriage: 'REGIONAL',

  // --- Operations --------------------------------------------------------
  /// Records actions taken by identifiable people.
  AuditLog: 'REGIONAL',
}

export function classifyModel(model: string): DataClass {
  const found = MODEL_CLASSIFICATION[model]
  if (!found) {
    throw new Error(
      `${model} is not classified. Decide whether it holds a data subject's personal data and add it to MODEL_CLASSIFICATION.`
    )
  }
  return found
}

/** Everything that would have to move with a person. */
export function regionalModels(): string[] {
  return Object.entries(MODEL_CLASSIFICATION)
    .filter(([, cls]) => cls === 'REGIONAL')
    .map(([model]) => model)
    .sort()
}
```

The snippet above is illustrative of the shape and of the non-obvious decisions. **Every model the Step 3 command printed must have an entry** — the completeness test is what tells you when you are done. Run it, add the models it names, repeat until it passes. Add a `///` comment only where the classification would surprise a reader.

- [ ] **Step 5: Run until both directions pass**

Run: `npx jest __tests__/residency-classification.test.ts`
Expected: initially FAIL listing unclassified models; add them; PASS when both completeness tests are green.

- [ ] **Step 6: Commit**

```bash
git add src/lib/residency/classification.ts __tests__/residency-classification.test.ts
git commit -m "Classify every model as regional or global"
```

---

### Task 3: Schema, registration and backfill

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260908000000_add_data_residency/migration.sql`
- Modify: `src/app/api/auth/register/route.ts`
- Create: `src/app/api/account/residency/route.ts`
- Create: `scripts/backfill-residency.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: `regionForCountry` from `@/lib/residency/regions`.
- Produces: `User.residencyCountry`, `User.dataRegion`; `PUT /api/account/residency`; `npm run residency:backfill`.

- [ ] **Step 1: Extend the schema**

In `prisma/schema.prisma`, inside `model User`, add beside the other profile fields:

```prisma
  /// Where this person is, as ISO-3166 alpha-2. The legal fact: data
  /// protection law attaches to where the data subject is.
  ///
  /// A string rather than an enum because countries are not a closed set worth
  /// a migration every time a market opens.
  residencyCountry String? @db.VarChar(2)

  /// Which deployment holds their data. ALWAYS derived from residencyCountry
  /// via regionForCountry() -- users do not choose a datacenter.
  ///
  /// Separate from residencyCountry on purpose: storing a Kenyan user's data
  /// in Johannesburg is still a cross-border transfer under Kenya's DPA, and
  /// one column could not express that.
  dataRegion DataRegion @default(US_EAST)
```

and add to the User index block:

```prisma
  @@index([dataRegion])
```

Append the enum:

```prisma
/// Deployment targets. A value is added when a deployment is, not before --
/// AFRICA_SOUTH currently holds no production rows, which is correct.
enum DataRegion {
  US_EAST
  AFRICA_SOUTH
}
```

- [ ] **Step 2: Generate and apply the migration**

Follow `docs/schema-changes.md`. Create the shadow database, generate the diff into `prisma/migrations/20260908000000_add_data_residency/migration.sql`, and prepend:

```sql
-- Data residency seam.
--
-- This is NOT compliance. No bytes move. Residency means data physically
-- sitting in a jurisdiction, and tagging a row in a Virginia database as
-- belonging to Africa satisfies nothing under Kenya's DPA.
--
-- What it buys: knowing which rows would have to move, and a guard against
-- code that assumes one database. residencyCountry is the legal fact;
-- dataRegion is where the bytes are. They are separate because storing a
-- Kenyan user's data in Johannesburg is still a cross-border transfer.
```

Then:

```bash
npx prisma migrate deploy
npx prisma generate
npm run db:check
```

Expected: applies cleanly, no drift. If `prisma generate` fails with `EPERM`, stop the dev server first.

- [ ] **Step 3: Collect the country at registration**

Read the existing route first so the addition matches its shape:

```bash
sed -n '1,60p' src/app/api/auth/register/route.ts
```

Add `residencyCountry` to its Zod schema as an optional two-letter code:

```ts
  residencyCountry: z
    .string()
    .length(2)
    .regex(/^[A-Za-z]{2}$/, 'Use a two-letter country code.')
    .optional(),
```

Add the import:

```ts
import { regionForCountry } from '@/lib/residency/regions'
```

and in the `prisma.user.create` data, add:

```ts
      residencyCountry: parsed.residencyCountry?.toUpperCase() ?? null,
      // Derived, never taken from the request: a user does not choose which
      // datacenter holds their data.
      dataRegion: regionForCountry(parsed.residencyCountry ?? null),
```

substituting the route's own name for the parsed body if it differs.

- [ ] **Step 4: Let a user correct their country**

Create `src/app/api/account/residency/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { regionForCountry, requiresLocalResidency } from '@/lib/residency/regions'

const bodySchema = z.object({
  residencyCountry: z
    .string()
    .length(2)
    .regex(/^[A-Za-z]{2}$/, 'Use a two-letter country code.'),
})

/**
 * Corrects where somebody says they are.
 *
 * The region is recomputed, never accepted from the request. Nothing moves as
 * a result: until a second deployment exists there is nowhere to move it, and
 * the response says so rather than implying otherwise.
 */
export async function PUT(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid country' },
      { status: 400 }
    )
  }

  const country = parsed.data.residencyCountry.toUpperCase()
  const dataRegion = regionForCountry(country)

  await prisma.user.update({
    where: { email: session.user.email },
    data: { residencyCountry: country, dataRegion },
  })

  return NextResponse.json({
    residencyCountry: country,
    dataRegion,
    // Said plainly so nobody reads a region change as data having relocated.
    dataMoved: false,
    localResidencyExpected: requiresLocalResidency(country),
  })
}
```

- [ ] **Step 5: Backfill existing users**

Create `scripts/backfill-residency.ts`:

```ts
/**
 * Sets residency on existing users.
 *
 * Everyone predates the field and the launch is US-first, so US / US_EAST is
 * accurate rather than an assumption. Anyone whose country differs can correct
 * it from account settings.
 *
 * Idempotent: rows that already carry a country are skipped. Dry-run by
 * default.
 *
 *   npm run residency:backfill              # report only
 *   npm run residency:backfill -- --commit  # write
 */
import './load-env'
import { PrismaClient } from '@prisma/client'
import { regionForCountry } from '../src/lib/residency/regions'

const prisma = new PrismaClient()
const COMMIT = process.argv.includes('--commit')
const DEFAULT_COUNTRY = 'US'

async function main() {
  console.log(COMMIT ? 'Backfilling residency (COMMIT)' : 'Dry run — no writes')

  const pending = await prisma.user.count({ where: { residencyCountry: null } })
  console.log(`users with no country: ${pending}`)

  if (!COMMIT) {
    console.log(`would set ${pending} to ${DEFAULT_COUNTRY} / ${regionForCountry(DEFAULT_COUNTRY)}`)
    console.log('Re-run with --commit to write.')
    return
  }

  const result = await prisma.user.updateMany({
    where: { residencyCountry: null },
    data: { residencyCountry: DEFAULT_COUNTRY, dataRegion: regionForCountry(DEFAULT_COUNTRY) },
  })
  console.log(`updated: ${result.count}`)

  const remaining = await prisma.user.count({ where: { residencyCountry: null } })
  console.log(`remaining without a country: ${remaining}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
```

Add to `package.json` scripts:

```json
    "residency:backfill": "npx ts-node --project scripts/tsconfig.json scripts/backfill-residency.ts",
```

- [ ] **Step 6: Verify**

```bash
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
npm test
npm run db:check
npm run residency:backfill
npm run residency:backfill -- --commit
npm run residency:backfill
```

Expected: no type errors, tests pass, no drift, and the third backfill run reports `users with no country: 0`.

With the dev server running on port 3000 (never a second one):

```bash
echo "residency PUT unauth $(curl -s -o /dev/null -w '%{http_code}' -X PUT http://localhost:3000/api/account/residency -H 'Content-Type: application/json' -d '{"residencyCountry":"KE"}')"
```

Expected: `401`.

- [ ] **Step 7: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/app/api/auth/register/route.ts src/app/api/account/residency scripts/backfill-residency.ts package.json
git commit -m "Add residency fields, registration capture and backfill"
```

---

### Task 4: Document the seam

Without this, the next person finds a `dataRegion` column and reasonably assumes the platform is multi-region.

**Files:**
- Create: `docs/data-residency.md`
- Modify: `.gitignore` if `docs/*.md` is not already un-ignored

**Interfaces:**
- Consumes: nothing.
- Produces: the document.

- [ ] **Step 1: Write it**

Create `docs/data-residency.md`:

```markdown
# Data residency

## What exists today

Every `User` carries two fields:

- `residencyCountry` — where the person is, ISO-3166 alpha-2. The legal fact.
- `dataRegion` — which deployment holds their data. Always derived from the
  country by `regionForCountry()`; never chosen by the user.

They are separate because they answer different questions. Storing a Kenyan
user's records in Johannesburg is still a cross-border transfer under Kenya's
DPA 2019 — "Africa" is not a jurisdiction.

## What does not exist

**There is one deployment.** Everything is in `US_EAST`. `AFRICA_SOUTH` is a
value no production row holds.

**This is not compliance.** Nothing about a column makes data resident
anywhere. If a Kenyan user registers today, their data sits in the United
States and that is a cross-border transfer requiring a lawful basis under the
Kenyan DPA. The column records the fact; it does not change it.

## What the seam buys

1. You can answer "which rows would have to move" — `regionalModels()`.
2. Adding a model without deciding whether it holds personal data is a build
   failure, not a discovery made mid-migration.
3. Code that assumes a single database can be found, because crossing regions
   goes through `assertSameRegion()`.

## The classification

`src/lib/residency/classification.ts` marks every model `REGIONAL` or
`GLOBAL`. Regional rows move with the person they describe; global rows are
identical everywhere.

The rule when adding a model: **does a row name, describe, or belong to an
identifiable person?** If yes, `REGIONAL`.

Two tests enforce it, in both directions — a model missing from the map fails,
and a map entry with no matching model fails. Neither can be satisfied by
guessing.

## Records follow the data subject

A US counselor working with a Kenyan client produces records that are the
*client's* personal data, so they belong in the client's region. Every
clinical, financial and course record already keys on `subjectId` rather than
the counselor, which is what makes this tractable.

The consequence: a counselor's caseload can span regions, so any query
crossing them must be deliberate.

## When the real work starts

**The first non-US user, not a date.**

At that point the actual tasks are: provision a second database in the target
region, split the regional tables by `dataRegion`, route requests to the right
one by the session's region, and keep global tables replicated. The seam makes
that mechanical. It does not do it.
```

- [ ] **Step 2: Confirm it is tracked**

```bash
git check-ignore -q docs/data-residency.md && echo "IGNORED — add an exception" || echo "tracked"
```

Expected: `tracked` — `.gitignore` already carries `!docs/*.md`. If it reports ignored, add `!docs/*.md` beneath the blanket `*.md` rule.

- [ ] **Step 3: Commit**

```bash
git add docs/data-residency.md .gitignore
git commit -m "Document what the residency seam does and does not do"
```

---

## Verification checklist

- [ ] `npm test` — all suites pass, including both classification-completeness directions
- [ ] `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` reports `0`
- [ ] `npm run db:check` — migration history rebuilds the schema exactly
- [ ] Every model in `schema.prisma` is classified, and no stale entries remain
- [ ] `regionForCountry` maps Kenya and Nigeria to `AFRICA_SOUTH`, everything unknown to `US_EAST`
- [ ] `npm run residency:backfill` run twice reports no remaining users without a country
- [ ] `PUT /api/account/residency` returns 401 signed out, and never accepts `dataRegion` from the body
- [ ] `docs/data-residency.md` states plainly that this is not compliance and that one deployment exists
