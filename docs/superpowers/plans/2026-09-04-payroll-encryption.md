# Payroll Encryption Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the staff/payroll module genuinely encrypt bank/tax/deduction fields under the versioned envelope DEK, keep them server-side, and restrict the write routes to admins.

**Architecture:** Three `String` columns become versioned `Bytes`. A `sealJson`/`openJson` helper wraps the existing `encryptToBytes`/`decryptFromBytes` with JSON. The staff and payroll POST routes seal on write and gain the ADMIN guard their GET siblings already have; the GET routes omit the encrypted fields. The dead `payroll-service.ts` is refactored onto the helper.

**Tech Stack:** TypeScript, Next.js 15 App Router route handlers, Prisma 5 (`Bytes`/`BYTEA`), the envelope encryption layer (`@/lib/encryption`), Jest.

## Global Constraints

- Encrypted fields (`Staff.taxInfo`, `Staff.bankAccount`, `PayrollRecord.deductions`) are sealed on write, **never** returned to any client, and written only by an `ADMIN`/`SUPER_ADMIN`.
- Sealing goes through `sealJson`/`openJson` only — no route hand-rolls `encryptToBytes(JSON.stringify(...))`.
- **Do not run `prisma migrate dev`** — it fails non-interactively here. Create the migration folder by hand and apply with `prisma migrate deploy`, then `prisma generate`.
- No `keyVersion` column is added to `Staff`/`PayrollRecord` — sealed bytes are self-describing.
- New modules import the shared singleton `import { prisma } from '@/lib/prisma'`, never `new PrismaClient()`.
- Row crypto throws before `initEncryption()`; tests inherit the DEK from `jest.setup.ts`.
- Integration tests use `myvow_test`, node environment, and the serial jest already configured (`maxWorkers: 1`). Run `npm run test:db:reset` before the full suite.
- Docker `myvow-pg` is on host port 5433; start Docker Desktop if down.
- Commit after every task. Start on a new branch `payroll-encryption`.

---

### Task 1: The `sealJson`/`openJson` helper

**Files:**
- Create: `src/lib/payroll/crypto.ts`
- Create: `__tests__/payroll-crypto.test.ts`

**Interfaces:**
- Consumes: `encryptToBytes`, `decryptFromBytes` from `@/lib/encryption`.
- Produces: `sealJson(value: unknown): Buffer`, `openJson<T>(sealed: Buffer): T`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/payroll-crypto.test.ts`:

```ts
import { sealJson, openJson } from '@/lib/payroll/crypto'

describe('payroll crypto', () => {
  it('round-trips an object through the DEK', () => {
    const value = { federalRate: 0.22, retirementContribution: 500 }
    const sealed = sealJson(value)
    expect(Buffer.isBuffer(sealed)).toBe(true)
    expect(openJson(sealed)).toEqual(value)
  })

  it('produces ciphertext, not the plaintext bytes', () => {
    const sealed = sealJson({ account: '1234567890' })
    // The account digits must not survive in the sealed buffer.
    expect(sealed.toString('utf8')).not.toContain('1234567890')
  })

  it('round-trips a bare string value', () => {
    const sealed = sealJson('routing:0110000')
    expect(openJson<string>(sealed)).toBe('routing:0110000')
  })

  it('throws on a tampered buffer (GCM tag)', () => {
    const sealed = sealJson({ a: 1 })
    sealed[sealed.length - 1] ^= 0xff
    expect(() => openJson(sealed)).toThrow()
  })
})
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx jest __tests__/payroll-crypto.test.ts`
Expected: FAIL — `Cannot find module '@/lib/payroll/crypto'`

- [ ] **Step 3: Write the helper**

Create `src/lib/payroll/crypto.ts`:

```ts
import { encryptToBytes, decryptFromBytes } from '@/lib/encryption'

/**
 * Payroll PII is JSON (tax tables, a bank-account string, a deductions map),
 * so it needs a JSON layer over the byte crypto. Stating that once here keeps
 * every route from hand-rolling encryptToBytes(JSON.stringify(...)) and getting
 * the parse side subtly wrong.
 *
 * Both functions ride the envelope DEK, so a future KEK/DEK rotation re-seals
 * payroll along with the rest of the platform's PHI. They throw before
 * initEncryption() has run, so callers inherit the boot gate.
 */

/** Seals a JSON-serialisable value under the active DEK. */
export function sealJson(value: unknown): Buffer {
  return encryptToBytes(JSON.stringify(value))
}

/** Opens a buffer produced by sealJson. Throws if the tag does not verify. */
export function openJson<T>(sealed: Buffer): T {
  return JSON.parse(decryptFromBytes(sealed)) as T
}
```

- [ ] **Step 4: Run the test to confirm it passes**

Run: `npx jest __tests__/payroll-crypto.test.ts`
Expected: PASS, 4 tests

- [ ] **Step 5: Commit**

```bash
git add src/lib/payroll/crypto.ts __tests__/payroll-crypto.test.ts
git commit -m "Add the payroll sealJson/openJson helper

JSON over the versioned byte crypto, stated once, so payroll rides the
envelope DEK and a future key rotation covers it automatically.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 2: Schema migration and the wired routes

Bundled deliberately. Changing the three columns to `Bytes` regenerates the Prisma client types, which immediately breaks `payroll-service.ts` (`encryptData(deductions)` returns a string into a `Bytes` field) and the payroll route (a raw object into a `Bytes` field). Split across commits, `npm run typecheck` fails in between. So the migration, both routes, and the service refactor land together.

**Files:**
- Modify: `prisma/schema.prisma` (three column types)
- Create: `prisma/migrations/20260911000000_payroll_encrypted_bytes/migration.sql`
- Modify: `src/app/api/staff/route.ts`
- Modify: `src/app/api/payroll/route.ts`
- Modify: `src/lib/payroll/payroll-service.ts`

**Interfaces:**
- Consumes: `sealJson`, `openJson` (Task 1).
- Produces: `Staff.taxInfo: Bytes?`, `Staff.bankAccount: Bytes?`, `PayrollRecord.deductions: Bytes`. Both POST routes require ADMIN. GET routes omit the encrypted fields.

- [ ] **Step 1: Change the schema**

In `prisma/schema.prisma`, `model Staff`:

```
  bankAccount      Bytes?
  taxInfo          Bytes?
```

(Drop the `// encrypted` comment on `bankAccount`; both are now obviously encrypted by type.) In `model PayrollRecord`, change:

```
  deductions    Bytes
```

Leave `emergencyContact String?` unchanged.

- [ ] **Step 2: Create the migration by hand and apply it**

The columns are empty (census: zero rows), so drop-and-re-add is the clean type change. Create `prisma/migrations/20260911000000_payroll_encrypted_bytes/migration.sql`:

```sql
-- Staff and PayrollRecord PII move from legacy String (iv:tag:data) to the
-- versioned Bytes envelope format. The columns are empty, so drop-and-re-add
-- is the simplest correct type change.
ALTER TABLE "staff" DROP COLUMN "bankAccount";
ALTER TABLE "staff" ADD COLUMN "bankAccount" BYTEA;

ALTER TABLE "staff" DROP COLUMN "taxInfo";
ALTER TABLE "staff" ADD COLUMN "taxInfo" BYTEA;

ALTER TABLE "payroll" DROP COLUMN "deductions";
ALTER TABLE "payroll" ADD COLUMN "deductions" BYTEA NOT NULL;
```

Apply to the dev database and regenerate the client:

Run: `npx prisma migrate deploy && npx prisma generate`
Expected: "1 migration ... applied" and the client regenerates. If `migrate deploy` reports the migration as already applied or errors on drift, run `npm run db:check` to see the drift and reconcile — do NOT run `migrate dev`.

- [ ] **Step 3: Wire `POST /api/staff` (authz + seal), omit fields from `GET`**

In `src/app/api/staff/route.ts`, add the import:

```ts
import { sealJson } from '@/lib/payroll/crypto'
```

Replace the `GET` handler's `findMany` so it selects explicit fields and never ships the encrypted columns:

```ts
  const staff = await prisma.staff.findMany({
    select: {
      id: true,
      userId: true,
      employeeId: true,
      department: true,
      position: true,
      hireDate: true,
      salary: true,
      paymentSchedule: true,
      status: true,
      user: { select: { firstName: true, lastName: true, email: true, avatar: true } },
      payrollRecords: {
        orderBy: { periodEnd: 'desc' },
        take: 1,
        select: { id: true, periodStart: true, periodEnd: true, grossSalary: true, netSalary: true, status: true, paymentDate: true },
      },
    },
    orderBy: { user: { firstName: 'asc' } },
  })
```

(If any selected field name does not exist on the model, check `schema.prisma` and use the real names — do not re-add `taxInfo`/`bankAccount`/`deductions`.)

In the `POST` handler, add the ADMIN guard right after the session check:

```ts
  const user = session.user as any
  if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
```

Destructure the two new optional fields and seal them on create:

```ts
  const { userId, employeeId, department, position, hireDate, salary, paymentSchedule, taxInfo, bankAccount } = body
```

In `prisma.staff.create`'s `data`, add:

```ts
      taxInfo: taxInfo != null ? sealJson(taxInfo) : null,
      bankAccount: bankAccount != null ? sealJson(bankAccount) : null,
```

- [ ] **Step 4: Wire `POST /api/payroll` (authz + seal), omit `deductions` from `GET`**

In `src/app/api/payroll/route.ts`, add:

```ts
import { sealJson } from '@/lib/payroll/crypto'
```

In `GET`, give `findMany` an explicit `select`/shape that omits `deductions`:

```ts
  const records = await prisma.payrollRecord.findMany({
    where,
    select: {
      id: true,
      staffId: true,
      periodStart: true,
      periodEnd: true,
      grossSalary: true,
      netSalary: true,
      paymentDate: true,
      paymentMethod: true,
      status: true,
      approvedBy: true,
      notes: true,
      staff: { select: { user: { select: { firstName: true, lastName: true, email: true } } } },
    },
    orderBy: { periodStart: 'desc' },
  })
```

In `POST`, add the ADMIN guard after the session check (same block as Step 3), and change the create so `deductions` is sealed:

```ts
      deductions: sealJson(deductions ?? {}),
```

- [ ] **Step 5: Refactor the dead `payroll-service.ts` onto the helper**

In `src/lib/payroll/payroll-service.ts`, replace the import:

```ts
import { sealJson, openJson } from '@/lib/payroll/crypto'
```

(remove the `import { encryptData, decryptData } from '@/lib/encryption'` line.)

Change the three crypto call sites so they use the byte helper and the now-`Buffer` columns:

- `taxInfo: staff.taxInfo ? decryptData(String(staff.taxInfo)) : null,` becomes
  `taxInfo: staff.taxInfo ? openJson(staff.taxInfo) : null,`
- `deductions: encryptData(deductions),` becomes
  `deductions: sealJson(deductions),`
- `account: decryptData(String(staff.bankAccount ?? '')),` becomes
  `account: staff.bankAccount ? openJson<string>(staff.bankAccount) : '',`

No other logic changes. This module stays unused; the refactor just stops it being wrong.

- [ ] **Step 6: Typecheck and the full suite**

Run: `npm run typecheck`
Expected: clean. A `Bytes`/`string` mismatch here means a create still passes a string or object into a `Bytes` column — fix that call site.

Run: `npm run test:db:reset && npx jest`
Expected: whole suite green (jest is serial via `maxWorkers: 1`).

- [ ] **Step 7: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260911000000_payroll_encrypted_bytes src/app/api/staff/route.ts src/app/api/payroll/route.ts src/lib/payroll/payroll-service.ts
git commit -m "Encrypt payroll PII under the versioned byte path and lock the write routes

Staff.taxInfo/bankAccount and PayrollRecord.deductions move from legacy
String to versioned Bytes; the staff and payroll POST routes now seal on
write via sealJson and require ADMIN (they previously accepted any
authenticated user); the GET routes omit the encrypted fields so bank/tax
data never reaches a client. The dead payroll-service is refactored onto
the same helper.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 3: Route integration tests

Proves the two behaviours that matter and had no coverage: the write routes reject non-admins, and they store ciphertext rather than plaintext.

**Files:**
- Create: `__tests__/payroll-routes.integration.test.ts`

**Interfaces:**
- Consumes: the `POST`/`GET` handlers from the two routes, `openJson` (Task 1), the `myvow_test` database.

- [ ] **Step 1: Write the integration test**

Create `__tests__/payroll-routes.integration.test.ts`:

```ts
/**
 * @jest-environment node
 */

/**
 * The staff/payroll write routes: admin-only, and they store ciphertext.
 *
 * Set up the database once with:  npm run test:db:reset
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

// Controls what getServerSession returns for each test.
let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST: staffPost, GET: staffGet } = require('@/app/api/staff/route')
const { POST: payrollPost } = require('@/app/api/payroll/route')
const { openJson } = require('@/lib/payroll/crypto')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function req(body: unknown, url = 'http://localhost/api') {
  return new Request(url, { method: 'POST', body: JSON.stringify(body) }) as any
}

async function makeUser(role: string) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `payroll-${suffix}@test.invalid`, firstName: 'Pay', lastName: 'Roll', role },
    select: { id: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => { currentSession = null })

describe('POST /api/staff', () => {
  it('rejects a non-admin with 403', async () => {
    currentSession = { user: { id: 'x', role: 'COACH' } }
    const res = await staffPost(req({ userId: 'u', employeeId: 'E1', department: 'D', position: 'P', salary: 1000 }))
    expect(res.status).toBe(403)
  })

  it('as an admin, seals taxInfo and bankAccount as ciphertext', async () => {
    const staffUser = await makeUser('STAFF')
    const admin = await makeUser('ADMIN')
    currentSession = { user: { id: admin.id, role: 'ADMIN' } }

    const res = await staffPost(
      req({
        userId: staffUser.id,
        employeeId: `E-${Date.now()}`,
        department: 'Ops',
        position: 'Analyst',
        salary: 5000,
        taxInfo: { federalRate: 0.22 },
        bankAccount: 'acct-000111',
      })
    )
    expect(res.status).toBe(201)

    const row = await prisma.staff.findFirst({
      where: { userId: staffUser.id },
      select: { taxInfo: true, bankAccount: true },
    })
    expect(Buffer.isBuffer(row.taxInfo)).toBe(true)
    // Ciphertext, not the plaintext.
    expect(row.taxInfo.toString('utf8')).not.toContain('federalRate')
    expect(openJson(row.taxInfo)).toEqual({ federalRate: 0.22 })
    expect(openJson<string>(row.bankAccount)).toBe('acct-000111')
  })

  it('GET returns no encrypted fields to the client', async () => {
    const admin = await makeUser('ADMIN')
    currentSession = { user: { id: admin.id, role: 'ADMIN' } }
    const res = await staffGet(new Request('http://localhost/api/staff') as any)
    const body = await res.json()
    for (const s of body.staff) {
      expect(s).not.toHaveProperty('taxInfo')
      expect(s).not.toHaveProperty('bankAccount')
    }
  })
})

describe('POST /api/payroll', () => {
  it('rejects a non-admin with 403', async () => {
    currentSession = { user: { id: 'x', role: 'COACH' } }
    const res = await payrollPost(
      req({ staffId: 's', periodStart: '2026-01-01', periodEnd: '2026-01-31', grossSalary: 5000, netSalary: 4000 })
    )
    expect(res.status).toBe(403)
  })

  it('as an admin, seals deductions as ciphertext', async () => {
    const staffUser = await makeUser('STAFF')
    const admin = await makeUser('ADMIN')
    currentSession = { user: { id: admin.id, role: 'ADMIN' } }
    const staff = await prisma.staff.create({
      data: { userId: staffUser.id, employeeId: `E-${Date.now()}-p`, department: 'Ops', position: 'A', salary: 5000 },
      select: { id: true },
    })

    const res = await payrollPost(
      req({
        staffId: staff.id,
        periodStart: '2026-01-01',
        periodEnd: '2026-01-31',
        grossSalary: 5000,
        netSalary: 4000,
        deductions: { tax: 800, insurance: 200 },
      })
    )
    expect(res.status).toBe(201)

    const row = await prisma.payrollRecord.findFirst({
      where: { staffId: staff.id },
      select: { deductions: true },
    })
    expect(Buffer.isBuffer(row.deductions)).toBe(true)
    expect(openJson(row.deductions)).toEqual({ tax: 800, insurance: 200 })
  })
})
```

Note: if `req(...)`/`Request` needs the undici polyfill, it is already provided by `jest.setup.ts`. If `staffPost` reads fields off `body` this test does not send (e.g. `hireDate`), that is fine — they are optional. The `Role` enum is SUPER_ADMIN, ADMIN, STAFF, COACH, VOLUNTEER, MEMBER, GUEST; the test uses COACH as a non-admin role.

- [ ] **Step 2: Run the integration test**

Run: `npm run test:db:reset && npx jest __tests__/payroll-routes.integration.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 3: Commit**

```bash
git add __tests__/payroll-routes.integration.test.ts
git commit -m "Test payroll route authorization and encryption-on-write

Non-admin POSTs are 403; an admin POST stores taxInfo/bankAccount/
deductions as ciphertext Bytes that decrypt back to the input; GET ships
none of the encrypted fields.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 4: Full-suite verification

**Files:** none modified.

- [ ] **Step 1: Typecheck and the whole suite**

Run: `npm run typecheck && npm run test:db:reset && npx jest`
Expected: clean typecheck; whole suite green including the two new payroll suites.

- [ ] **Step 2: Confirm no plaintext write path remains**

Run: `grep -rn "encryptData\|decryptData" src/lib/payroll src/app/api/staff src/app/api/payroll`
Expected: no matches — payroll no longer uses the legacy string crypto.

Run: `grep -rn "deductions ?? {}" src/app/api/payroll/route.ts`
Expected: no match — the raw-object write is gone.

- [ ] **Step 3: Confirm the migration is applied and columns are BYTEA**

Run: `npm run db:check`
Expected: no drift between `schema.prisma` and the database.

- [ ] **Step 4: Commit any final adjustments**

```bash
git add -A
git commit -m "Verify payroll encryption end to end"
```

---

## What this plan does not do

Whether payroll computes deductions from `taxInfo` or accepts them from the admin (a product decision); a staff-facing pay-slip view; changes to `calculations.ts`; and encrypting `emergencyContact`. All out of scope per the spec.
