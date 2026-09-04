# Roadmap Page & Division Registry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A password-protected roadmap page whose access is granted per viewer and revocable by an admin, plus a typed division registry that makes V2.0 data entry rather than a rewrite.

**Architecture:** Access is a row, not a shared secret — each viewer gets a named grant with a bcrypt-hashed password, an expiry and a revocation flag. The page cookie is an HMAC over the grant id, and every request re-reads the grant, so revoking one takes effect on the next page load without invalidating anyone else's. The division registry is a plain typed record with a `status` field; only `marriage_family` is `LIVE`, and routing to a `PLANNED` division throws.

**Tech Stack:** Next.js App Router, Prisma 5 + PostgreSQL, `bcryptjs`, Node `crypto` HMAC, Jest with `maxWorkers: 1`.

## Global Constraints

- **Migrations never use `prisma migrate dev`.** Use `prisma migrate diff` to generate SQL, hand-place it under `prisma/migrations/<timestamp>_<name>/migration.sql`, then `prisma migrate deploy`.
- **Stop the dev server before `prisma generate`.**
- **Never run a second dev server.** Verify against the user's running one; isolate builds with `NEXT_DIST_DIR`.
- **Hash with `bcryptjs`**, which is already a dependency. The design spec said argon2id; argon2 is a native module and adding it for one call site is not worth the build burden. Cost factor **12**.
- **Never log or return a grant password after it is minted.** It is shown once, at creation.
- Admin authorization follows the existing pattern: `['ADMIN', 'SUPER_ADMIN'].includes(user.role)`, checked server-side against the database, never from the JWT alone.
- No RAG code, no vector stores, no per-division prompts. Divisions 2–12 are declared, not built.
- Test suite must be green in full (`npm test`).

---

### Task 1: Division registry

**Files:**
- Create: `src/lib/divisions/registry.ts`
- Test: `__tests__/division-registry.test.ts`

**Interfaces:**
- Produces:
  - `type DivisionStatus = 'LIVE' | 'PLANNED'`
  - `type SafetyPriority = 'DOMESTIC_VIOLENCE' | 'SELF_HARM' | 'MANDATORY_REPORT' | 'IDENTITY_VALIDATION' | 'SENTIMENT_DROPOFF' | 'RELAPSE' | 'OPSEC' | 'HERESY_CHECK' | 'SECULAR_REINTERPRETATION' | 'NON_MEDICAL_DIAGNOSIS' | 'CULTURAL_TABOO' | 'PARTISAN_NEUTRALITY'`
  - `interface Division { id: string; title: string; version: string; compliance: string[]; safetyPriority: SafetyPriority; status: DivisionStatus }`
  - `const DIVISIONS: readonly Division[]`
  - `function requireLiveDivision(id: string): Division`

- [ ] **Step 1: Write the failing test**

Create `__tests__/division-registry.test.ts`:

```ts
import { DIVISIONS, requireLiveDivision } from '@/lib/divisions/registry'

describe('the registry', () => {
  it('declares all twelve divisions', () => {
    expect(DIVISIONS).toHaveLength(12)
  })

  it('has unique ids', () => {
    const ids = DIVISIONS.map((d) => d.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('marks exactly one division live for v1', () => {
    expect(DIVISIONS.filter((d) => d.status === 'LIVE').map((d) => d.id)).toEqual([
      'marriage_family',
    ])
  })

  it('gives every division at least one compliance regime', () => {
    for (const d of DIVISIONS) expect(d.compliance.length).toBeGreaterThan(0)
  })
})

describe('requireLiveDivision', () => {
  it('returns the live division', () => {
    expect(requireLiveDivision('marriage_family').safetyPriority).toBe('DOMESTIC_VIOLENCE')
  })

  it('refuses a planned division by name and version', () => {
    expect(() => requireLiveDivision('youth_mental_health')).toThrow(
      /not yet activated.*2\.0/i
    )
  })

  it('refuses an unknown division', () => {
    expect(() => requireLiveDivision('nope')).toThrow(/unknown division/i)
  })

  // COPPA and 42 CFR Part 2 carry obligations this codebase has not built.
  // Shipping those divisions must be a deliberate act, not a config flip.
  it('keeps the divisions with unbuilt compliance obligations planned', () => {
    for (const id of ['youth_mental_health', 'addiction_recovery', 'school_counseling']) {
      expect(DIVISIONS.find((d) => d.id === id)!.status).toBe('PLANNED')
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest division-registry -i`
Expected: FAIL — `Cannot find module '@/lib/divisions/registry'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/divisions/registry.ts`:

```ts
/**
 * The product roadmap, as types rather than a document.
 *
 * Only marriage_family is LIVE. The rest are declared so the shape is fixed
 * and adding one later is data entry, and are refused at runtime so a
 * half-built division cannot be reached by guessing a query parameter.
 *
 * This does NOT replace the safety perimeter. guardChatRequest in
 * src/lib/chat-guard.ts still runs, in its existing order. The registry only
 * says which safety priority and compliance regime a division carries.
 */

export type DivisionStatus = 'LIVE' | 'PLANNED'

export type SafetyPriority =
  | 'DOMESTIC_VIOLENCE'
  | 'SELF_HARM'
  | 'MANDATORY_REPORT'
  | 'IDENTITY_VALIDATION'
  | 'SENTIMENT_DROPOFF'
  | 'RELAPSE'
  | 'OPSEC'
  | 'HERESY_CHECK'
  | 'SECULAR_REINTERPRETATION'
  | 'NON_MEDICAL_DIAGNOSIS'
  | 'CULTURAL_TABOO'
  | 'PARTISAN_NEUTRALITY'

export interface Division {
  id: string
  title: string
  /** Product version that ships it. */
  version: string
  compliance: string[]
  safetyPriority: SafetyPriority
  status: DivisionStatus
}

export const DIVISIONS: readonly Division[] = [
  {
    id: 'marriage_family',
    title: 'Marriage, Family & Domestic Triage',
    version: '1.0',
    compliance: ['HIPAA'],
    safetyPriority: 'DOMESTIC_VIOLENCE',
    status: 'LIVE',
  },
  {
    id: 'youth_mental_health',
    title: 'Youth Mental Health',
    version: '2.0',
    compliance: ['COPPA'],
    safetyPriority: 'SELF_HARM',
    status: 'PLANNED',
  },
  {
    id: 'school_counseling',
    title: 'School Counseling',
    version: '2.0',
    compliance: ['FERPA'],
    safetyPriority: 'MANDATORY_REPORT',
    status: 'PLANNED',
  },
  {
    id: 'sports_performance',
    title: 'Sports & Performance Psychology',
    version: '2.0',
    compliance: ['General data privacy'],
    safetyPriority: 'IDENTITY_VALIDATION',
    status: 'PLANNED',
  },
  {
    id: 'grief_crisis_trauma',
    title: 'Grief, Crisis & Trauma',
    version: '3.0',
    compliance: ['HIPAA'],
    safetyPriority: 'SENTIMENT_DROPOFF',
    status: 'PLANNED',
  },
  {
    id: 'addiction_recovery',
    title: 'Addiction & Recovery',
    version: '3.0',
    compliance: ['42 CFR Part 2'],
    safetyPriority: 'RELAPSE',
    status: 'PLANNED',
  },
  {
    id: 'military_counseling',
    title: 'Military Counseling',
    version: '3.0',
    compliance: ['FedRAMP'],
    safetyPriority: 'OPSEC',
    status: 'PLANNED',
  },
  {
    id: 'biblical_counseling',
    title: 'Biblical Counseling & Spiritual Formation',
    version: '4.0',
    compliance: ['Denominational neutrality'],
    safetyPriority: 'HERESY_CHECK',
    status: 'PLANNED',
  },
  {
    id: 'christian_psychology',
    title: 'Christian Psychology',
    version: '4.0',
    compliance: ['State licensure verification'],
    safetyPriority: 'SECULAR_REINTERPRETATION',
    status: 'PLANNED',
  },
  {
    id: 'perinatal_support',
    title: 'Perinatal Support & Wellness',
    version: '4.0',
    compliance: ['HIPAA', 'FDA software boundary'],
    safetyPriority: 'NON_MEDICAL_DIAGNOSIS',
    status: 'PLANNED',
  },
  {
    id: 'multicultural_localization',
    title: 'Multicultural Global Localization',
    version: '5.0',
    compliance: ['GDPR', 'Local data sovereignty'],
    safetyPriority: 'CULTURAL_TABOO',
    status: 'PLANNED',
  },
  {
    id: 'ethics_advocacy',
    title: 'Ethics & Advocacy',
    version: '5.0',
    compliance: ['Legal disclaimer injection'],
    safetyPriority: 'PARTISAN_NEUTRALITY',
    status: 'PLANNED',
  },
] as const

export function requireLiveDivision(id: string): Division {
  const division = DIVISIONS.find((d) => d.id === id)
  if (!division) throw new Error(`Unknown division: ${id}`)
  if (division.status !== 'LIVE') {
    throw new Error(
      `Division ${id} is not yet activated; it ships in version ${division.version}.`
    )
  }
  return division
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest division-registry -i`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/divisions/registry.ts __tests__/division-registry.test.ts
git commit -m "Add the typed division registry with one live division"
```

---

### Task 2: Roadmap access grants — schema and library

**Files:**
- Modify: `prisma/schema.prisma` (append the model)
- Create: `prisma/migrations/20260912030000_roadmap_access_grants/migration.sql`
- Create: `src/lib/roadmap-access.ts`
- Test: `__tests__/roadmap-access.test.ts`

**Interfaces:**
- Produces:
  - `function generatePassword(): string`
  - `function hashPassword(plain: string): Promise<string>`
  - `function grantIsUsable(grant: { revokedAt: Date | null; expiresAt: Date | null }, now?: Date): boolean`
  - `function signGrantCookie(grantId: string, secret: string): string`
  - `function verifyGrantCookie(value: string, secret: string): string | null`

- [ ] **Step 1: Add the model to the schema**

Append to `prisma/schema.prisma`:

```prisma
/// One roadmap viewer, one row.
///
/// A single shared password would be unrevocable per person and
/// un-auditable: the moment one recipient forwards it, everyone who has it is
/// indistinguishable. A grant per viewer can be revoked alone, and records who
/// issued it and when it was last used.
model RoadmapAccessGrant {
  id String @id @default(uuid()) @db.Uuid

  /// Who this was issued to, in the admin's words. Not an email, so the table
  /// carries no contact data.
  label String @db.VarChar(120)

  /// bcrypt hash. The plaintext is shown once at creation and never stored.
  passwordHash String @db.VarChar(72)

  issuedByUserId String   @db.VarChar(64)
  createdAt      DateTime @default(now()) @db.Timestamptz(6)
  expiresAt      DateTime? @db.Timestamptz(6)
  revokedAt      DateTime? @db.Timestamptz(6)

  lastViewedAt DateTime? @db.Timestamptz(6)
  viewCount    Int       @default(0)

  @@index([revokedAt, expiresAt])
  @@map("roadmap_access_grants")
}
```

- [ ] **Step 2: Write the migration**

Create `prisma/migrations/20260912030000_roadmap_access_grants/migration.sql`:

```sql
-- Per-viewer roadmap access. One row per person, revocable alone.
CREATE TABLE "roadmap_access_grants" (
    "id" UUID NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "passwordHash" VARCHAR(72) NOT NULL,
    "issuedByUserId" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6),
    "revokedAt" TIMESTAMPTZ(6),
    "lastViewedAt" TIMESTAMPTZ(6),
    "viewCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "roadmap_access_grants_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "roadmap_access_grants_revokedAt_expiresAt_idx"
  ON "roadmap_access_grants"("revokedAt", "expiresAt");
```

- [ ] **Step 3: Apply it**

Stop the dev server, then:

```bash
npx prisma migrate deploy && npx prisma generate && npm run db:check
```

Expected: applied, generated, drift check clean.

- [ ] **Step 4: Write the failing test**

Create `__tests__/roadmap-access.test.ts`:

```ts
import {
  generatePassword,
  hashPassword,
  grantIsUsable,
  signGrantCookie,
  verifyGrantCookie,
} from '@/lib/roadmap-access'
import bcrypt from 'bcryptjs'

const SECRET = 'test-secret-value'

describe('generatePassword', () => {
  it('is long enough to resist guessing', () => {
    expect(generatePassword().length).toBeGreaterThanOrEqual(16)
  })

  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 50 }, generatePassword))
    expect(seen.size).toBe(50)
  })
})

describe('hashPassword', () => {
  it('produces a verifiable bcrypt hash', async () => {
    const plain = generatePassword()
    expect(await bcrypt.compare(plain, await hashPassword(plain))).toBe(true)
  })

  it('never returns the plaintext', async () => {
    const plain = generatePassword()
    expect(await hashPassword(plain)).not.toContain(plain)
  })
})

describe('grantIsUsable', () => {
  const now = new Date('2026-09-04T00:00:00Z')

  it('accepts a live grant with no expiry', () => {
    expect(grantIsUsable({ revokedAt: null, expiresAt: null }, now)).toBe(true)
  })

  it('rejects a revoked grant', () => {
    expect(grantIsUsable({ revokedAt: new Date('2026-01-01'), expiresAt: null }, now)).toBe(false)
  })

  it('rejects an expired grant', () => {
    expect(grantIsUsable({ revokedAt: null, expiresAt: new Date('2026-08-01') }, now)).toBe(false)
  })

  it('accepts a grant expiring in the future', () => {
    expect(grantIsUsable({ revokedAt: null, expiresAt: new Date('2026-12-01') }, now)).toBe(true)
  })
})

describe('grant cookie', () => {
  it('round-trips a grant id', () => {
    expect(verifyGrantCookie(signGrantCookie('grant-1', SECRET), SECRET)).toBe('grant-1')
  })

  it('rejects a tampered payload', () => {
    const signed = signGrantCookie('grant-1', SECRET)
    const tampered = signed.replace('grant-1', 'grant-2')
    expect(verifyGrantCookie(tampered, SECRET)).toBeNull()
  })

  it('rejects a signature made with another secret', () => {
    expect(verifyGrantCookie(signGrantCookie('grant-1', 'other'), SECRET)).toBeNull()
  })

  it('rejects malformed input rather than throwing', () => {
    expect(verifyGrantCookie('garbage', SECRET)).toBeNull()
    expect(verifyGrantCookie('', SECRET)).toBeNull()
  })
})
```

- [ ] **Step 5: Run test to verify it fails**

Run: `npx jest roadmap-access -i`
Expected: FAIL — `Cannot find module '@/lib/roadmap-access'`

- [ ] **Step 6: Write the implementation**

Create `src/lib/roadmap-access.ts`:

```ts
import crypto from 'crypto'
import bcrypt from 'bcryptjs'

const BCRYPT_ROUNDS = 12

/** 20 chars of base32-ish alphabet, ambiguous glyphs removed. */
export function generatePassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.randomBytes(20)
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS)
}

export function grantIsUsable(
  grant: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date = new Date()
): boolean {
  if (grant.revokedAt) return false
  if (grant.expiresAt && grant.expiresAt <= now) return false
  return true
}

/**
 * `<grantId>.<hmac>`.
 *
 * The cookie carries only the id, never an access decision. Every request
 * re-reads the grant row, so revoking a grant takes effect on the next page
 * load rather than whenever a self-describing token happens to expire.
 */
export function signGrantCookie(grantId: string, secret: string): string {
  const mac = crypto.createHmac('sha256', secret).update(grantId).digest('hex')
  return `${grantId}.${mac}`
}

export function verifyGrantCookie(value: string, secret: string): string | null {
  const index = value.lastIndexOf('.')
  if (index <= 0) return null

  const grantId = value.slice(0, index)
  const mac = value.slice(index + 1)
  const expected = crypto.createHmac('sha256', secret).update(grantId).digest('hex')

  const given = Buffer.from(mac, 'hex')
  const want = Buffer.from(expected, 'hex')
  // Length check first: timingSafeEqual throws on a length mismatch.
  if (given.length !== want.length) return null
  if (!crypto.timingSafeEqual(given, want)) return null

  return grantId
}
```

- [ ] **Step 7: Run test to verify it passes**

Run: `npx jest roadmap-access -i`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260912030000_roadmap_access_grants src/lib/roadmap-access.ts __tests__/roadmap-access.test.ts
git commit -m "Add per-viewer roadmap access grants"
```

---

### Task 3: Admin endpoints to mint and revoke grants

**Files:**
- Create: `src/app/api/admin/roadmap-grants/route.ts`
- Create: `src/app/admin/roadmap-access/page.tsx`
- Modify: `src/app/admin/layout.tsx` (add the nav entry)
- Test: `__tests__/roadmap-grants-route.test.ts`

**Interfaces:**
- Consumes: `generatePassword`, `hashPassword` from Task 2.
- Produces: `GET` (list, never including hashes), `POST { label, expiresAt? }` returning `{ id, password }` **once**, `DELETE { id }` revoking.

- [ ] **Step 1: Write the failing test**

Create `__tests__/roadmap-grants-route.test.ts`:

```ts
import { serialiseGrant } from '@/lib/roadmap-access'

describe('serialiseGrant', () => {
  const grant = {
    id: 'g1',
    label: 'Investor A',
    passwordHash: '$2a$12$abcdefghijklmnopqrstuv',
    issuedByUserId: 'u1',
    createdAt: new Date('2026-09-01'),
    expiresAt: null,
    revokedAt: null,
    lastViewedAt: null,
    viewCount: 0,
  }

  it('never leaks the password hash', () => {
    expect(JSON.stringify(serialiseGrant(grant))).not.toContain('$2a$')
  })

  it('keeps the fields an admin needs', () => {
    const out = serialiseGrant(grant)
    expect(out.label).toBe('Investor A')
    expect(out.viewCount).toBe(0)
    expect(out.revoked).toBe(false)
  })

  it('reports a revoked grant as revoked', () => {
    expect(serialiseGrant({ ...grant, revokedAt: new Date() }).revoked).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest roadmap-grants-route -i`
Expected: FAIL — `serialiseGrant is not a function`

- [ ] **Step 3: Add `serialiseGrant` to `src/lib/roadmap-access.ts`**

```ts
export interface GrantView {
  id: string
  label: string
  createdAt: Date
  expiresAt: Date | null
  revoked: boolean
  lastViewedAt: Date | null
  viewCount: number
}

/** Field allowlist. The hash must never reach a client, so it is not copied. */
export function serialiseGrant(grant: {
  id: string
  label: string
  createdAt: Date
  expiresAt: Date | null
  revokedAt: Date | null
  lastViewedAt: Date | null
  viewCount: number
}): GrantView {
  return {
    id: grant.id,
    label: grant.label,
    createdAt: grant.createdAt,
    expiresAt: grant.expiresAt,
    revoked: grant.revokedAt !== null,
    lastViewedAt: grant.lastViewedAt,
    viewCount: grant.viewCount,
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest roadmap-grants-route -i`
Expected: PASS

- [ ] **Step 5: Write the route**

Create `src/app/api/admin/roadmap-grants/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { generatePassword, hashPassword, serialiseGrant } from '@/lib/roadmap-access'

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']

/** Role is read from the database, never from the JWT alone. */
async function requireAdmin() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
  if (!user || !ADMIN_ROLES.includes(user.role)) return null
  return user
}

export async function GET() {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Not permitted.' }, { status: 403 })

  const grants = await prisma.roadmapAccessGrant.findMany({ orderBy: { createdAt: 'desc' } })
  return NextResponse.json({ grants: grants.map(serialiseGrant) })
}

export async function POST(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Not permitted.' }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const label = typeof body.label === 'string' ? body.label.trim() : ''
  if (!label || label.length > 120)
    return NextResponse.json({ error: 'A label of 1-120 characters is required.' }, { status: 400 })

  const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null
  if (expiresAt && Number.isNaN(expiresAt.getTime()))
    return NextResponse.json({ error: 'expiresAt is not a valid date.' }, { status: 400 })

  const password = generatePassword()
  const grant = await prisma.roadmapAccessGrant.create({
    data: {
      label,
      passwordHash: await hashPassword(password),
      issuedByUserId: admin.id,
      expiresAt,
    },
  })

  // The only time the plaintext exists outside the admin's clipboard.
  return NextResponse.json({ grant: serialiseGrant(grant), password })
}

export async function DELETE(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Not permitted.' }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  if (typeof body.id !== 'string')
    return NextResponse.json({ error: 'id is required.' }, { status: 400 })

  await prisma.roadmapAccessGrant.updateMany({
    where: { id: body.id, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 6: Build the admin page**

Create `src/app/admin/roadmap-access/page.tsx`: a client component listing grants from `GET`, a form posting `{ label, expiresAt }`, and a revoke button calling `DELETE`. When `POST` returns, show the password once in a copyable block with the warning that it will not be shown again. Follow the styling of `src/app/admin/boost-pricing/page.tsx`.

Add to `ADMIN_NAV` in `src/app/admin/layout.tsx`:

```ts
  { href: '/admin/roadmap-access', icon: ShieldCheck, label: 'Roadmap Access' },
```

- [ ] **Step 7: Typecheck**

```bash
npm run typecheck && npx jest roadmap-grants-route -i
```

Expected: no type errors, PASS.

- [ ] **Step 8: Commit**

```bash
git add src/app/api/admin/roadmap-grants src/app/admin/roadmap-access src/app/admin/layout.tsx src/lib/roadmap-access.ts __tests__/roadmap-grants-route.test.ts
git commit -m "Let admins mint and revoke roadmap access grants"
```

---

### Task 4: The roadmap page and its login

**Files:**
- Create: `src/app/roadmap/page.tsx`
- Create: `src/app/roadmap/login/page.tsx`
- Create: `src/app/api/roadmap/unlock/route.ts`
- Create: `src/lib/roadmap-content.ts`
- Test: `__tests__/roadmap-unlock.test.ts`

**Interfaces:**
- Consumes: `grantIsUsable`, `signGrantCookie`, `verifyGrantCookie` from Task 2; `DIVISIONS` from Task 1.
- Produces: `ROADMAP_COOKIE = 'myvow_roadmap'`, `function activeGrantIdFromCookie(cookieValue: string | undefined): string | null`

- [ ] **Step 1: Write the failing test**

Create `__tests__/roadmap-unlock.test.ts`:

```ts
import { ROADMAP_COOKIE, activeGrantIdFromCookie, signGrantCookie } from '@/lib/roadmap-access'

const OLD = process.env.NEXTAUTH_SECRET

beforeAll(() => {
  process.env.NEXTAUTH_SECRET = 'unit-test-secret'
})
afterAll(() => {
  process.env.NEXTAUTH_SECRET = OLD
})

describe('activeGrantIdFromCookie', () => {
  it('names the cookie', () => {
    expect(ROADMAP_COOKIE).toBe('myvow_roadmap')
  })

  it('returns the grant id from a valid cookie', () => {
    const cookie = signGrantCookie('grant-7', 'unit-test-secret')
    expect(activeGrantIdFromCookie(cookie)).toBe('grant-7')
  })

  it('returns null when the cookie is absent', () => {
    expect(activeGrantIdFromCookie(undefined)).toBeNull()
  })

  it('returns null for a forged cookie', () => {
    expect(activeGrantIdFromCookie('grant-7.deadbeef')).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest roadmap-unlock -i`
Expected: FAIL — `ROADMAP_COOKIE is not exported`

- [ ] **Step 3: Add the cookie helpers to `src/lib/roadmap-access.ts`**

```ts
export const ROADMAP_COOKIE = 'myvow_roadmap'

function roadmapSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('NEXTAUTH_SECRET is not set; roadmap access cannot be signed.')
  return secret
}

/** Verified grant id, or null. Says nothing about whether the grant is still usable. */
export function activeGrantIdFromCookie(cookieValue: string | undefined): string | null {
  if (!cookieValue) return null
  return verifyGrantCookie(cookieValue, roadmapSecret())
}

export function issueRoadmapCookie(grantId: string): string {
  return signGrantCookie(grantId, roadmapSecret())
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest roadmap-unlock -i`
Expected: PASS

- [ ] **Step 5: Write the unlock route**

Create `src/app/api/roadmap/unlock/route.ts`:

```ts
import { NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { grantIsUsable, issueRoadmapCookie, ROADMAP_COOKIE } from '@/lib/roadmap-access'

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for') ?? 'unknown'
  const limited = rateLimit({ key: `roadmap:${ip}`, limit: 5, windowMs: 15 * 60_000 })
  if (!limited.success)
    return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 })

  const body = await req.json().catch(() => ({}))
  const password = typeof body.password === 'string' ? body.password : ''
  if (!password) return NextResponse.json({ error: 'Password required.' }, { status: 400 })

  // No identifier is submitted, so every usable grant is a candidate. The list
  // is small (one row per invited viewer) and bcrypt at cost 12 makes the loop
  // the rate limiter's problem rather than a comparison-count oracle.
  const candidates = await prisma.roadmapAccessGrant.findMany({ where: { revokedAt: null } })

  for (const grant of candidates) {
    if (!grantIsUsable(grant)) continue
    if (!(await bcrypt.compare(password, grant.passwordHash))) continue

    await prisma.roadmapAccessGrant.update({
      where: { id: grant.id },
      data: { lastViewedAt: new Date(), viewCount: { increment: 1 } },
    })

    const res = NextResponse.json({ ok: true })
    res.cookies.set(ROADMAP_COOKIE, issueRoadmapCookie(grant.id), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/roadmap',
      maxAge: 12 * 60 * 60,
    })
    return res
  }

  // One message for every failure. Distinguishing "wrong password" from
  // "revoked" would confirm to a stranger that a grant exists.
  return NextResponse.json({ error: 'That password is not valid.' }, { status: 401 })
}
```

- [ ] **Step 6: Write the pages**

`src/app/roadmap/page.tsx` — a server component that reads the cookie, resolves the grant, re-checks `grantIsUsable`, and redirects to `/roadmap/login` when anything fails:

```tsx
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { activeGrantIdFromCookie, grantIsUsable, ROADMAP_COOKIE } from '@/lib/roadmap-access'
import { DIVISIONS } from '@/lib/divisions/registry'
import { MILESTONES } from '@/lib/roadmap-content'

export const dynamic = 'force-dynamic'

export default async function RoadmapPage() {
  const grantId = activeGrantIdFromCookie(cookies().get(ROADMAP_COOKIE)?.value)
  if (!grantId) redirect('/roadmap/login')

  // Re-read every request, so a revoked grant loses access on the next load.
  const grant = await prisma.roadmapAccessGrant.findUnique({ where: { id: grantId } })
  if (!grant || !grantIsUsable(grant)) redirect('/roadmap/login')

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="text-3xl font-semibold">MyVow — Version &amp; Milestone Roadmap</h1>
      <ol className="mt-8 space-y-6">
        {MILESTONES.map((m) => (
          <li key={m.version}>
            <h2 className="font-semibold">
              Version {m.version} — {m.name}
            </h2>
            <ul className="mt-2 list-disc pl-6 text-sm">
              {m.divisionIds.map((id) => (
                <li key={id}>{DIVISIONS.find((d) => d.id === id)?.title ?? id}</li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      <h2 className="mt-12 text-2xl font-semibold">Division architectures</h2>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="text-left">Division</th>
              <th className="text-left">Version</th>
              <th className="text-left">Compliance</th>
              <th className="text-left">Safety priority</th>
              <th className="text-left">Status</th>
            </tr>
          </thead>
          <tbody>
            {DIVISIONS.map((d) => (
              <tr key={d.id}>
                <td>{d.title}</td>
                <td>{d.version}</td>
                <td>{d.compliance.join(', ')}</td>
                <td>{d.safetyPriority}</td>
                <td>{d.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  )
}
```

`src/lib/roadmap-content.ts`:

```ts
export const MILESTONES = [
  { version: '1.0', name: 'Launch', divisionIds: ['marriage_family'] },
  {
    version: '2.0',
    name: 'Milestone 1',
    divisionIds: ['youth_mental_health', 'school_counseling', 'sports_performance'],
  },
  {
    version: '3.0',
    name: 'Milestone 2',
    divisionIds: ['grief_crisis_trauma', 'addiction_recovery', 'military_counseling'],
  },
  {
    version: '4.0',
    name: 'Milestone 3',
    divisionIds: ['biblical_counseling', 'christian_psychology', 'perinatal_support'],
  },
  {
    version: '5.0',
    name: 'Final',
    divisionIds: ['multicultural_localization', 'ethics_advocacy'],
  },
] as const
```

`src/app/roadmap/login/page.tsx` — a client component with one password field posting to `/api/roadmap/unlock`, then `router.push('/roadmap')`. Show the server's error message verbatim; do not add client-side hints about why a password failed.

- [ ] **Step 7: Verify against the running dev server**

Do not start a second server. On the user's running instance:
1. Mint a grant at `/admin/roadmap-access`, copy the password.
2. Open `/roadmap` — expect a redirect to `/roadmap/login`.
3. Enter the password — expect the roadmap.
4. Revoke the grant in the admin page, reload `/roadmap` — expect a redirect back to login.
5. Submit a wrong password six times — expect a 429 on the sixth.

- [ ] **Step 8: Commit**

```bash
git add src/app/roadmap src/app/api/roadmap src/lib/roadmap-content.ts src/lib/roadmap-access.ts __tests__/roadmap-unlock.test.ts
git commit -m "Add the password-protected roadmap page"
```

---

### Task 5: Full-suite green

- [ ] **Step 1: Run everything**

```bash
npm test && npm run typecheck && npm run lint && npm run db:check
```

Expected: all green, no drift.

- [ ] **Step 2: Commit any fixes**

```bash
git add -A
git commit -m "Green the suite after the roadmap and registry changes"
```
