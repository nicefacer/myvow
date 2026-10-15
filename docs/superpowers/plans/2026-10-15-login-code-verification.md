# Login Code Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the passkey second factor with a hashed, single-use,
purpose-scoped six-digit code sent to the member's own email, and remove every
trace of WebAuthn from the main and coach stacks.

**Architecture:** A new `AuthCode` table holds codes hashed with an HMAC under
a server-side pepper; the plaintext exists only in the outbound message and the
redeeming request. `User.passkeyVerifiedAt` splits into `loginVerifiedAt` (the
middleware portal gate, also satisfiable by a trusted-device cookie) and
`stepUpVerifiedAt` (the safety gates, satisfiable only by a fresh code). The
JWT callback's existing `verifiedAt >= loginAt` database check is kept verbatim,
so a browser still cannot assert its own verification.

**Tech Stack:** Next.js App Router, NextAuth (JWT strategy), Prisma +
PostgreSQL, nodemailer, Jest + React Testing Library, Tailwind.

**Spec:** `docs/superpowers/specs/2026-10-15-login-code-verification-design.md`

## Global Constraints

- **Plain ASCII only** in every file. Non-ASCII characters are silently
  transliterated in this repository; write escapes (`&rsquo;`, `--`) and
  verify by codepoint count, never by eye.
- **Test command is `npm test`**, with no flags. `jest.config.js` sets
  `maxWorkers: 1` for the shared test database and `roots` to exclude
  `.claude/worktrees`. Do **not** pass `--runInBand`: it moves suites into
  Jest's own process where `workerIdleMemoryLimit` does nothing, and the run
  dies on heap.
- **The suite is not green at baseline** (roughly 19-32 flaky suites of ~340).
  Before attributing any failure to this work, `git stash` and re-run the same
  suite to get its baseline.
- **Migrations:** `prisma migrate diff --from-migrations ... --to-schema-datamodel`
  then `prisma migrate deploy`. Never `--from-schema-datasource`. Strip the
  pgvector `DROP INDEX` line the diff always emits. Classify every new model in
  `src/lib/residency/classification.ts`.
- **Never read User PII directly.** `firstName`, `lastName`, `phone` and
  `address` come from `getIdentity()` in `src/lib/identity.ts` only. A direct
  `prisma.user.select({ phone: true })` outside that module is a regression.
- **No code plaintext anywhere but the message and the redeeming request.** Not
  in a log line, a response body, a URL, a query string, an error message, or a
  model prompt.
- **Commit messages** end with `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
  Work lands on local `main`; do not open a PR and do not push.

## Review Focus

Five things the spec implies, that no task's happy path exercises, and that
would bite a real member. Each has a test added to the task that owns the code.

1. **A pasted code carries formatting.** Members paste `123 456` or `123-456`
   out of an email. A strict equality check refuses a correct code and tells
   them it is wrong. (Task 1)
2. **SMTP is down or unconfigured.** `sendEmail` in `src/lib/email.ts` returns
   early when `SMTP_HOST` is unset. The code row would be written and the member
   left watching a five-minute countdown for a message that was never sent.
   The request must fail loudly instead. (Task 4)
3. **Two tabs, two code requests.** Issuing a code invalidates the previous one,
   so the member who typed the first code is told it does not match while
   holding a code we really did send. The message must distinguish superseded
   from wrong. (Task 3)
4. **A trusted-device cookie presented by a different account.** Signing in as
   B on a browser trusted for A must not satisfy B's login factor. The lookup
   must be scoped by `userId`, not by token alone. (Task 5)
5. **A deactivated or locked account.** `isActive: false` must not be issued a
   code at all, and a code issued before deactivation must not redeem. (Task 3)

---

## File Structure

**Created:**

- `src/lib/auth-code.ts` -- pure code primitives: generate, normalise, hash,
  compare, constants. No database, no I/O.
- `src/lib/auth-code-store.ts` -- the database side: issue a code, verify a
  code, stamp the right timestamp.
- `src/lib/auth-code-delivery.ts` -- composes and sends the message; owns the
  SMS seam.
- `src/lib/trusted-device.ts` -- mint, check, rotate and revoke device trust,
  and the cookie's name and attributes.
- `src/app/api/auth/code/request/route.ts`
- `src/app/api/auth/code/verify/route.ts`
- `src/app/api/auth/device/check/route.ts`
- `src/components/auth/CodeGate.tsx` -- the six-digit entry UI.
- `src/app/auth/verify/page.tsx` -- the page that mounts it.
- `__tests__/auth-code.test.ts`
- `__tests__/auth-code-store.integration.test.ts`
- `__tests__/auth-code-delivery.test.ts`
- `__tests__/trusted-device.integration.test.ts`
- `__tests__/code-gate-render.test.tsx`
- `__tests__/auth-agent-boundary.test.ts`

**Modified:**

- `prisma/schema.prisma` -- two new models, the `User` field split, four drops.
- `src/lib/residency/classification.ts` -- classify the new models, drop
  `PasskeyCredential`.
- `src/lib/auth.ts` -- drop the `passkey` provider; rename the token claim.
- `src/middleware.ts:389` -- the gate reads `loginVerified`; `/auth/verify`
  becomes exempt.
- `src/app/api/auth/me/route.ts` -- drop `hasPasskey`, report `loginVerified`.
- `src/components/auth/LoginForm.tsx` -- drop the passkey button, push to
  `/auth/verify`, wire the dormant "Remember me" checkbox to device trust.
- `src/lib/reentry.ts`, `src/lib/panic.ts`, `src/lib/closed-conversation.ts`,
  `src/lib/account-deletion.ts`, `src/lib/disclosure-text.ts` -- rename through
  and recopy.
- `src/app/(main)/chatrestore/chat/page.tsx`,
  `src/app/api/chatrestore/unlock/route.ts`,
  `src/app/api/auth/reset-password/route.ts`,
  `src/app/admin/on-demand-pastors/page.tsx` -- rename through.
- `src/components/chatrestore/CrisisLock.tsx`,
  `src/components/chatrestore/plan-view.tsx` -- recopy.
- `package.json` -- remove both `@simplewebauthn` packages.
- `scripts/seed-coach.ts` -- drop passkey seeding.

**Deleted:**

- `src/lib/webauthn.ts`
- `src/components/auth/PasskeyGate.tsx`
- `src/app/auth/passkey/page.tsx`
- `src/app/api/auth/passkey/generate-options/route.ts`
- `src/app/api/auth/passkey/generate-auth-options/route.ts`
- `src/app/api/auth/passkey/verify-registration/route.ts`
- `src/app/api/auth/passkey/step-up/generate-options/route.ts`
- `src/app/api/auth/passkey/step-up/verify/route.ts`

---

## Task 1: Code primitives

Pure functions, no database and no I/O, so they are cheap to test exhaustively
and everything later in the plan can rely on them.

**Files:**
- Create: `src/lib/auth-code.ts`
- Test: `__tests__/auth-code.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `CODE_LENGTH: 6`
  - `CODE_TTL_MS: number` (300000)
  - `MAX_ATTEMPTS: 5`
  - `RESEND_AFTER_MS: number` (60000)
  - `generateCode(): string` -- six ASCII digits, zero-padded
  - `normaliseCode(raw: string): string` -- digits only, at most `CODE_LENGTH`
  - `hashCode(code: string): string` -- hex HMAC-SHA256 under the pepper
  - `codeMatches(raw: string, storedHash: string): boolean` -- constant time

- [ ] **Step 1: Write the failing test**

Create `__tests__/auth-code.test.ts`:

```ts
import {
  CODE_LENGTH,
  CODE_TTL_MS,
  MAX_ATTEMPTS,
  generateCode,
  normaliseCode,
  hashCode,
  codeMatches,
} from '@/lib/auth-code'

describe('generateCode', () => {
  it('returns six ASCII digits', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateCode()).toMatch(/^[0-9]{6}$/)
    }
  })

  // A modulo-biased or Math.random generator would never produce a leading
  // zero band, so this pins uniformity across the whole space rather than
  // merely "looks random".
  it('can produce codes in the lowest and highest decades', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 5000; i++) seen.add(generateCode()[0])
    expect(seen.size).toBeGreaterThan(5)
  })

  it('does not repeat itself in a short run', () => {
    const codes = new Set(Array.from({ length: 500 }, generateCode))
    expect(codes.size).toBeGreaterThan(400)
  })
})

// Review Focus 1: members paste the code out of an email, formatting and all.
describe('normaliseCode', () => {
  it.each([
    ['123456', '123456'],
    ['123 456', '123456'],
    ['123-456', '123456'],
    ['  123456  ', '123456'],
    ['12 34 56', '123456'],
  ])('reads %p as %p', (raw, expected) => {
    expect(normaliseCode(raw)).toBe(expected)
  })

  it('drops letters rather than trusting them', () => {
    expect(normaliseCode('1a2b3c4d5e6f')).toBe('123456')
  })

  it('truncates past the code length, so a long paste cannot smuggle a second code', () => {
    expect(normaliseCode('123456789')).toBe('123456')
  })

  it('returns empty for input with no digits at all', () => {
    expect(normaliseCode('not a code')).toBe('')
  })
})

describe('hashCode', () => {
  it('is deterministic', () => {
    expect(hashCode('123456')).toBe(hashCode('123456'))
  })

  it('differs between codes', () => {
    expect(hashCode('123456')).not.toBe(hashCode('123457'))
  })

  it('never contains the plaintext', () => {
    expect(hashCode('123456')).not.toContain('123456')
  })

  it('is a hex digest, so it is safe in a text column', () => {
    expect(hashCode('123456')).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('codeMatches', () => {
  it('accepts the right code', () => {
    expect(codeMatches('123456', hashCode('123456'))).toBe(true)
  })

  it('accepts a formatted paste of the right code', () => {
    expect(codeMatches('123 456', hashCode('123456'))).toBe(true)
  })

  it('refuses the wrong code', () => {
    expect(codeMatches('123457', hashCode('123456'))).toBe(false)
  })

  it('refuses empty input', () => {
    expect(codeMatches('', hashCode('123456'))).toBe(false)
  })

  // A malformed or truncated stored hash must refuse, not throw: a throw in
  // the verify route would answer 500 and tell an attacker the row exists.
  it('refuses a malformed stored hash without throwing', () => {
    expect(codeMatches('123456', 'not-a-hash')).toBe(false)
    expect(codeMatches('123456', '')).toBe(false)
  })
})

describe('constants', () => {
  it('pins the values the UI and the spec both depend on', () => {
    expect(CODE_LENGTH).toBe(6)
    expect(CODE_TTL_MS).toBe(5 * 60 * 1000)
    expect(MAX_ATTEMPTS).toBe(5)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/auth-code.test.ts`
Expected: FAIL -- "Cannot find module '@/lib/auth-code'".

- [ ] **Step 3: Write the implementation**

Create `src/lib/auth-code.ts`:

```ts
/**
 * The six-digit verification code: how one is made, read, hashed and checked.
 *
 * Pure functions only. No database, no mail, no request -- so the rules that
 * decide whether a code is correct can be tested exhaustively, and the store
 * and the routes above have nothing to reimplement.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { createHmac, randomInt, timingSafeEqual } from 'crypto'

/** Digits in a code. Six is the shape every mail client renders readably. */
export const CODE_LENGTH = 6

/** How long a code stays redeemable. */
export const CODE_TTL_MS = 5 * 60 * 1000

/**
 * Guesses allowed against one code before it is burned.
 *
 * Five against a six-digit code is a 1-in-200,000 chance of a hit, and it is
 * enough tries for a member who fat-fingers a digit twice.
 */
export const MAX_ATTEMPTS = 5

/** How long the entry page waits before offering to resend. */
export const RESEND_AFTER_MS = 60 * 1000

/**
 * The HMAC key under which codes are hashed.
 *
 * A pepper rather than a work factor, because the space is only 10^6: bcrypt
 * at any sane cost is still brute-forceable over a million candidates, while a
 * secret the database does not contain makes the stored hash useless on its
 * own. It lives in the environment, never in a row.
 *
 * AUTH_CODE_PEPPER is the documented variable. NEXTAUTH_SECRET is accepted so
 * development and the test database work with no extra configuration; in
 * production a missing pepper throws rather than silently hashing under a
 * guessable key.
 */
function pepper(): string {
  const configured = process.env.AUTH_CODE_PEPPER?.trim() || process.env.NEXTAUTH_SECRET?.trim()
  if (configured) return configured
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_CODE_PEPPER (or NEXTAUTH_SECRET) must be set to hash verification codes')
  }
  return 'development-only-auth-code-pepper'
}

/**
 * A fresh code.
 *
 * `randomInt` over the whole range and then padded, rather than six draws or a
 * modulo of a wider number: both of those skew the distribution, and a skewed
 * code space is a smaller one.
 */
export function generateCode(): string {
  return String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0')
}

/**
 * What the member actually typed or pasted, reduced to a code.
 *
 * Mail clients and the members reading them introduce spaces and hyphens, and
 * a correct code refused for its punctuation reads as a broken product. Only
 * digits survive, and only the first CODE_LENGTH of them, so a long paste
 * cannot carry a second code behind the first.
 */
export function normaliseCode(raw: string): string {
  return (raw ?? '').replace(/[^0-9]/g, '').slice(0, CODE_LENGTH)
}

/** The stored form of a code: a hex HMAC-SHA256 under the pepper. */
export function hashCode(code: string): string {
  return createHmac('sha256', pepper()).update(code).digest('hex')
}

/**
 * Whether raw input redeems a stored hash.
 *
 * Compared with timingSafeEqual over the digests, so the response time does
 * not leak how many leading digits were right. Both buffers are the same
 * length by construction (a hex SHA-256 digest), and a stored hash that is not
 * one refuses rather than throwing -- a throw here would answer 500 from the
 * verify route and so confirm that a row exists.
 */
export function codeMatches(raw: string, storedHash: string): boolean {
  const code = normaliseCode(raw)
  if (code.length !== CODE_LENGTH) return false

  const expected = Buffer.from(hashCode(code), 'hex')
  let actual: Buffer
  try {
    actual = Buffer.from(storedHash, 'hex')
  } catch {
    return false
  }
  if (actual.length !== expected.length) return false

  return timingSafeEqual(expected, actual)
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest __tests__/auth-code.test.ts`
Expected: PASS, all cases.

- [ ] **Step 5: Verify the file is plain ASCII**

Run:
```bash
python -c "import io;s=io.open('src/lib/auth-code.ts',encoding='utf-8').read();print('non-ascii:',sum(1 for c in s if ord(c)>127))"
```
Expected: `non-ascii: 0`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/auth-code.ts __tests__/auth-code.test.ts
git commit -m "feat(auth): the verification code's own rules

Pure functions, so what makes a code correct can be tested exhaustively
and nothing above has to reimplement it. Hashed under an environment
pepper rather than a work factor: the space is only 10^6, so a secret the
database does not hold is what makes a stolen row useless, and bcrypt at
any sane cost would not be.

A pasted code keeps its spaces and hyphens, so normalisation reads digits
only -- a correct code refused for its punctuation reads as a broken
product.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 2: Schema, the timestamp split, and the passkey drop

One task because the migration must express all of it at once: a rename and a
drop in separate migrations would leave a window where `loginVerifiedAt` exists
and nothing writes it.

**Files:**
- Modify: `prisma/schema.prisma`
- Modify: `src/lib/residency/classification.ts:31`
- Create: `prisma/migrations/<timestamp>_auth_codes_and_trusted_devices/migration.sql`
- Test: `__tests__/residency-classification.test.ts` (extend if present; the
  existing suite already asserts every model is classified)

**Interfaces:**
- Consumes: nothing.
- Produces: the Prisma client types `AuthCode`, `TrustedDevice`,
  `AuthCodePurpose` (`'LOGIN' | 'STEP_UP'`), and on `User` the fields
  `loginVerifiedAt: Date | null` and `stepUpVerifiedAt: Date | null`.

- [ ] **Step 1: Edit the schema -- add the two models**

In `prisma/schema.prisma`, replace the `PasskeyCredential` block (currently at
the `=== PASSKEY / WEBAUTHN CREDENTIALS FOR MAIN USER MODEL ===` banner, around
line 1886) with:

```prisma
// === VERIFICATION CODES AND TRUSTED DEVICES ===
// The second factor. A code is hashed under an environment pepper before it is
// stored (see src/lib/auth-code.ts), so a stolen dump yields nothing
// redeemable; only the hash of a trusted-device cookie is kept, so a database
// reader cannot mint one either.

enum AuthCodePurpose {
  /// Opens a dashboard. May also be satisfied by a trusted device.
  LOGIN
  /// Reopens counseling a panic or a safety lock closed. Never a device.
  STEP_UP
}

model AuthCode {
  id         String          @id @default(cuid())
  userId     String
  user       User            @relation(fields: [userId], references: [id], onDelete: Cascade)
  purpose    AuthCodePurpose
  codeHash   String
  /// Which channels it actually went out on, comma separated, for support
  /// questions. Never the code and never the address.
  channels   String
  expiresAt  DateTime
  attempts   Int             @default(0)
  consumedAt DateTime?
  createdAt  DateTime        @default(now())

  @@index([userId, purpose, createdAt])
  @@index([expiresAt])
  @@map("auth_codes")
}

model TrustedDevice {
  id         String    @id @default(cuid())
  userId     String
  user       User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  /// SHA-256 of the cookie's token. Unique so a rotation collision fails
  /// loudly rather than silently sharing trust between two browsers.
  tokenHash  String    @unique
  /// Coarse label for the member's own device list: "Chrome on Windows".
  label      String?
  lastSeenAt DateTime  @default(now())
  expiresAt  DateTime
  revokedAt  DateTime?
  createdAt  DateTime  @default(now())

  @@index([userId])
  @@map("trusted_devices")
}
```

- [ ] **Step 2: Edit the schema -- split the timestamp on `User`**

Replace these lines on `model User` (around lines 59-65):

```prisma
  // Passkey step-up: set by the passkey verify route once the second factor
  // has been satisfied. The JWT callback compares this against the session's
  // login time, so the client can never assert verification on its own.
  passkeyVerifiedAt DateTime?
  // In-flight WebAuthn challenge. Kept separate from `resetToken` so a
  // password-reset flow and a passkey ceremony can never clobber each other.
  webauthnChallenge String?
```

with:

```prisma
  // The second factor, in two parts, because one timestamp cannot do both
  // jobs. The JWT callback compares these against the session's login time,
  // so the client can never assert verification on its own.
  //
  // loginVerifiedAt opens a dashboard and may be satisfied by a recognised
  // trusted device. stepUpVerifiedAt reopens counseling that a panic or a
  // safety lock closed, and is satisfied only by a fresh code -- never by a
  // device, or fleeing a screen would cost the member nothing on the browser
  // they fled it on.
  loginVerifiedAt   DateTime?
  stepUpVerifiedAt  DateTime?
```

- [ ] **Step 3: Edit the schema -- drop the coach passkey state**

On `model CoachUser` (around lines 1675-1678) replace:

```prisma
  // WebAuthn / passkey state
  passkeyEnabled   Boolean         @default(false)
  currentChallenge String?
  authenticators   Authenticator[]
```

with nothing, and delete the whole `model Authenticator { ... }` block (around
lines 1694-1709). In the `=== COACH SUBSYSTEM ===` banner above `CoachUser`,
change `coach lives behind its own passkey/WebAuthn auth and its own XP/journey
mechanics` to `coach lives behind its own auth and its own XP/journey
mechanics`.

On `model User`, replace the relation line `passkeys             PasskeyCredential[]`
with:

```prisma
  authCodes            AuthCode[]
  trustedDevices       TrustedDevice[]
```

- [ ] **Step 4: Classify the new models for residency**

In `src/lib/residency/classification.ts`, replace the line
`  PasskeyCredential: 'REGIONAL',` with:

```ts
  // Both describe one person's access to their own account, so they move with
  // that person exactly as the passkey credentials they replace did.
  AuthCode: 'REGIONAL',
  TrustedDevice: 'REGIONAL',
```

and delete the `Authenticator` entry if one is present.

- [ ] **Step 5: Run the classification test to verify it passes**

Run: `npx jest __tests__/residency`
Expected: PASS. The existing suite asserts every model in the schema has a
classification, so an unclassified `AuthCode` fails here.

If no residency suite exists, run `npm run typecheck` instead and confirm
`classifyModel` still compiles.

- [ ] **Step 6: Generate the migration**

Run:
```bash
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script > /tmp/auth-codes.sql
```

Open `/tmp/auth-codes.sql` and:

1. **Delete any `DROP INDEX` line touching a pgvector index.** The diff emits
   one on every run; applying it drops an index the schema cannot express.
2. **Replace the generated drop-and-add of `passkeyVerifiedAt` with a rename**,
   so live timestamps survive. The generated form will be two statements like
   `ALTER TABLE "users" DROP COLUMN "passkeyVerifiedAt";` and
   `ALTER TABLE "users" ADD COLUMN "stepUpVerifiedAt" TIMESTAMP(3);` -- replace
   both with:

```sql
ALTER TABLE "users" RENAME COLUMN "passkeyVerifiedAt" TO "stepUpVerifiedAt";
```

Then create the migration directory and move the file in:

```bash
mkdir -p prisma/migrations/20261015120000_auth_codes_and_trusted_devices
mv /tmp/auth-codes.sql prisma/migrations/20261015120000_auth_codes_and_trusted_devices/migration.sql
```

- [ ] **Step 7: Apply it and regenerate the client**

Run:
```bash
npx prisma migrate deploy && npx prisma generate
```
Expected: the migration applies, and `AuthCode`, `TrustedDevice` and
`AuthCodePurpose` appear in the generated client.

- [ ] **Step 8: Check for drift**

Run: `npm run db:check`
Expected: no drift reported.

- [ ] **Step 9: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/residency/classification.ts
git commit -m "feat(auth): auth codes, trusted devices, and one timestamp split in two

One passkeyVerifiedAt served both the dashboard gate and the gate that
reopens counseling a panic closed. That conflation is why a trusted device
could not be added safely: anything that opened a dashboard would also have
reopened the conversation the member fled, on the very browser she fled it
on.

Split into loginVerifiedAt, which a device may satisfy, and
stepUpVerifiedAt, which only a fresh code can. The column is renamed
rather than dropped and re-added, so live timestamps survive the migration.

Also drops PasskeyCredential, Authenticator, webauthnChallenge and the
coach passkey state, and classifies both new models REGIONAL -- they
describe one person's access to their own account, exactly as the
credentials they replace did.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 3: The code store

**Files:**
- Create: `src/lib/auth-code-store.ts`
- Test: `__tests__/auth-code-store.integration.test.ts`

**Interfaces:**
- Consumes: `generateCode`, `hashCode`, `codeMatches`, `CODE_TTL_MS`,
  `MAX_ATTEMPTS` from `@/lib/auth-code`; the Prisma client.
- Produces:
  - `type CodePurpose = 'LOGIN' | 'STEP_UP'`
  - `issueCode(userId: string, purpose: CodePurpose, channels: string[], now?: Date): Promise<{ code: string; expiresAt: Date } | null>`
    -- `null` when the account may not be issued one.
  - `type VerifyResult = { ok: true } | { ok: false; reason: 'no_code' | 'superseded' | 'expired' | 'mismatch' | 'locked_out' }`
  - `verifyCode(userId: string, purpose: CodePurpose, raw: string, now?: Date): Promise<VerifyResult>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/auth-code-store.integration.test.ts`:

```ts
import { prisma } from '@/lib/prisma'
import { issueCode, verifyCode } from '@/lib/auth-code-store'
import { hashCode, MAX_ATTEMPTS, CODE_TTL_MS } from '@/lib/auth-code'

async function makeUser(overrides: Record<string, unknown> = {}) {
  return prisma.user.create({
    data: {
      email: `code-store-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
      password: 'x',
      role: 'MEMBER',
      isActive: true,
      ...overrides,
    },
    select: { id: true },
  })
}

describe('issueCode', () => {
  it('writes a hashed row and returns the plaintext once', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    expect(issued).not.toBeNull()
    expect(issued!.code).toMatch(/^[0-9]{6}$/)

    const rows = await prisma.authCode.findMany({ where: { userId: user.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0].codeHash).toBe(hashCode(issued!.code))
    // The plaintext is nowhere in the row.
    expect(JSON.stringify(rows[0])).not.toContain(issued!.code)
  })

  it('records the channels it went out on', async () => {
    const user = await makeUser()
    await issueCode(user.id, 'LOGIN', ['email', 'sms'])
    const row = await prisma.authCode.findFirst({ where: { userId: user.id } })
    expect(row!.channels).toBe('email,sms')
  })

  // Review Focus 5: a deactivated account is not issued a code at all.
  it('refuses an inactive account', async () => {
    const user = await makeUser({ isActive: false })
    expect(await issueCode(user.id, 'LOGIN', ['email'])).toBeNull()
    expect(await prisma.authCode.count({ where: { userId: user.id } })).toBe(0)
  })

  it('refuses an account that does not exist', async () => {
    expect(await issueCode('nope-not-a-cuid', 'LOGIN', ['email'])).toBeNull()
  })

  // Review Focus 3: only one code of a purpose is ever live.
  it('supersedes an earlier unconsumed code of the same purpose', async () => {
    const user = await makeUser()
    const first = await issueCode(user.id, 'LOGIN', ['email'])
    const second = await issueCode(user.id, 'LOGIN', ['email'])

    expect(await verifyCode(user.id, 'LOGIN', first!.code)).toEqual({
      ok: false,
      reason: 'superseded',
    })
    expect(await verifyCode(user.id, 'LOGIN', second!.code)).toEqual({ ok: true })
  })

  it('does not supersede a code of the other purpose', async () => {
    const user = await makeUser()
    const stepUp = await issueCode(user.id, 'STEP_UP', ['email'])
    await issueCode(user.id, 'LOGIN', ['email'])
    expect(await verifyCode(user.id, 'STEP_UP', stepUp!.code)).toEqual({ ok: true })
  })
})

describe('verifyCode', () => {
  it('stamps loginVerifiedAt for a LOGIN code and leaves stepUpVerifiedAt alone', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({ ok: true })

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeInstanceOf(Date)
    expect(row!.stepUpVerifiedAt).toBeNull()
  })

  it('stamps both for a STEP_UP code, because reopening implies being signed in', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'STEP_UP', ['email'])
    expect(await verifyCode(user.id, 'STEP_UP', issued!.code)).toEqual({ ok: true })

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(row!.stepUpVerifiedAt).toBeInstanceOf(Date)
    expect(row!.loginVerifiedAt).toBeInstanceOf(Date)
  })

  it('accepts a formatted paste', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const spaced = `${issued!.code.slice(0, 3)} ${issued!.code.slice(3)}`
    expect(await verifyCode(user.id, 'LOGIN', spaced)).toEqual({ ok: true })
  })

  it('consumes the code, so it cannot be replayed', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({ ok: true })
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })

  it('refuses when no code was ever issued', async () => {
    const user = await makeUser()
    expect(await verifyCode(user.id, 'LOGIN', '123456')).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })

  it('refuses an expired code and says so', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const later = new Date(Date.now() + CODE_TTL_MS + 1000)
    expect(await verifyCode(user.id, 'LOGIN', issued!.code, later)).toEqual({
      ok: false,
      reason: 'expired',
    })
  })

  it('counts a wrong guess', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const wrong = issued!.code === '000000' ? '111111' : '000000'
    expect(await verifyCode(user.id, 'LOGIN', wrong)).toEqual({
      ok: false,
      reason: 'mismatch',
    })
    const row = await prisma.authCode.findFirst({ where: { userId: user.id } })
    expect(row!.attempts).toBe(1)
  })

  it('burns the code after the attempt cap, even for the right code', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    const wrong = issued!.code === '000000' ? '111111' : '000000'

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await verifyCode(user.id, 'LOGIN', wrong)
    }

    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'locked_out',
    })
    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeNull()
  })

  it('refuses a LOGIN code presented as a STEP_UP', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    expect(await verifyCode(user.id, 'STEP_UP', issued!.code)).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })

  it('refuses one member a code issued to another', async () => {
    const [a, b] = [await makeUser(), await makeUser()]
    const issued = await issueCode(a.id, 'LOGIN', ['email'])
    expect(await verifyCode(b.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })

  // Review Focus 5: deactivated between issue and redemption.
  it('refuses a code issued before the account was deactivated', async () => {
    const user = await makeUser()
    const issued = await issueCode(user.id, 'LOGIN', ['email'])
    await prisma.user.update({ where: { id: user.id }, data: { isActive: false } })
    expect(await verifyCode(user.id, 'LOGIN', issued!.code)).toEqual({
      ok: false,
      reason: 'no_code',
    })
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/auth-code-store.integration.test.ts`
Expected: FAIL -- "Cannot find module '@/lib/auth-code-store'".

- [ ] **Step 3: Write the implementation**

Create `src/lib/auth-code-store.ts`:

```ts
/**
 * Issuing and redeeming verification codes.
 *
 * The database is the only authority on whether a factor is satisfied. The
 * client is never told anything it could use to satisfy one, and nothing here
 * trusts a caller's claim about who they are -- every query is scoped by the
 * userId the session already established.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { CODE_TTL_MS, MAX_ATTEMPTS, codeMatches, generateCode, hashCode } from '@/lib/auth-code'

export type CodePurpose = 'LOGIN' | 'STEP_UP'

export type VerifyResult =
  | { ok: true }
  /**
   * Why a redemption failed. The member is told which of these it was,
   * because a member told only "that did not work" retries a correct code
   * against a superseded row and concludes the product is broken. None of
   * these distinguish whether an ACCOUNT exists -- that is the request
   * endpoint's job, and it refuses to.
   */
  | { ok: false; reason: 'no_code' | 'superseded' | 'expired' | 'mismatch' | 'locked_out' }

/**
 * Issue a code, or `null` when this account may not have one.
 *
 * Returns the plaintext exactly once, to its one caller, which hands it to the
 * delivery module and then drops it. It is never persisted, logged or returned
 * over the wire.
 *
 * Issuing invalidates any earlier unconsumed code of the same purpose, so only
 * one code per purpose is ever live: a member with two tabs open cannot be
 * holding two codes that both work, and an attacker who induced a resend
 * cannot keep an older one alive.
 */
export async function issueCode(
  userId: string,
  purpose: CodePurpose,
  channels: string[],
  now: Date = new Date()
): Promise<{ code: string; expiresAt: Date } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true },
  })
  if (!user || !user.isActive) return null

  const code = generateCode()
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS)

  await prisma.$transaction([
    // Consumed rather than deleted: the row is the record that a code was
    // sent, which is what a support question actually asks about.
    prisma.authCode.updateMany({
      where: { userId, purpose, consumedAt: null },
      data: { consumedAt: now },
    }),
    prisma.authCode.create({
      data: {
        userId,
        purpose,
        codeHash: hashCode(code),
        channels: channels.join(','),
        expiresAt,
      },
    }),
  ])

  return { code, expiresAt }
}

/**
 * Redeem a code and, on success, stamp the timestamp its purpose owns.
 *
 * A STEP_UP success stamps loginVerifiedAt too. Reopening a conversation
 * implies being signed in, and a member who has just proved the stronger thing
 * should not then be asked for the weaker one. The reverse never holds: a
 * LOGIN code leaves stepUpVerifiedAt untouched, so a panic still costs a fresh
 * verification.
 */
export async function verifyCode(
  userId: string,
  purpose: CodePurpose,
  raw: string,
  now: Date = new Date()
): Promise<VerifyResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isActive: true },
  })
  // An account deactivated between issue and redemption is answered as though
  // it had no code, which is true of any code it could still redeem.
  if (!user || !user.isActive) return { ok: false, reason: 'no_code' }

  const live = await prisma.authCode.findFirst({
    where: { userId, purpose, consumedAt: null },
    orderBy: { createdAt: 'desc' },
    select: { id: true, codeHash: true, expiresAt: true, attempts: true },
  })

  if (!live) {
    // Either nothing was issued, or the newest was consumed -- by a success,
    // or by a later issue superseding it. Distinguish the second case, so a
    // member holding a code we really did send is not told it is wrong.
    const superseded = await prisma.authCode.findFirst({
      where: { userId, purpose },
      orderBy: { createdAt: 'desc' },
      select: { codeHash: true },
    })
    if (superseded && codeMatches(raw, superseded.codeHash)) {
      return { ok: false, reason: 'superseded' }
    }
    return { ok: false, reason: 'no_code' }
  }

  if (live.attempts >= MAX_ATTEMPTS) {
    await prisma.authCode.update({ where: { id: live.id }, data: { consumedAt: now } })
    return { ok: false, reason: 'locked_out' }
  }

  if (live.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: 'expired' }
  }

  if (!codeMatches(raw, live.codeHash)) {
    const after = await prisma.authCode.update({
      where: { id: live.id },
      data: { attempts: { increment: 1 } },
      select: { attempts: true },
    })
    // The guess that reaches the cap burns the code, rather than leaving one
    // more redemption available to whoever guesses next.
    if (after.attempts >= MAX_ATTEMPTS) {
      await prisma.authCode.update({ where: { id: live.id }, data: { consumedAt: now } })
      return { ok: false, reason: 'locked_out' }
    }
    return { ok: false, reason: 'mismatch' }
  }

  await prisma.$transaction([
    prisma.authCode.update({ where: { id: live.id }, data: { consumedAt: now } }),
    prisma.user.update({
      where: { id: userId },
      data:
        purpose === 'STEP_UP'
          ? { stepUpVerifiedAt: now, loginVerifiedAt: now }
          : { loginVerifiedAt: now },
    }),
  ])

  return { ok: true }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest __tests__/auth-code-store.integration.test.ts`
Expected: PASS, all cases.

- [ ] **Step 5: Commit**

```bash
git add src/lib/auth-code-store.ts __tests__/auth-code-store.integration.test.ts
git commit -m "feat(auth): issue and redeem verification codes

Issuing supersedes any earlier unconsumed code of the same purpose, so
only one code per purpose is ever live -- and a member who requested a
second one in another tab is told the first was superseded rather than
that it is wrong, because she is holding a code we really did send.

A STEP_UP success stamps loginVerifiedAt as well: reopening a conversation
implies being signed in, and someone who just proved the stronger thing
should not be asked for the weaker one. The reverse never holds, which is
what keeps a panic costing a fresh verification.

Codes are scoped by the userId the session already established, so nothing
here trusts a caller's claim about who they are.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 4: Delivery

**Files:**
- Create: `src/lib/auth-code-delivery.ts`
- Modify: `src/lib/email.ts` (add `sendVerificationCodeEmail`)
- Test: `__tests__/auth-code-delivery.test.ts`

**Interfaces:**
- Consumes: `getIdentity` from `@/lib/identity`; `sendVerificationCodeEmail`
  from `@/lib/email`.
- Produces:
  - `smsConfigured(): boolean`
  - `deliverCode(input: { userId: string; code: string; purpose: 'LOGIN' | 'STEP_UP'; expiresAt: Date }): Promise<{ channels: string[] }>`
    -- throws when no channel succeeded.
  - `plannedChannels(userId: string): Promise<string[]>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/auth-code-delivery.test.ts`:

```ts
const sendVerificationCodeEmail = jest.fn()
const getIdentity = jest.fn()

jest.mock('@/lib/email', () => ({ sendVerificationCodeEmail: (...a: unknown[]) => sendVerificationCodeEmail(...a) }))
jest.mock('@/lib/identity', () => ({ getIdentity: (...a: unknown[]) => getIdentity(...a) }))

import { deliverCode, smsConfigured } from '@/lib/auth-code-delivery'

const EXPIRES = new Date('2026-10-15T12:05:00.000Z')

beforeEach(() => {
  jest.clearAllMocks()
  delete process.env.SMS_PROVIDER_URL
  getIdentity.mockResolvedValue({
    email: 'member@example.test',
    firstName: 'Ada',
    lastName: 'Lovelace',
    phone: '+15551230000',
  })
  sendVerificationCodeEmail.mockResolvedValue(undefined)
})

describe('deliverCode', () => {
  it('sends the code to the identity email', async () => {
    const result = await deliverCode({
      userId: 'u1',
      code: '123456',
      purpose: 'LOGIN',
      expiresAt: EXPIRES,
    })
    expect(result.channels).toEqual(['email'])
    expect(sendVerificationCodeEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'member@example.test', code: '123456' })
    )
  })

  // Review Focus 2: a silent mail failure leaves the member watching a
  // countdown for a message that was never sent.
  it('throws when the only channel fails, rather than reporting success', async () => {
    sendVerificationCodeEmail.mockRejectedValue(new Error('SMTP_HOST is not set'))
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow(/could not be sent/i)
  })

  it('throws when the account has no identity to send to', async () => {
    getIdentity.mockResolvedValue(null)
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.toThrow(/could not be sent/i)
    expect(sendVerificationCodeEmail).not.toHaveBeenCalled()
  })

  it('never puts the code in the thrown error', async () => {
    sendVerificationCodeEmail.mockRejectedValue(new Error('nope'))
    await expect(
      deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    ).rejects.not.toThrow(/123456/)
  })

  it('reads the phone through the identity reader, never off User', async () => {
    await deliverCode({ userId: 'u1', code: '123456', purpose: 'LOGIN', expiresAt: EXPIRES })
    expect(getIdentity).toHaveBeenCalledWith('u1')
  })
})

describe('smsConfigured', () => {
  it('is false with no provider configured, so email is the only channel', () => {
    expect(smsConfigured()).toBe(false)
  })

  it('is true once a provider is configured', () => {
    process.env.SMS_PROVIDER_URL = 'https://sms.example.test/send'
    expect(smsConfigured()).toBe(true)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/auth-code-delivery.test.ts`
Expected: FAIL -- "Cannot find module '@/lib/auth-code-delivery'".

- [ ] **Step 3: Add the email template**

Append to `src/lib/email.ts`:

```ts
/**
 * The verification code itself.
 *
 * Deliberately plain: a code, how long it lasts, and the one sentence that
 * stops a phishing success -- that nobody from MyVow will ever ask for it.
 * No link, because a code mail that contains a link teaches the member that a
 * code mail contains a link, and the next one will not be ours.
 */
export async function sendVerificationCodeEmail({
  to,
  code,
  minutes,
}: {
  to: string
  code: string
  minutes: number
}) {
  await sendEmail({
    to,
    subject: `${code} is your MyVow verification code`,
    html: `
      <div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px">
        <h1 style="font-size:18px;color:#3b1f3f;margin:0 0 16px">Your verification code</h1>
        <p style="font-size:15px;color:#444;margin:0 0 20px">Enter this code to finish signing in.</p>
        <p style="font-size:34px;letter-spacing:8px;font-weight:700;color:#3b1f3f;margin:0 0 20px">${escapeHtml(code)}</p>
        <p style="font-size:14px;color:#666;margin:0 0 16px">It expires in ${minutes} minutes. If it has expired, sign in again and we will send a new one.</p>
        <p style="font-size:13px;color:#888;margin:0">MyVow will never ask you for this code. If you did not try to sign in, you can ignore this message -- and please change your password.</p>
      </div>
    `,
  })
}
```

- [ ] **Step 4: Write the delivery module**

Create `src/lib/auth-code-delivery.ts`:

```ts
/**
 * Getting a code to the person it belongs to.
 *
 * Email is the guaranteed channel. SMS is a seam: no provider ships with this
 * slice, and `smsConfigured()` is the single place that decides whether the
 * phone leg exists at all, so wiring one later is configuration rather than a
 * rewrite.
 *
 * The phone is read through getIdentity, never off User -- the plaintext
 * columns are being retired, and a direct read here would be a regression
 * against that work.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { getIdentity } from '@/lib/identity'
import { sendVerificationCodeEmail } from '@/lib/email'
import { CODE_TTL_MS } from '@/lib/auth-code'

/** Whether a phone leg exists in this deployment. */
export function smsConfigured(): boolean {
  return Boolean(process.env.SMS_PROVIDER_URL?.trim())
}

/**
 * Which channels an account would be reached on, without sending anything.
 * Used by the request route to tell the entry page what to say it did.
 */
export async function plannedChannels(userId: string): Promise<string[]> {
  const identity = await getIdentity(userId)
  if (!identity) return []
  const channels = identity.email ? ['email'] : []
  if (smsConfigured() && identity.phone) channels.push('sms')
  return channels
}

/**
 * Send the code. Throws when nothing got through.
 *
 * Failing loudly is the point. sendEmail returns early when SMTP_HOST is
 * unset, so a delivery module that swallowed errors would write a code row,
 * report success, and leave the member watching a five-minute countdown for a
 * message that was never sent. The error message never carries the code.
 */
export async function deliverCode({
  userId,
  code,
  expiresAt,
}: {
  userId: string
  code: string
  purpose: 'LOGIN' | 'STEP_UP'
  expiresAt: Date
}): Promise<{ channels: string[] }> {
  const identity = await getIdentity(userId)
  if (!identity?.email) {
    throw new Error('The verification code could not be sent: no address on file.')
  }

  const minutes = Math.max(1, Math.round(CODE_TTL_MS / 60000))
  const delivered: string[] = []

  try {
    await sendVerificationCodeEmail({ to: identity.email, code, minutes })
    delivered.push('email')
  } catch (err) {
    // Logged without the code and without the address.
    console.error('[auth-code] email delivery failed', err instanceof Error ? err.message : err)
  }

  if (smsConfigured() && identity.phone) {
    try {
      await sendCodeBySms(identity.phone, code, minutes)
      delivered.push('sms')
    } catch (err) {
      console.error('[auth-code] sms delivery failed', err instanceof Error ? err.message : err)
    }
  }

  if (delivered.length === 0) {
    throw new Error('The verification code could not be sent. Please try again in a moment.')
  }

  void expiresAt
  return { channels: delivered }
}

/**
 * The SMS seam.
 *
 * A single POST to a provider-agnostic endpoint, so the provider is a URL and
 * a token rather than a dependency. Unreached while SMS_PROVIDER_URL is unset,
 * which is every deployment today.
 */
async function sendCodeBySms(phone: string, code: string, minutes: number): Promise<void> {
  const url = process.env.SMS_PROVIDER_URL!.trim()
  const token = process.env.SMS_PROVIDER_TOKEN?.trim()
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      to: phone,
      body: `${code} is your MyVow verification code. It expires in ${minutes} minutes. We will never ask you for it.`,
    }),
  })
  if (!res.ok) throw new Error(`sms provider answered ${res.status}`)
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx jest __tests__/auth-code-delivery.test.ts`
Expected: PASS, all cases.

- [ ] **Step 6: Commit**

```bash
git add src/lib/auth-code-delivery.ts src/lib/email.ts __tests__/auth-code-delivery.test.ts
git commit -m "feat(auth): deliver the code, and fail loudly when it cannot be sent

sendEmail returns early when SMTP_HOST is unset, so a delivery module that
swallowed errors would write a code row, report success, and leave the
member watching a five-minute countdown for a message that was never sent.
Nothing delivered is an error.

The mail carries no link. A code mail that contains a link teaches the
member that a code mail contains a link, and the next one will not be ours.

SMS is a seam, not a provider: smsConfigured() is the one place that
decides whether the phone leg exists, and the phone is read through
getIdentity rather than off User.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 5: Trusted devices

**Files:**
- Create: `src/lib/trusted-device.ts`
- Test: `__tests__/trusted-device.integration.test.ts`

**Interfaces:**
- Consumes: the Prisma client.
- Produces:
  - `TRUSTED_DEVICE_COOKIE = 'myvow_device'`
  - `trustEnabled(): boolean`
  - `trustWindowMs(): number`
  - `cookieOptions(maxAgeMs: number): { httpOnly: true; secure: boolean; sameSite: 'lax'; path: '/'; maxAge: number }`
  - `mintTrustedDevice(userId: string, label: string | null, now?: Date): Promise<string | null>` -- the cookie token, or `null` when trust is disabled
  - `checkTrustedDevice(userId: string, token: string | null | undefined, now?: Date): Promise<{ trusted: boolean; rotated: string | null }>`
  - `revokeTrustedDevices(userId: string, now?: Date): Promise<number>`
  - `deviceLabel(userAgent: string | null | undefined): string | null`

- [ ] **Step 1: Write the failing test**

Create `__tests__/trusted-device.integration.test.ts`:

```ts
import { prisma } from '@/lib/prisma'
import {
  checkTrustedDevice,
  deviceLabel,
  mintTrustedDevice,
  revokeTrustedDevices,
  trustEnabled,
  trustWindowMs,
} from '@/lib/trusted-device'

async function makeUser() {
  return prisma.user.create({
    data: {
      email: `device-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
      password: 'x',
      role: 'MEMBER',
      isActive: true,
    },
    select: { id: true },
  })
}

beforeEach(() => {
  delete process.env.AUTH_TRUSTED_DEVICE_DAYS
})

describe('mintTrustedDevice', () => {
  it('returns a high-entropy token and stores only its hash', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, 'Chrome on Windows')
    expect(token).toMatch(/^[0-9a-f]{64}$/)

    const row = await prisma.trustedDevice.findFirst({ where: { userId: user.id } })
    expect(row).not.toBeNull()
    expect(row!.tokenHash).not.toBe(token)
    expect(row!.label).toBe('Chrome on Windows')
  })

  it('returns null when trust is switched off, so no row is written', async () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '0'
    const user = await makeUser()
    expect(await mintTrustedDevice(user.id, null)).toBeNull()
    expect(await prisma.trustedDevice.count({ where: { userId: user.id } })).toBe(0)
  })
})

describe('checkTrustedDevice', () => {
  it('recognises a freshly minted token and rotates it', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    const result = await checkTrustedDevice(user.id, token)

    expect(result.trusted).toBe(true)
    expect(result.rotated).toMatch(/^[0-9a-f]{64}$/)
    expect(result.rotated).not.toBe(token)
  })

  it('refuses the old token once it has rotated, so a stolen cookie dies on use', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    await checkTrustedDevice(user.id, token)
    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(false)
  })

  it('refuses a missing token', async () => {
    const user = await makeUser()
    expect((await checkTrustedDevice(user.id, null)).trusted).toBe(false)
    expect((await checkTrustedDevice(user.id, '')).trusted).toBe(false)
  })

  it('refuses a token that was never issued', async () => {
    const user = await makeUser()
    expect((await checkTrustedDevice(user.id, 'f'.repeat(64))).trusted).toBe(false)
  })

  // Review Focus 4: a browser trusted for A must not satisfy B.
  it('refuses one member the device trusted for another', async () => {
    const [a, b] = [await makeUser(), await makeUser()]
    const token = await mintTrustedDevice(a.id, null)
    expect((await checkTrustedDevice(b.id, token)).trusted).toBe(false)
    // And A's trust survives B's attempt -- a probe must not revoke it.
    expect((await checkTrustedDevice(a.id, token)).trusted).toBe(true)
  })

  it('refuses an expired trust', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    const later = new Date(Date.now() + trustWindowMs() + 1000)
    expect((await checkTrustedDevice(user.id, token, later)).trusted).toBe(false)
  })

  it('refuses a revoked trust', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    await revokeTrustedDevices(user.id)
    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(false)
  })

  it('refuses everything when trust is switched off, even a valid row', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '0'
    expect((await checkTrustedDevice(user.id, token)).trusted).toBe(false)
  })

  it('stamps loginVerifiedAt but never stepUpVerifiedAt', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    await checkTrustedDevice(user.id, token)

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    expect(row!.loginVerifiedAt).toBeInstanceOf(Date)
    // The whole reason the timestamps were split: a device must not reopen
    // counseling that a panic closed.
    expect(row!.stepUpVerifiedAt).toBeNull()
  })
})

describe('revokeTrustedDevices', () => {
  it('revokes every device for the member and reports how many', async () => {
    const user = await makeUser()
    await mintTrustedDevice(user.id, 'one')
    await mintTrustedDevice(user.id, 'two')
    expect(await revokeTrustedDevices(user.id)).toBe(2)
  })

  it("leaves another member's devices alone", async () => {
    const [a, b] = [await makeUser(), await makeUser()]
    const token = await mintTrustedDevice(a.id, null)
    await mintTrustedDevice(b.id, null)
    await revokeTrustedDevices(b.id)
    expect((await checkTrustedDevice(a.id, token)).trusted).toBe(true)
  })
})

describe('trustEnabled and trustWindowMs', () => {
  it('defaults to a thirty day window', () => {
    expect(trustEnabled()).toBe(true)
    expect(trustWindowMs()).toBe(30 * 24 * 60 * 60 * 1000)
  })

  it('honours the configured number of days', () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '7'
    expect(trustWindowMs()).toBe(7 * 24 * 60 * 60 * 1000)
  })

  it('treats zero as off, which restores a code on every login', () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = '0'
    expect(trustEnabled()).toBe(false)
  })

  it('falls back to the default rather than trusting a malformed value forever', () => {
    process.env.AUTH_TRUSTED_DEVICE_DAYS = 'not-a-number'
    expect(trustWindowMs()).toBe(30 * 24 * 60 * 60 * 1000)
  })
})

describe('deviceLabel', () => {
  it('summarises a browser and platform for the member to recognise', () => {
    expect(
      deviceLabel(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      )
    ).toBe('Chrome on Windows')
  })

  it('returns null rather than inventing a label it cannot read', () => {
    expect(deviceLabel(null)).toBeNull()
    expect(deviceLabel('')).toBeNull()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/trusted-device.integration.test.ts`
Expected: FAIL -- "Cannot find module '@/lib/trusted-device'".

- [ ] **Step 3: Write the implementation**

Create `src/lib/trusted-device.ts`:

```ts
/**
 * Remembering a browser, so login is low-friction without being unlocked.
 *
 * A trusted device satisfies the LOGIN factor and nothing else. It never
 * satisfies the step-up that reopens counseling a panic or a safety lock
 * closed -- that is exactly why User's one verification timestamp was split in
 * two, because a device that could do both would mean fleeing a screen cost
 * the member nothing on the browser she fled it on.
 *
 * Only the hash of the cookie token is stored, so a database reader cannot
 * mint a cookie. The token rotates on every use, so a cookie copied off a
 * machine stops working the next time the real browser calls in.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { createHash, randomBytes } from 'crypto'
import { prisma } from '@/lib/prisma'

/** The cookie's name. Prefixed so it is obviously ours in a browser's list. */
export const TRUSTED_DEVICE_COOKIE = 'myvow_device'

const DEFAULT_TRUST_DAYS = 30

/**
 * How many days a device stays trusted.
 *
 * `0` switches device trust off entirely and restores a code on every single
 * login, so the stricter policy is one environment variable away and needs no
 * code change. A malformed value falls back to the default rather than being
 * read as zero: a typo should not silently relax or tighten the policy.
 */
function trustDays(): number {
  const raw = process.env.AUTH_TRUSTED_DEVICE_DAYS?.trim()
  if (raw === undefined || raw === '') return DEFAULT_TRUST_DAYS
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isInteger(parsed) || parsed < 0) return DEFAULT_TRUST_DAYS
  return parsed
}

export function trustEnabled(): boolean {
  return trustDays() > 0
}

export function trustWindowMs(): number {
  return trustDays() * 24 * 60 * 60 * 1000
}

/** Attributes for the device cookie. */
export function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true as const,
    // Secure everywhere but local development, where there is no TLS to be
    // had and a Secure cookie would simply never be set.
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/' as const,
    maxAge: Math.floor(maxAgeMs / 1000),
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function newToken(): string {
  return randomBytes(32).toString('hex')
}

/**
 * Trust this browser, returning the token to put in the cookie.
 *
 * `null` when trust is switched off, so the caller sets no cookie and writes
 * no row.
 */
export async function mintTrustedDevice(
  userId: string,
  label: string | null,
  now: Date = new Date()
): Promise<string | null> {
  if (!trustEnabled()) return null

  const token = newToken()
  await prisma.trustedDevice.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      label,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + trustWindowMs()),
    },
  })
  return token
}

/**
 * Whether this token trusts this browser for this member, and the token that
 * replaces it.
 *
 * Scoped by userId as well as by token hash. A token alone would mean a cookie
 * trusted for one account satisfied the factor for whichever account the
 * session happened to hold -- and the lookup must not disturb the row when the
 * member does not match, so a probe cannot revoke someone else's trust.
 */
export async function checkTrustedDevice(
  userId: string,
  token: string | null | undefined,
  now: Date = new Date()
): Promise<{ trusted: boolean; rotated: string | null }> {
  if (!trustEnabled() || !token) return { trusted: false, rotated: null }

  const row = await prisma.trustedDevice.findFirst({
    where: {
      userId,
      tokenHash: hashToken(token),
      revokedAt: null,
      expiresAt: { gt: now },
    },
    select: { id: true },
  })
  if (!row) return { trusted: false, rotated: null }

  const rotated = newToken()
  await prisma.$transaction([
    prisma.trustedDevice.update({
      where: { id: row.id },
      data: {
        tokenHash: hashToken(rotated),
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + trustWindowMs()),
      },
    }),
    // The login factor only. Never stepUpVerifiedAt.
    prisma.user.update({ where: { id: userId }, data: { loginVerifiedAt: now } }),
  ])

  return { trusted: true, rotated }
}

/**
 * Untrust every device for a member.
 *
 * Called when the password changes and when the account is deleted: a
 * password reset exists because the old one may be in someone else's hands,
 * and leaving their browser trusted would make the reset cosmetic.
 */
export async function revokeTrustedDevices(userId: string, now: Date = new Date()): Promise<number> {
  const result = await prisma.trustedDevice.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  })
  return result.count
}

/**
 * A label the member might recognise in their own device list.
 *
 * Coarse on purpose: a browser and a platform, not a fingerprint. The point is
 * for someone to spot a device that is not theirs, not for us to identify
 * machines.
 */
export function deviceLabel(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null

  const browser =
    /Edg\//.test(userAgent) ? 'Edge'
    : /OPR\//.test(userAgent) ? 'Opera'
    : /Chrome\//.test(userAgent) ? 'Chrome'
    : /Firefox\//.test(userAgent) ? 'Firefox'
    : /Safari\//.test(userAgent) ? 'Safari'
    : null

  const platform =
    /Windows/.test(userAgent) ? 'Windows'
    : /Android/.test(userAgent) ? 'Android'
    : /iPhone|iPad|iOS/.test(userAgent) ? 'iOS'
    : /Mac OS X|Macintosh/.test(userAgent) ? 'macOS'
    : /Linux/.test(userAgent) ? 'Linux'
    : null

  if (!browser && !platform) return null
  if (browser && platform) return `${browser} on ${platform}`
  return browser ?? platform
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest __tests__/trusted-device.integration.test.ts`
Expected: PASS, all cases.

- [ ] **Step 5: Commit**

```bash
git add src/lib/trusted-device.ts __tests__/trusted-device.integration.test.ts
git commit -m "feat(auth): remember a browser, for the login factor only

A trusted device satisfies LOGIN and nothing else. It never satisfies the
step-up that reopens counseling a panic closed -- which is the whole
reason the verification timestamp was split in two.

Only the token's hash is stored, so a database reader cannot mint a
cookie, and the token rotates on every use, so a cookie copied off a
machine stops working the next time the real browser calls in. The lookup
is scoped by userId as well as by hash: a probe with someone else's token
neither satisfies the prober's factor nor disturbs the owner's trust.

AUTH_TRUSTED_DEVICE_DAYS=0 switches trust off and restores a code on
every login, so the stricter policy is configuration, not a code change.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 6: The three API routes

**Files:**
- Create: `src/app/api/auth/code/request/route.ts`
- Create: `src/app/api/auth/code/verify/route.ts`
- Create: `src/app/api/auth/device/check/route.ts`
- Test: `__tests__/auth-code-routes.integration.test.ts`

**Interfaces:**
- Consumes: `issueCode`, `verifyCode` (Task 3); `deliverCode`,
  `plannedChannels` (Task 4); `checkTrustedDevice`, `mintTrustedDevice`,
  `cookieOptions`, `TRUSTED_DEVICE_COOKIE`, `deviceLabel`, `trustWindowMs`
  (Task 5); `rateLimit` from `@/lib/rate-limit`; `getServerSession`.
- Produces: HTTP contracts the gate UI depends on --
  - `POST /api/auth/code/request` body `{ purpose: 'LOGIN' | 'STEP_UP' }`,
    replies `200 { sent: true, expiresAt: string, channels: string[] }`,
    `401`, `429`, or `503 { error }`.
  - `POST /api/auth/code/verify` body `{ purpose, code }`, replies
    `200 { verified: true }` or `400 { verified: false, reason, error }`.
  - `POST /api/auth/device/check` replies `200 { trusted: boolean }`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/auth-code-routes.integration.test.ts`:

```ts
const getServerSession = jest.fn()
const deliverCode = jest.fn()

jest.mock('next-auth', () => ({ getServerSession: (...a: unknown[]) => getServerSession(...a) }))
jest.mock('@/lib/auth-code-delivery', () => ({
  deliverCode: (...a: unknown[]) => deliverCode(...a),
  plannedChannels: jest.fn().mockResolvedValue(['email']),
}))

import { prisma } from '@/lib/prisma'
import { POST as requestCode } from '@/app/api/auth/code/request/route'
import { POST as verifyCodeRoute } from '@/app/api/auth/code/verify/route'
import { prisma as db } from '@/lib/prisma'
import { hashCode } from '@/lib/auth-code'

async function makeUser() {
  return prisma.user.create({
    data: {
      email: `routes-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
      password: 'x',
      role: 'MEMBER',
      isActive: true,
    },
    select: { id: true },
  })
}

function post(body: unknown) {
  return new Request('http://localhost/api/auth/code/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  deliverCode.mockResolvedValue({ channels: ['email'] })
})

describe('POST /api/auth/code/request', () => {
  it('refuses an unauthenticated caller', async () => {
    getServerSession.mockResolvedValue(null)
    const res = await requestCode(post({ purpose: 'LOGIN' }))
    expect(res.status).toBe(401)
  })

  it('issues and delivers a code for a signed-in member', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })

    const res = await requestCode(post({ purpose: 'LOGIN' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.sent).toBe(true)
    expect(typeof body.expiresAt).toBe('string')
    expect(deliverCode).toHaveBeenCalledTimes(1)
  })

  // The code must never come back over the wire.
  it('never returns the code in the response body', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    const res = await requestCode(post({ purpose: 'LOGIN' }))
    const text = JSON.stringify(await res.json())

    const row = await db.authCode.findFirst({ where: { userId: user.id } })
    const sent = (deliverCode.mock.calls[0][0] as { code: string }).code
    expect(row!.codeHash).toBe(hashCode(sent))
    expect(text).not.toContain(sent)
  })

  it('refuses a purpose it does not recognise', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    const res = await requestCode(post({ purpose: 'WALLET' }))
    expect(res.status).toBe(400)
  })

  // Review Focus 2: delivery failure must not read as success.
  it('answers 503 and consumes the code when delivery fails', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    deliverCode.mockRejectedValue(new Error('could not be sent'))

    const res = await requestCode(post({ purpose: 'LOGIN' }))
    expect(res.status).toBe(503)

    const live = await db.authCode.findFirst({
      where: { userId: user.id, consumedAt: null },
    })
    expect(live).toBeNull()
  })
})

describe('POST /api/auth/code/verify', () => {
  function verifyReq(body: unknown) {
    return new Request('http://localhost/api/auth/code/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  it('refuses an unauthenticated caller', async () => {
    getServerSession.mockResolvedValue(null)
    expect((await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: '123456' }))).status).toBe(401)
  })

  it('verifies the code the request route sent', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    await requestCode(post({ purpose: 'LOGIN' }))
    const sent = (deliverCode.mock.calls[0][0] as { code: string }).code

    const res = await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: sent }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ verified: true })
  })

  it('explains a wrong code without saying whether a code exists', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    await requestCode(post({ purpose: 'LOGIN' }))
    const sent = (deliverCode.mock.calls[0][0] as { code: string }).code
    const wrong = sent === '000000' ? '111111' : '000000'

    const res = await verifyCodeRoute(verifyReq({ purpose: 'LOGIN', code: wrong }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.verified).toBe(false)
    expect(body.reason).toBe('mismatch')
    expect(body.error).toMatch(/did not match/i)
  })

  it('refuses a malformed body rather than throwing', async () => {
    const user = await makeUser()
    getServerSession.mockResolvedValue({ user: { id: user.id } })
    expect((await verifyCodeRoute(verifyReq({ purpose: 'LOGIN' }))).status).toBe(400)
    expect((await verifyCodeRoute(verifyReq({}))).status).toBe(400)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/auth-code-routes.integration.test.ts`
Expected: FAIL -- the route modules do not exist.

- [ ] **Step 3: Write the request route**

Create `src/app/api/auth/code/request/route.ts`:

```ts
/**
 * POST /api/auth/code/request { purpose } -- send this member a code.
 *
 * Requires the password session. A code is a SECOND factor: it can only be
 * asked for by someone who has already proved the first, and only ever for
 * their own account. That is why it is not NextAuth's VerificationToken table,
 * whose rows can be redeemed as a sign-in on their own.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { issueCode } from '@/lib/auth-code-store'
import { deliverCode } from '@/lib/auth-code-delivery'

export const dynamic = 'force-dynamic'

const Body = z.object({ purpose: z.enum(['LOGIN', 'STEP_UP']) })

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Unrecognised request.' }, { status: 400 })
  }
  const { purpose } = parsed.data

  // Per account, not per IP: the session already names the account, and a
  // shared office address should not stop a colleague signing in.
  const limit = rateLimit({ key: `auth-code-request:${userId}`, limit: 5, windowMs: 15 * 60_000 })
  if (!limit.success) {
    return NextResponse.json(
      { error: 'Too many codes requested. Please wait a few minutes and try again.' },
      { status: 429 }
    )
  }

  const issued = await issueCode(userId, purpose, ['email'])
  if (!issued) {
    // An inactive account. Answered as a 403 rather than explained, because
    // there is nothing the member can do here and the reason is not ours to
    // put on a login screen.
    return NextResponse.json({ error: 'This account cannot sign in.' }, { status: 403 })
  }

  try {
    const { channels } = await deliverCode({
      userId,
      code: issued.code,
      purpose,
      expiresAt: issued.expiresAt,
    })
    return NextResponse.json({
      sent: true,
      expiresAt: issued.expiresAt.toISOString(),
      channels,
    })
  } catch (err) {
    // Nothing was delivered, so the row must not stay live: a member watching
    // a countdown for a message that never arrives would type a code they
    // never received, and burn attempts doing it. Logged without the code.
    await prisma.authCode
      .updateMany({ where: { userId, purpose, consumedAt: null }, data: { consumedAt: new Date() } })
      .catch(() => undefined)
    console.error('[auth-code] request could not deliver', err instanceof Error ? err.message : err)
    return NextResponse.json(
      { error: 'We could not send your code just now. Please try again in a moment.' },
      { status: 503 }
    )
  }
}
```

- [ ] **Step 4: Write the verify route**

Create `src/app/api/auth/code/verify/route.ts`:

```ts
/**
 * POST /api/auth/code/verify { purpose, code } -- redeem a code.
 *
 * On success the store stamps the timestamp the purpose owns, and a LOGIN
 * success may also trust this browser. The client then refreshes its session;
 * the JWT callback re-reads the database and only then does middleware open
 * the portal. Nothing this route returns can satisfy a factor on its own.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import { verifyCode, type VerifyResult } from '@/lib/auth-code-store'
import {
  TRUSTED_DEVICE_COOKIE,
  cookieOptions,
  deviceLabel,
  mintTrustedDevice,
  trustWindowMs,
} from '@/lib/trusted-device'

export const dynamic = 'force-dynamic'

const Body = z.object({
  purpose: z.enum(['LOGIN', 'STEP_UP']),
  code: z.string().min(1).max(32),
  /** Whether the member asked us to remember this browser. */
  remember: z.boolean().optional(),
})

/**
 * What the member is told, per failure.
 *
 * Each one names the thing they can act on. A member told only "that did not
 * work" retries a superseded code and concludes the product is broken -- and
 * since this is their own account, reached with their own password, there is
 * nobody on the other side of these sentences who does not already know which
 * case they are in.
 */
function explain(reason: Exclude<VerifyResult, { ok: true }>['reason']): string {
  switch (reason) {
    case 'superseded':
      return 'That code was replaced by a newer one. Please enter the most recent code we sent.'
    case 'expired':
      return 'That code has expired. Sign in again and we will send you a new one.'
    case 'mismatch':
      return 'That code did not match. Please check the digits and try again.'
    case 'locked_out':
      return 'Too many attempts on that code. Sign in again to get a new one.'
    case 'no_code':
    default:
      return 'There is no code waiting to be entered. Sign in again to get a new one.'
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ verified: false, error: 'Unrecognised request.' }, { status: 400 })
  }
  const { purpose, code, remember } = parsed.data

  // A second ceiling above the per-code attempt cap, so burning codes and
  // requesting fresh ones cannot be used to grind the space.
  const limit = rateLimit({ key: `auth-code-verify:${userId}`, limit: 20, windowMs: 15 * 60_000 })
  if (!limit.success) {
    return NextResponse.json(
      { verified: false, error: 'Too many attempts. Please wait a few minutes and try again.' },
      { status: 429 }
    )
  }

  const result = await verifyCode(userId, purpose, code)
  if (!result.ok) {
    return NextResponse.json(
      { verified: false, reason: result.reason, error: explain(result.reason) },
      { status: 400 }
    )
  }

  const res = NextResponse.json({ verified: true })

  // Only a LOGIN code may trust a browser, and only when asked. A STEP_UP is
  // the gate on counseling the member fled; trusting the browser for it would
  // defeat the gate.
  if (purpose === 'LOGIN' && remember) {
    const token = await mintTrustedDevice(userId, deviceLabel(req.headers.get('user-agent')))
    if (token) {
      res.cookies.set(TRUSTED_DEVICE_COOKIE, token, cookieOptions(trustWindowMs()))
    }
  }

  return res
}
```

- [ ] **Step 5: Write the device-check route**

Create `src/app/api/auth/device/check/route.ts`:

```ts
/**
 * POST /api/auth/device/check -- does this browser's cookie satisfy the login
 * factor for the signed-in member?
 *
 * A POST because it mutates: on a match it stamps loginVerifiedAt and rotates
 * the cookie token. GET /api/auth/me stays the read-only summary it is.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import {
  TRUSTED_DEVICE_COOKIE,
  checkTrustedDevice,
  cookieOptions,
  trustWindowMs,
} from '@/lib/trusted-device'

export const dynamic = 'force-dynamic'

export async function POST() {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const token = (await cookies()).get(TRUSTED_DEVICE_COOKIE)?.value ?? null
  const { trusted, rotated } = await checkTrustedDevice(userId, token)

  const res = NextResponse.json({ trusted })
  if (trusted && rotated) {
    res.cookies.set(TRUSTED_DEVICE_COOKIE, rotated, cookieOptions(trustWindowMs()))
  }
  return res
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx jest __tests__/auth-code-routes.integration.test.ts`
Expected: PASS, all cases.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/auth/code src/app/api/auth/device __tests__/auth-code-routes.integration.test.ts
git commit -m "feat(auth): the request, verify and device-check endpoints

All three require the password session. A code is a second factor: it can
be asked for only by someone who has already proved the first, and only
for their own account -- which is why this is not NextAuth's
VerificationToken table, whose rows redeem as a sign-in on their own.

A delivery failure answers 503 and consumes the row, rather than leaving a
member typing a code she never received and burning attempts doing it.

Device check is a POST because it mutates: it stamps and rotates. Only a
LOGIN code may trust a browser, and only when asked -- trusting one for a
STEP_UP would defeat the gate it exists to be.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 7: Session, middleware and the `me` summary

**Files:**
- Modify: `src/lib/auth.ts` (the `jwt` and `session` callbacks; delete the
  `passkey` provider and its two imports)
- Modify: `src/middleware.ts:1`, `:149-162`, `:386-399`
- Modify: `src/app/api/auth/me/route.ts`
- Test: `__tests__/login-gate.test.ts`

**Interfaces:**
- Consumes: `User.loginVerifiedAt` (Task 2).
- Produces: `token.loginVerified: boolean`,
  `session.user.loginVerified: boolean`; `isStepUpExempt` accepting
  `/auth/verify`; `/api/auth/me` returning `loginVerified` and no
  `hasPasskey`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/login-gate.test.ts`:

```ts
import { authOptions } from '@/lib/auth'

const prismaFindUnique = jest.fn()
jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: (...a: unknown[]) => prismaFindUnique(...a) } },
}))
jest.mock('@/lib/identity', () => ({
  getIdentity: jest.fn().mockResolvedValue({ firstName: 'Ada', lastName: 'L', email: 'a@b.test' }),
  userHasContactAddress: jest.fn().mockResolvedValue(true),
}))

const jwt = authOptions.callbacks!.jwt!
const LOGIN_AT = 1_700_000_000_000

beforeEach(() => jest.clearAllMocks())

describe('the login factor on the token', () => {
  it('is false for a fresh password sign-in', async () => {
    const token = await jwt({
      token: {},
      user: { id: 'u1', role: 'MEMBER' } as never,
      account: { provider: 'credentials' } as never,
      trigger: 'signIn',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(false)
  })

  // An SSO sign-in authenticates who someone is; it does not stand in for the
  // second factor the PHI routes require.
  it('is false for an SSO sign-in', async () => {
    const token = await jwt({
      token: {},
      user: { id: 'u1', role: 'MEMBER' } as never,
      account: { provider: 'auth0' } as never,
      trigger: 'signIn',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(false)
  })

  it('upgrades on refresh when the database says verification followed this login', async () => {
    prismaFindUnique.mockResolvedValue({ loginVerifiedAt: new Date(LOGIN_AT + 1000) })
    const token = await jwt({
      token: { id: 'u1', loginAt: LOGIN_AT, loginVerified: false },
      trigger: 'update',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(true)
  })

  // The forgery the database check exists to refuse: a stamp from a PREVIOUS
  // session must not upgrade this one.
  it('refuses a stamp older than this login', async () => {
    prismaFindUnique.mockResolvedValue({ loginVerifiedAt: new Date(LOGIN_AT - 1000) })
    const token = await jwt({
      token: { id: 'u1', loginAt: LOGIN_AT, loginVerified: false },
      trigger: 'update',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(false)
  })

  it('refuses when there is no stamp at all', async () => {
    prismaFindUnique.mockResolvedValue({ loginVerifiedAt: null })
    const token = await jwt({
      token: { id: 'u1', loginAt: LOGIN_AT, loginVerified: false },
      trigger: 'update',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(false)
  })

  it('does not offer a passkey provider any more', () => {
    const ids = authOptions.providers.map((p) => (p as { id?: string }).id)
    expect(ids).not.toContain('passkey')
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/login-gate.test.ts`
Expected: FAIL -- `loginVerified` is undefined and `passkey` is still a
provider id.

- [ ] **Step 3: Edit `src/lib/auth.ts`**

1. Delete the two imports `verifyAuthenticationResponse` from
   `@simplewebauthn/server` and `getOrigin, getRpId` from `@/lib/webauthn`.
2. Delete the entire second `CredentialsProvider({ id: 'passkey', ... })` block
   from the `providers` array, leaving the `credentials` provider as the only
   entry.
3. In the SSO comment block, replace `` `passkeyVerified` is set only when the
   sign-in itself was the passkey ceremony `` with `` `loginVerified` is never
   set by a sign-in itself ``, and `passkey second factor` with `code second
   factor`.
4. In the `jwt` callback, replace:

```ts
        // When the sign-in *was* the passkey ceremony, the second factor is
        // already satisfied. Password sign-ins start unverified.
        token.passkeyVerified = account?.provider === 'passkey'
```

with:

```ts
        // Every sign-in starts unverified, whatever proved the first factor.
        // SSO authenticates who someone is; it does not stand in for the
        // second factor the PHI routes require. `account` is read only so the
        // provider stays available to future policy here.
        void account
        token.loginVerified = false
```

5. Replace the step-up refresh block:

```ts
      if (trigger === 'update' && token.id && !token.passkeyVerified) {
        const record = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { passkeyVerifiedAt: true },
        })
        const verifiedAt = record?.passkeyVerifiedAt?.getTime() ?? 0
```

with:

```ts
      if (trigger === 'update' && token.id && !token.loginVerified) {
        const record = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { loginVerifiedAt: true },
        })
        const verifiedAt = record?.loginVerifiedAt?.getTime() ?? 0
```

and inside it `token.passkeyVerified = true` becomes
`token.loginVerified = true`. Update the comment above it so it reads
`the code was verified, or the device recognised, *after* this session began`
in place of `the passkey ceremony completed *after* this session began`.

6. In the `session` callback, replace
   `;(session.user as any).passkeyVerified = Boolean(token.passkeyVerified)`
   with
   `;(session.user as any).loginVerified = Boolean(token.loginVerified)`.

- [ ] **Step 4: Edit `src/middleware.ts`**

1. Line 1: `// Routing, role authorisation, and the passkey second-factor gate.`
   becomes `// Routing, role authorisation, and the code second-factor gate.`
2. In `isStepUpExempt`'s doc comment, `passkey gate` becomes `verification
   gate`. The function body already covers `/auth/verify` through its
   `pathname.startsWith('/auth/')` clause -- confirm that and add no new
   clause.
3. Replace the gate block at lines 386-399:

```ts
  // --- Passkey second factor ----------------------------------------------
  // A password session alone is not enough to reach a dashboard. The gate
  // enrols a passkey on first login, then verifies it on every later one.
  if (!token.passkeyVerified && !isStepUpExempt(pathname)) {
    if (isAdminApi) {
      return NextResponse.json({ error: 'Passkey verification required' }, { status: 401 })
    }
    const gateUrl = new URL('/auth/passkey', request.url)
```

with:

```ts
  // --- Code second factor -------------------------------------------------
  // A password session alone is not enough to reach a dashboard. The gate
  // sends a six-digit code to the address the account already proved it
  // controls -- unless this browser is one the member asked us to remember,
  // which the gate itself checks before it sends anything.
  if (!token.loginVerified && !isStepUpExempt(pathname)) {
    if (isAdminApi) {
      return NextResponse.json({ error: 'Verification required' }, { status: 401 })
    }
    const gateUrl = new URL('/auth/verify', request.url)
```

4. In the comment below the gate, `straight after the passkey ceremony` becomes
   `straight after verification`.

- [ ] **Step 5: Edit `src/app/api/auth/me/route.ts`**

Replace the doc comment's `passkey enrolment (first login), passkey step-up, or
their dashboard` with `code verification, or straight to their dashboard`. In
the `select`, delete the line `        _count: { select: { passkeys: true } },`
and replace `const { _count, ...rest } = user` with `const rest = user`. In the
returned object, delete `      hasPasskey: _count.passkeys > 0,` and replace
`      passkeyVerified: Boolean((session.user as any).passkeyVerified),` with
`      loginVerified: Boolean((session.user as any).loginVerified),`.

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx jest __tests__/login-gate.test.ts`
Expected: PASS, all cases.

- [ ] **Step 7: Typecheck**

Run: `npm run typecheck`
Expected: errors ONLY in files Tasks 8-10 still have to touch (`LoginForm.tsx`,
`PasskeyGate.tsx`, the passkey routes, `reentry.ts` callers). Note them; do not
fix them here.

- [ ] **Step 8: Commit**

```bash
git add src/lib/auth.ts src/middleware.ts src/app/api/auth/me/route.ts __tests__/login-gate.test.ts
git commit -m "feat(auth): the gate asks for a code, and the token says loginVerified

Every sign-in now starts unverified, whatever proved the first factor,
which keeps the property the passkey flow had: SSO authenticates who
someone is and does not stand in for the second factor the PHI routes
require.

The database check that grants the session upgrade is unchanged -- a
refresh is honoured only when a stamp lands at or after this session
began, so a browser still cannot assert its own verification. Only the
ceremony that writes the stamp has changed.

The passkey CredentialsProvider is gone.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 8: The entry page and the login hand-off

**Files:**
- Create: `src/components/auth/CodeGate.tsx`
- Create: `src/app/auth/verify/page.tsx`
- Modify: `src/components/auth/LoginForm.tsx`
- Test: `__tests__/code-gate-render.test.tsx`

**Interfaces:**
- Consumes: the three routes from Task 6; `CODE_LENGTH`, `CODE_TTL_MS`,
  `RESEND_AFTER_MS` from `@/lib/auth-code`; `encodeNext` from
  `@/lib/callback-url`.
- Produces: `CodeGate` (no props; reads `?next=` itself).

- [ ] **Step 1: Write the failing test**

Create `__tests__/code-gate-render.test.tsx`:

```tsx
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CodeGate } from '@/components/auth/CodeGate'

const replace = jest.fn()
const update = jest.fn()
const signOut = jest.fn()

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}))
jest.mock('next-auth/react', () => ({
  useSession: () => ({ update }),
  signOut: (...a: unknown[]) => signOut(...a),
}))
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }))

function mockFetch(handlers: Record<string, { status?: number; body: unknown }>) {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    const key = Object.keys(handlers).find((k) => url.includes(k))
    const h = key ? handlers[key] : { status: 404, body: {} }
    return {
      ok: (h.status ?? 200) < 400,
      status: h.status ?? 200,
      json: async () => h.body,
    } as Response
  }) as unknown as typeof fetch
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.useRealTimers()
})

describe('CodeGate', () => {
  it('skips straight through when the browser is already trusted', async () => {
    mockFetch({ '/api/auth/device/check': { body: { trusted: true } } })
    render(<CodeGate />)

    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('/auth/welcome'))
    // No code was ever requested.
    const calls = (global.fetch as jest.Mock).mock.calls.map((c) => String(c[0]))
    expect(calls.some((u) => u.includes('/api/auth/code/request'))).toBe(false)
  })

  it('requests a code and shows the entry field when the browser is not trusted', async () => {
    mockFetch({
      '/api/auth/device/check': { body: { trusted: false } },
      '/api/auth/code/request': {
        body: { sent: true, expiresAt: new Date(Date.now() + 300000).toISOString(), channels: ['email'] },
      },
    })
    render(<CodeGate />)

    expect(await screen.findByLabelText(/verification code/i)).toBeInTheDocument()
  })

  it('accepts only digits in the field, so a pasted code arrives clean', async () => {
    mockFetch({
      '/api/auth/device/check': { body: { trusted: false } },
      '/api/auth/code/request': {
        body: { sent: true, expiresAt: new Date(Date.now() + 300000).toISOString(), channels: ['email'] },
      },
    })
    render(<CodeGate />)

    const field = (await screen.findByLabelText(/verification code/i)) as HTMLInputElement
    await userEvent.type(field, '12a3b4c5d6')
    expect(field.value).toBe('123456')
  })

  it('sends the code and continues on success', async () => {
    mockFetch({
      '/api/auth/device/check': { body: { trusted: false } },
      '/api/auth/code/request': {
        body: { sent: true, expiresAt: new Date(Date.now() + 300000).toISOString(), channels: ['email'] },
      },
      '/api/auth/code/verify': { body: { verified: true } },
    })
    render(<CodeGate />)

    const field = await screen.findByLabelText(/verification code/i)
    await userEvent.type(field, '123456')
    await userEvent.click(screen.getByRole('button', { name: /confirm/i }))

    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('/auth/welcome'))
  })

  it('tells the member exactly why a wrong code did not work', async () => {
    mockFetch({
      '/api/auth/device/check': { body: { trusted: false } },
      '/api/auth/code/request': {
        body: { sent: true, expiresAt: new Date(Date.now() + 300000).toISOString(), channels: ['email'] },
      },
      '/api/auth/code/verify': {
        status: 400,
        body: { verified: false, reason: 'mismatch', error: 'That code did not match. Please check the digits and try again.' },
      },
    })
    render(<CodeGate />)

    await userEvent.type(await screen.findByLabelText(/verification code/i), '000000')
    await userEvent.click(screen.getByRole('button', { name: /confirm/i }))

    expect(await screen.findByText(/did not match/i)).toBeInTheDocument()
    // It does NOT bounce them away on a wrong code -- they get to try again.
    expect(replace).not.toHaveBeenCalled()
  })

  it('says the code could not be sent rather than waiting on one that is not coming', async () => {
    mockFetch({
      '/api/auth/device/check': { body: { trusted: false } },
      '/api/auth/code/request': { status: 503, body: { error: 'We could not send your code just now.' } },
    })
    render(<CodeGate />)

    expect(await screen.findByText(/could not send your code/i)).toBeInTheDocument()
  })

  it('offers the spam folder, because that is where the next question comes from', async () => {
    mockFetch({
      '/api/auth/device/check': { body: { trusted: false } },
      '/api/auth/code/request': {
        body: { sent: true, expiresAt: new Date(Date.now() + 300000).toISOString(), channels: ['email'] },
      },
    })
    render(<CodeGate />)
    expect(await screen.findByText(/spam/i)).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/code-gate-render.test.tsx`
Expected: FAIL -- "Cannot find module '@/components/auth/CodeGate'".

- [ ] **Step 3: Write `CodeGate`**

Create `src/components/auth/CodeGate.tsx`:

```tsx
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession, signOut } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2, MailCheck, ShieldCheck } from 'lucide-react'
import { CODE_LENGTH, RESEND_AFTER_MS } from '@/lib/auth-code'

type Phase = 'checking' | 'sending' | 'entry' | 'working' | 'undeliverable'

/**
 * The second layer of authentication.
 *
 * A password session lands here before it is allowed anywhere near a
 * dashboard. If the member asked us to remember this browser, the device check
 * satisfies the factor and nothing is sent. Otherwise a six-digit code goes to
 * the address the account already proved it controls.
 *
 * The server -- never this component -- decides whether the factor is
 * satisfied. All this does is collect digits, post them, and refresh the
 * session so middleware can re-read the database.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function CodeGate() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { update } = useSession()

  const [phase, setPhase] = useState<Phase>('checking')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [canResendAt, setCanResendAt] = useState<number>(0)

  // Opaque deep-link marker, forwarded verbatim. /auth/welcome decodes and
  // re-validates it, so this URL never announces the dashboard it will open.
  const nextToken = searchParams.get('next') || ''
  const welcomeUrl = `/auth/welcome${nextToken ? `?next=${nextToken}` : ''}`

  /** Guards against the mount effect running twice under React strict mode. */
  const started = useRef(false)

  const finish = useCallback(async () => {
    await update()
    router.replace(welcomeUrl)
  }, [update, router, welcomeUrl])

  const requestCode = useCallback(async () => {
    setPhase('sending')
    setError(null)
    try {
      const res = await fetch('/api/auth/code/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: 'LOGIN' }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setError(data.error ?? 'We could not send your code just now. Please try again in a moment.')
        setPhase('undeliverable')
        return
      }

      setExpiresAt(new Date(data.expiresAt).getTime())
      setCanResendAt(Date.now() + RESEND_AFTER_MS)
      setPhase('entry')
    } catch {
      setError('We could not reach the server. Please refresh and try again.')
      setPhase('undeliverable')
    }
  }, [])

  // On mount: trusted browser first, a code only if that fails.
  useEffect(() => {
    if (started.current) return
    started.current = true

    ;(async () => {
      try {
        const res = await fetch('/api/auth/device/check', { method: 'POST' })
        if (res.status === 401) {
          router.replace('/auth/c/login')
          return
        }
        const data = await res.json().catch(() => ({ trusted: false }))
        if (data.trusted) {
          await finish()
          return
        }
      } catch {
        // Fall through to the code: an unreachable device check must not
        // strand a member who can still receive a code.
      }
      await requestCode()
    })()
  }, [router, finish, requestCode])

  // The countdown. On zero the half-authenticated session is ended and the
  // member is returned to the login page knowing why, rather than being
  // bounced with no explanation.
  useEffect(() => {
    if (phase !== 'entry' || expiresAt === null) return

    const tick = () => {
      const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left === 0) {
        void signOut({
          callbackUrl: '/auth/c/login?reason=code-expired',
        })
      }
    }

    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [phase, expiresAt])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (code.length !== CODE_LENGTH) {
      setError(`Please enter all ${CODE_LENGTH} digits.`)
      return
    }

    setPhase('working')
    setError(null)
    try {
      const res = await fetch('/api/auth/code/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: 'LOGIN', code, remember: true }),
      })
      const data = await res.json().catch(() => ({}))

      if (res.ok && data.verified) {
        await finish()
        return
      }

      // A wrong code is not a dead end: they stay here and try again.
      setError(data.error ?? 'That code did not work. Please try again.')
      setCode('')
      setPhase('entry')
    } catch {
      setError('We could not reach the server. Please try again.')
      setPhase('entry')
    }
  }

  const busy = phase === 'checking' || phase === 'sending' || phase === 'working'
  const resendAvailable = phase === 'entry' && Date.now() >= canResendAt

  return (
    <div className="min-h-screen mv-gradient-hero flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="rounded-3xl bg-white shadow-2xl shadow-black/20 p-8 sm:p-10">
          <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-mv-mist flex items-center justify-center">
            <MailCheck className="w-7 h-7 text-mv-plum" />
          </div>

          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] font-semibold text-mv-rose mb-3">
              <ShieldCheck className="w-3.5 h-3.5" />
              Step 2 of 2
            </span>

            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum mb-3">
              Enter your code
            </h1>

            <p className="text-sm text-mv-ink/65 leading-relaxed mb-7">
              Your password checked out. We have sent a {CODE_LENGTH}-digit code to your email
              address. If it is not there within a minute, check your spam folder.
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3 mb-5"
            >
              {error}
            </p>
          )}

          {phase === 'undeliverable' ? (
            <Button
              onClick={requestCode}
              className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
            >
              Try again
            </Button>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <div>
                <Label htmlFor="code">Verification code</Label>
                <Input
                  id="code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={CODE_LENGTH}
                  // Digits only, so a pasted "123 456" arrives clean rather
                  // than being refused for its punctuation.
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, CODE_LENGTH))
                  }
                  className="mt-1 text-center text-2xl tracking-[0.5em] font-semibold"
                  disabled={busy}
                />
              </div>

              <Button
                type="submit"
                disabled={busy || code.length !== CODE_LENGTH}
                className="w-full bg-mv-plum hover:bg-mv-plum-soft text-white min-h-[48px]"
              >
                {busy ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {phase === 'checking'
                      ? 'Checking this device...'
                      : phase === 'sending'
                        ? 'Sending your code...'
                        : 'Confirming...'}
                  </>
                ) : (
                  'Confirm and continue'
                )}
              </Button>

              <div className="flex items-center justify-between text-xs text-mv-ink/50">
                <span>
                  {secondsLeft === null
                    ? ''
                    : `Expires in ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`}
                </span>
                <button
                  type="button"
                  onClick={requestCode}
                  disabled={!resendAvailable}
                  className="font-medium text-mv-plum hover:text-mv-rose transition disabled:opacity-40"
                >
                  Send a new code
                </button>
              </div>
            </form>
          )}

          <button
            type="button"
            onClick={() => signOut({ callbackUrl: '/auth/c/login' })}
            className="mt-6 w-full text-center text-xs text-mv-ink/45 hover:text-mv-plum transition"
          >
            Not you? Sign out
          </button>
        </div>

        <p className="text-center text-xs text-mv-mist/50 mt-6 px-6 leading-relaxed">
          MyVow will never ask you for this code. Nobody who calls, emails or messages you needs it.
        </p>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Write the page**

Create `src/app/auth/verify/page.tsx`:

```tsx
import type { Metadata } from 'next'
import { Suspense } from 'react'
import { CodeGate } from '@/components/auth/CodeGate'

export const metadata: Metadata = {
  title: 'Enter your code - MyVow',
  description: 'Second-factor code confirmation before entering your dashboard.',
}

export default function VerifyGatePage() {
  return (
    <Suspense fallback={null}>
      <CodeGate />
    </Suspense>
  )
}
```

- [ ] **Step 5: Rewire `LoginForm`**

In `src/components/auth/LoginForm.tsx`:

1. Delete the import `import { startAuthentication } from '@simplewebauthn/browser'`.
2. Change the lucide import from `{ Loader2, Fingerprint, Building2 }` to
   `{ Loader2, Building2 }`.
3. Replace the `handleSubmit` doc comment with:

```ts
  /**
   * Password is only the first factor. However this resolves, the user is sent
   * to /auth/verify, which checks whether this browser is remembered and asks
   * for a code when it is not.
   */
```

4. Replace the hand-off at the end of `handleSubmit`:

```ts
      // Hand off to the passkey gate -- it decides enrol vs. verify. The
      // destination is resolved from role + host at /auth/welcome; only an
      // opaque deep-link token rides along, never the readable path.
      router.push(`/auth/passkey${stepUpQuery}`)
```

with:

```ts
      // Hand off to the verification gate -- it decides remembered device vs.
      // code. The destination is resolved from role + host at /auth/welcome;
      // only an opaque deep-link token rides along, never the readable path.
      router.push(`/auth/verify${stepUpQuery}`)
```

5. Delete the whole `handlePasskeyLogin` function.
6. Delete the "or" divider `<div className="relative">...</div>` and the
   `Sign in with passkey` `<Button>` that follows it, leaving the submit button
   and the SSO button (keep the divider only if `ssoEnabled` still needs it --
   move it inside the `{ssoEnabled && ...}` block).
7. Change the subtitle `Sign in with your password, then confirm with your
   passkey.` to `Sign in with your password, then confirm with the code we
   send you.`
8. Wire the dormant checkbox. Add `const [remember, setRemember] = useState(true)`
   beside the other state, then on the `remember-me` input add
   `checked={remember}` and `onChange={(e) => setRemember(e.target.checked)}`,
   and change its label text to `Remember this device for 30 days`. Pass the
   choice onward by replacing the hand-off line from step 4 with:

```ts
      router.push(`/auth/verify${stepUpQuery}${stepUpQuery ? '&' : '?'}remember=${remember ? '1' : '0'}`)
```

Then in `CodeGate`, read it and use it in the verify body: add

```ts
  const remember = searchParams.get('remember') !== '0'
```

beside `nextToken`, and change the verify body from `remember: true` to
`remember`.

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx jest __tests__/code-gate-render.test.tsx`
Expected: PASS, all cases.

- [ ] **Step 7: Commit**

```bash
git add src/components/auth/CodeGate.tsx src/app/auth/verify src/components/auth/LoginForm.tsx __tests__/code-gate-render.test.tsx
git commit -m "feat(auth): the code entry page, and a Remember me that means something

The gate checks the remembered browser before it sends anything, so the
low-friction path costs no mail at all. A wrong code is not a dead end:
the member stays on the page, is told which thing went wrong, and tries
again. Only expiry ends the session, and it ends it with a reason on the
login URL rather than an unexplained bounce.

The field keeps digits only, so a pasted \"123 456\" arrives clean instead
of being refused for its punctuation.

LoginForm's \"Remember me\" checkbox has been inert since it was written.
It now decides whether this browser is remembered, which is the only
thing a member could reasonably have thought it meant.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 9: The safety gates follow the rename

Behaviour-preserving, except that these gates now read `stepUpVerifiedAt`,
which a trusted device can never satisfy.

**Files:**
- Modify: `src/lib/reentry.ts`
- Modify: `src/lib/panic.ts:36-45`
- Modify: `src/lib/closed-conversation.ts` (copy at lines 29, 48, 56, 98, 115, 165, 204)
- Modify: `src/lib/account-deletion.ts:108`
- Modify: `src/lib/disclosure-text.ts`
- Modify: `src/app/(main)/chatrestore/chat/page.tsx:22,35,52`
- Modify: `src/app/api/chatrestore/unlock/route.ts:12,23,31`
- Modify: `src/app/api/auth/reset-password/route.ts:53`
- Modify: `src/app/admin/on-demand-pastors/page.tsx:57,146`
- Modify: `src/components/chatrestore/CrisisLock.tsx`
- Modify: `src/components/chatrestore/plan-view.tsx`
- Test: `__tests__/reentry-gate.test.ts` (modify), `__tests__/step-up-parity.test.ts` (create)

**Interfaces:**
- Consumes: `User.stepUpVerifiedAt` (Task 2), `revokeTrustedDevices` (Task 5).
- Produces: `requiresReentry(conversation, stepUpVerifiedAt, now?)` -- same
  signature, renamed parameter.

- [ ] **Step 1: Write the failing test**

Create `__tests__/step-up-parity.test.ts`:

```ts
import { prisma } from '@/lib/prisma'
import { requiresReentry, LOCKED_STATUSES, REENTRY_WINDOW_MS } from '@/lib/reentry'
import { CLOSED_STATUSES } from '@/lib/closed-conversation'
import { checkTrustedDevice, mintTrustedDevice } from '@/lib/trusted-device'

async function makeUser() {
  return prisma.user.create({
    data: {
      email: `parity-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
      password: 'x',
      role: 'MEMBER',
      isActive: true,
    },
    select: { id: true },
  })
}

// The two lists are the same notion of "closed" seen from either side: the
// gate that refuses, and the key that reopens. If they drift, a member can be
// refused on a thread the unlock route will never reopen.
describe('closed means the same thing on both sides', () => {
  it('pins LOCKED_STATUSES to CLOSED_STATUSES', () => {
    expect([...LOCKED_STATUSES].sort()).toEqual([...CLOSED_STATUSES].sort())
  })
})

describe('a trusted device does not reopen counseling', () => {
  it('leaves requiresReentry true after a device satisfies the login factor', async () => {
    const user = await makeUser()
    const token = await mintTrustedDevice(user.id, null)
    const { trusted } = await checkTrustedDevice(user.id, token)
    expect(trusted).toBe(true)

    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { loginVerifiedAt: true, stepUpVerifiedAt: true },
    })
    // The login factor is satisfied...
    expect(row!.loginVerifiedAt).toBeInstanceOf(Date)
    // ...and the gate on a conversation she fled is not.
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, row!.stepUpVerifiedAt?.getTime() ?? null)).toBe(true)
  })
})

describe('requiresReentry still reads only the step-up stamp', () => {
  const NOW = 1_700_000_000_000

  it('is false inside the window', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW - 1000, NOW)).toBe(false)
  })

  it('is true once the stamp ages out', () => {
    expect(
      requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW - REENTRY_WINDOW_MS - 1, NOW)
    ).toBe(true)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/step-up-parity.test.ts`
Expected: FAIL -- `loginVerifiedAt`/`stepUpVerifiedAt` do not yet exist on the
client used by these call sites, or the select throws.

- [ ] **Step 3: Rename through `src/lib/reentry.ts`**

Replace the whole file with:

```ts
/**
 * Conversation states that require a verification code before the chat
 * reopens.
 *
 * The panic control and the safety lock are different decisions -- one the
 * user's, one the system's -- but they close the same door and the same key
 * opens it.
 */
export const LOCKED_STATUSES = ['SUSPENDED_BY_USER', 'LOCKED_BY_SAFETY']

/** How long one verification keeps counseling content open. */
export const REENTRY_WINDOW_MS = 5 * 60 * 1000

/**
 * Whether re-opening this conversation needs a fresh code.
 *
 * Only closed threads are gated -- hidden by the panic control, or locked by
 * the safety pipeline. The decoy screen defends against someone reading over
 * a shoulder; this defends against someone picking the unlocked phone up
 * afterwards. Everything outside counseling stays open, because the user asked
 * not to be signed out -- a panic must cost them their place on screen, not
 * their session.
 *
 * Reads the STEP-UP stamp, never the login one. A remembered browser satisfies
 * the login factor, and if that were enough here then fleeing a screen would
 * cost the member nothing on the very device she fled it on.
 */
export function requiresReentry(
  conversation: { status: string } | null,
  stepUpVerifiedAt: number | null,
  now: number = Date.now()
): boolean {
  if (!conversation) return false
  if (!LOCKED_STATUSES.includes(conversation.status)) return false
  if (stepUpVerifiedAt === null) return true
  // Math.abs so a skewed or forged future timestamp cannot widen the window.
  return Math.abs(now - stepUpVerifiedAt) > REENTRY_WINDOW_MS
}
```

- [ ] **Step 4: Rename through the readers**

Apply these substitutions. Each is `passkeyVerifiedAt` to `stepUpVerifiedAt`
in a `select` and at the call site:

- `src/app/(main)/chatrestore/chat/page.tsx` -- line 22 comment
  (`The passkey check reads User.passkeyVerifiedAt` becomes `The step-up check
  reads User.stepUpVerifiedAt`), line 35 select, line 52 argument.
- `src/app/api/chatrestore/unlock/route.ts` -- line 12 comment (`existing
  step-up ceremony first, which stamps` keeps its shape, field renamed), line
  23 select, line 31 argument.
- `src/app/admin/on-demand-pastors/page.tsx` -- lines 57 and 146.
- `src/lib/account-deletion.ts` line 108 -- `passkeyVerifiedAt: null,` becomes:

```ts
        loginVerifiedAt: null,
        stepUpVerifiedAt: null,
```

- `src/lib/panic.ts` lines 36-45 -- replace the block with:

```ts
  // Invalidate any existing step-up window so returning to counseling
  // strictly requires a fresh verification code. loginVerifiedAt is left
  // alone deliberately: a panic must cost the member her place on screen,
  // not her session.
  try {
    await prisma.user.updateMany({
      where: { id: userId },
      data: { stepUpVerifiedAt: null },
    })
  } catch (err) {
    console.error('[panic] could not clear the step-up window', err)
  }
```

- [ ] **Step 5: Revoke device trust on a password reset**

In `src/app/api/auth/reset-password/route.ts`, replace
`      passkeyVerifiedAt: null,` with:

```ts
      loginVerifiedAt: null,
      stepUpVerifiedAt: null,
```

and after the update that clears the reset token, add:

```ts
  // A password reset exists because the old password may be in someone else's
  // hands. Leaving their browser trusted would make the reset cosmetic.
  await revokeTrustedDevices(user.id)
```

with the import `import { revokeTrustedDevices } from '@/lib/trusted-device'`.

- [ ] **Step 6: Recopy the member-facing strings**

Replace every member-facing "passkey" with "verification code":

- `src/lib/closed-conversation.ts` line 115:
  `'This conversation is paused. Unlock it with your passkey to continue.'`
  becomes
  `'This conversation is paused. Enter a verification code to continue.'`
- `src/lib/closed-conversation.ts` line 204:
  `'Your conversations are paused. Unlock them with your passkey to continue.'`
  becomes
  `'Your conversations are paused. Enter a verification code to continue.'`
- The comments at lines 29, 48, 56, 98 and 165 in the same file: `the passkey
  that reopens a thread` becomes `the code that reopens a thread`; `clears the
  passkey window` becomes `clears the step-up window`; `the existing one -- the
  passkey step-up` becomes `the existing one -- the code step-up`; `the screen
  with the hotlines and the passkey button` becomes `the screen with the
  hotlines and the unlock button`.
- `src/components/chatrestore/CrisisLock.tsx` -- every button label and
  sentence naming a passkey becomes the code wording; the gate it links to is
  now `/auth/verify`.
- `src/components/chatrestore/plan-view.tsx` -- same.
- `src/lib/disclosure-text.ts` -- same, keeping the sentence shape so the
  disclosure version test still recognises the document.

- [ ] **Step 7: Update the existing re-entry suite**

In `__tests__/reentry-gate.test.ts`, change the two comments naming a passkey
(`the passkey tap is the price` becomes `the code is the price`; `when the
passkey assertion is inside the window` becomes `when the verification is
inside the window`). The assertions do not change: the signature is the same.

- [ ] **Step 8: Run the tests to verify they pass**

Run: `npx jest __tests__/step-up-parity.test.ts __tests__/reentry-gate.test.ts __tests__/panic-suspend.test.ts __tests__/closed-conversation-guard.integration.test.ts __tests__/closed-conversation-read.integration.test.ts __tests__/consent.test.ts __tests__/crisis-lock-render.test.tsx`
Expected: PASS. Any failure here is a copy string a suite pins -- update the
suite's expectation to the new wording, not the wording back.

- [ ] **Step 9: Commit**

```bash
git add src/lib/reentry.ts src/lib/panic.ts src/lib/closed-conversation.ts src/lib/account-deletion.ts src/lib/disclosure-text.ts "src/app/(main)/chatrestore/chat/page.tsx" src/app/api/chatrestore/unlock/route.ts src/app/api/auth/reset-password/route.ts src/app/admin/on-demand-pastors/page.tsx src/components/chatrestore/CrisisLock.tsx src/components/chatrestore/plan-view.tsx __tests__/reentry-gate.test.ts __tests__/step-up-parity.test.ts
git commit -m "feat(auth): the safety gates read the step-up stamp, not the login one

Behaviour is unchanged except where it had to change: these gates now read
stepUpVerifiedAt, which a remembered browser can never satisfy. A test
pins that directly -- a device satisfies the login factor and
requiresReentry stays true -- because if it ever stopped being true,
fleeing a screen would cost the member nothing on the device she fled it
on.

A password reset now revokes device trust. The reset exists because the
old password may be in someone else's hands, and leaving their browser
trusted would make it cosmetic.

LOCKED_STATUSES and CLOSED_STATUSES stay pinned to each other, so the gate
that refuses and the key that reopens cannot drift apart.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 10: Delete the passkey system

**Files:**
- Delete: `src/lib/webauthn.ts`, `src/components/auth/PasskeyGate.tsx`,
  `src/app/auth/passkey/page.tsx`, and the whole `src/app/api/auth/passkey/`
  tree (five route files).
- Modify: `package.json`, `scripts/seed-coach.ts`,
  `__tests__/sso-auth0.test.ts`, `__tests__/review-api-access.test.ts`,
  `__tests__/pastoral-supply-access.test.ts`,
  `__tests__/pastoral-supply-page.test.tsx`,
  `src/app/(main)/privacy/page.tsx`, `src/app/(main)/terms/page.tsx`,
  `src/app/(main)/verify-email/page.tsx`,
  `src/app/(main)/reset-password/page.tsx`,
  `src/components/account/AccountSettings.tsx`,
  `src/components/account/DeleteAccountCard.tsx`,
  `src/components/auth/SignInWelcome.tsx`,
  `src/components/ai/Workspace.tsx`,
  `src/components/chatrestore/ChatInterface.tsx`,
  `src/app/api/auth/register/route.ts`, `src/lib/baa-text.ts`,
  `src/lib/conversation-resume.ts`, `src/lib/callback-url.ts`,
  `src/app/api/admin/ai-milestones/route.ts`,
  `src/app/ai/app/page.tsx`, and the four dashboard `chatrestore` pages.

**Interfaces:**
- Consumes: nothing.
- Produces: a repository with no `passkey` or `webauthn` identifier anywhere in
  `src`, `prisma/schema.prisma` or `__tests__`.

- [ ] **Step 1: Write the failing test**

Append to `__tests__/auth-agent-boundary.test.ts` (created in Task 11; if
running tasks in order, create the file now with just this block):

```ts
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === '.next' || entry === '.claude') continue
      walk(full, out)
    } else if (/\.(ts|tsx|prisma)$/.test(entry)) {
      out.push(full)
    }
  }
  return out
}

describe('the passkey system is gone', () => {
  it('leaves no passkey or webauthn identifier in the source tree', () => {
    const offenders = walk('src')
      .concat(['prisma/schema.prisma'])
      .filter((f) => /passkey|webauthn/i.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })

  it('does not depend on @simplewebauthn any more', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
    const deps = { ...pkg.dependencies, ...pkg.devDependencies }
    expect(Object.keys(deps).filter((d) => d.includes('simplewebauthn'))).toEqual([])
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest __tests__/auth-agent-boundary.test.ts`
Expected: FAIL, listing every file still naming a passkey.

- [ ] **Step 3: Delete the files**

```bash
git rm src/lib/webauthn.ts src/components/auth/PasskeyGate.tsx src/app/auth/passkey/page.tsx
git rm -r src/app/api/auth/passkey
```

- [ ] **Step 4: Remove the dependencies**

```bash
npm uninstall @simplewebauthn/browser @simplewebauthn/server
```

- [ ] **Step 5: Work the list the test printed**

For each file the failing test named, replace the passkey reference with the
code wording. These are the shapes you will meet:

- **Member-facing copy** (`privacy/page.tsx`, `terms/page.tsx`,
  `verify-email/page.tsx`, `reset-password/page.tsx`, `AccountSettings.tsx`,
  `DeleteAccountCard.tsx`, `SignInWelcome.tsx`, `baa-text.ts`): "passkey"
  becomes "verification code", and a sentence about a key that never leaves
  the device becomes one about a code that expires in five minutes and that
  MyVow will never ask for.
- **Comments** (`callback-url.ts`, `conversation-resume.ts`,
  `ai-milestones/route.ts`, `register/route.ts`, `Workspace.tsx`,
  `ChatInterface.tsx`, `ai/app/page.tsx`, the four dashboard pages): the
  `/auth/passkey` path becomes `/auth/verify` and "passkey ceremony" becomes
  "code verification".
- **`scripts/seed-coach.ts`**: delete the `passkeyEnabled` and
  `currentChallenge` fields from the seeded `CoachUser` and any
  `Authenticator` creation.
- **`__tests__/sso-auth0.test.ts`**: `passkeyVerified` becomes
  `loginVerified`, and the assertion that SSO does not satisfy the factor
  stays exactly as it is -- it is the property worth keeping.
- **`__tests__/review-api-access.test.ts`,
  `__tests__/pastoral-supply-access.test.ts`,
  `__tests__/pastoral-supply-page.test.tsx`**: `passkeyVerified` becomes
  `loginVerified` in session fixtures; `passkeyVerifiedAt` becomes
  `stepUpVerifiedAt` in database fixtures.

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx jest __tests__/auth-agent-boundary.test.ts`
Expected: PASS -- `offenders` is empty and no `simplewebauthn` dependency
remains.

- [ ] **Step 7: Typecheck and lint**

Run: `npm run typecheck && npm run lint`
Expected: both clean. A lingering `@simplewebauthn` import is the likely
failure; delete it.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "refactor(auth): delete the passkey system

Five routes, the gate component, the relying-party helpers, both
@simplewebauthn packages, and every member-facing sentence promising a key
that never leaves the device. A test walks the source tree and fails on
any surviving passkey or webauthn identifier, so this cannot come back by
halves.

The sentence that replaces the copy is the one that actually protects a
member: the code expires in five minutes, and MyVow will never ask for it.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Task 11: The agent boundary

The spec's answer to "resist a prompt injection that tells an agent to ignore
its instructions": the assistant holds no capability that reaches the auth
path, so there is no instruction that can reach it. This task pins that.

**Files:**
- Modify: `__tests__/auth-agent-boundary.test.ts` (created in Task 10)
- Test: the same file

**Interfaces:**
- Consumes: nothing importable.
- Produces: nothing importable.

**Already verified at planning time, so do not go looking for it:** the
assistant registers **no tools at all**. The model is called from
`src/lib/ai/together.ts` and `src/app/api/chatrestore/chat/route.ts`, and
neither passes a `tools`, `tool_choice` or `function_call` parameter. The only
`tools` string in `src/lib/ai` is an error message about course tools being
unconfigured. So the boundary holds today in its strongest possible form -- not
"the tools are safe" but "there are none" -- and this task's job is to build
the fence that keeps it that way.

**The surface is the model's path, not the namespace.** Scope it to
`src/lib/ai`, `src/app/api/chatrestore/chat` and `src/lib/chatrestore`.
Deliberately NOT all of `src/app/api/chatrestore`: `unlock/route.ts` lives
there and legitimately reads the step-up timestamp, because it is reached by
the member's own session and never by the model. Widening the glob to the
whole namespace makes this test fail on correct code, which teaches whoever
hits it to weaken the test.

- [ ] **Step 1: Confirm the surface is still what planning found**

Run:
```bash
grep -rn "tools:\|tool_choice\|function_call" src/lib/ai src/app/api/chatrestore/chat --include=*.ts
```
Expected: only `agents.ts`'s "AI course tools are not configured" message. If a
tool registry has appeared since, read it before writing the test and add its
module to the surface list.

- [ ] **Step 2: Write the failing test**

Prepend to `__tests__/auth-agent-boundary.test.ts`:

```ts
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

/**
 * Every module on the MODEL's path, read as text.
 *
 * Deliberately not all of src/app/api/chatrestore: unlock/route.ts lives
 * there and legitimately reads the step-up timestamp, because the member's
 * own session reaches it and the model never does. A glob over the whole
 * namespace would fail this test on correct code, and a test that cries wolf
 * gets weakened.
 */
function aiSurfaceFiles(): string[] {
  const roots = ['src/lib/ai', 'src/app/api/chatrestore/chat', 'src/lib/chatrestore']
  const out: string[] = []
  for (const root of roots) {
    try {
      statSync(root)
    } catch {
      continue
    }
    const stack = [root]
    while (stack.length) {
      const dir = stack.pop()!
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry)
        if (statSync(full).isDirectory()) stack.push(full)
        else if (/\.ts$/.test(entry)) out.push(full)
      }
    }
  }
  return out
}

/**
 * The prompt-injection boundary.
 *
 * Prompt injection is not a weakness in an authentication protocol, and no
 * algorithm inside the login flow can repair it. A model that can be talked
 * into misusing a capability is only dangerous if it HOLDS the capability. So
 * the defence is capability, not wording: the assistant cannot reach the auth
 * path, therefore no instruction smuggled into a conversation, a case profile,
 * a scripture note or an uploaded document can reach it either.
 *
 * These tests are the fence. A future tool registration that crosses it fails
 * the build rather than shipping.
 */
describe('the assistant cannot reach the auth path', () => {
  const FORBIDDEN = [
    'auth-code-store',
    'auth-code-delivery',
    'trusted-device',
    'issueCode',
    'verifyCode',
    'mintTrustedDevice',
    'checkTrustedDevice',
    'loginVerifiedAt',
    'stepUpVerifiedAt',
    'signIn(',
  ]

  it.each(FORBIDDEN)('does not reference %s anywhere on the AI surface', (needle) => {
    const offenders = aiSurfaceFiles().filter((f) => readFileSync(f, 'utf8').includes(needle))
    expect(offenders).toEqual([])
  })

  it('never puts a code or a device token in a model prompt', () => {
    const offenders = aiSurfaceFiles().filter((f) => {
      const src = readFileSync(f, 'utf8')
      return /codeHash|tokenHash|AUTH_CODE_PEPPER|TRUSTED_DEVICE_COOKIE/.test(src)
    })
    expect(offenders).toEqual([])
  })

  /**
   * The strongest form of the property, and the one actually true today: the
   * assistant is given no tools, so there is no capability to misuse however
   * persuasive the text in a conversation is. If this ever has to change, the
   * tool added must not be able to reach the auth path, and the FORBIDDEN list
   * above is what checks that.
   */
  it('hands the model no tools at all', () => {
    const offenders = aiSurfaceFiles().filter((f) => {
      const src = readFileSync(f, 'utf8')
      return /\btool_choice\b|\bfunction_call\b|\btools\s*:\s*[[{]/.test(src)
    })
    expect(offenders).toEqual([])
  })
})

describe('the auth path takes no instruction from content', () => {
  it('decides verification from a database row and nothing else', () => {
    const store = readFileSync('src/lib/auth-code-store.ts', 'utf8')
    // The only thing that can return ok:true is a codeMatches against a row
    // this member owns. No branch is reachable from text.
    const okReturns = store.match(/return\s*\{\s*ok:\s*true/g) ?? []
    expect(okReturns).toHaveLength(1)
    expect(store).toContain('codeMatches(raw, live.codeHash)')
  })
})
```

- [ ] **Step 3: Run the test to verify it fails or passes**

Run: `npx jest __tests__/auth-agent-boundary.test.ts`

If it PASSES immediately, the boundary already holds and the test is the fence
that keeps it holding. That is the expected outcome and is not a reason to
weaken the test.

If it FAILS, the assistant surface genuinely references the auth path. Do not
relax the list: move the offending call out of the AI surface into a route that
the member's own session reaches directly, then re-run.

- [ ] **Step 4: Run the whole affected set**

Run:
```bash
npx jest __tests__/auth-code.test.ts __tests__/auth-code-store.integration.test.ts __tests__/auth-code-delivery.test.ts __tests__/trusted-device.integration.test.ts __tests__/auth-code-routes.integration.test.ts __tests__/login-gate.test.ts __tests__/code-gate-render.test.tsx __tests__/step-up-parity.test.ts __tests__/auth-agent-boundary.test.ts __tests__/reentry-gate.test.ts __tests__/panic-suspend.test.ts __tests__/sso-auth0.test.ts __tests__/consent.test.ts __tests__/review-api-access.test.ts __tests__/pastoral-supply-access.test.ts __tests__/pastoral-supply-page.test.tsx __tests__/crisis-lock-render.test.tsx __tests__/closed-conversation-guard.integration.test.ts __tests__/closed-conversation-read.integration.test.ts
```
Expected: all PASS.

- [ ] **Step 5: Run the full suite and compare against baseline**

Run: `npm test 2>&1 | tail -30`

Expected: the same failures as the pre-change baseline and no others. To get
the baseline for any suite that fails, `git stash`, run that suite alone,
`git stash pop`. The suite is not green at HEAD, so a failing suite is only
this work's fault if it passed before.

- [ ] **Step 6: Build**

Run: `npm run build`
Expected: a clean production build.

- [ ] **Step 7: Commit**

```bash
git add __tests__/auth-agent-boundary.test.ts
git commit -m "test(auth): fence the assistant out of the auth path

Prompt injection is not a weakness in an authentication protocol, and no
algorithm inside the login flow can repair it. A model that can be talked
into misusing a capability is only dangerous if it holds the capability.

So this pins the capability, not the wording: nothing on the assistant's
surface references the code store, the device store, either timestamp or a
sign-in, and no code or device token is ever placed in a prompt. There is
therefore no instruction that can be smuggled into a conversation, a case
profile or an uploaded document that reaches the auth path -- the path is
not reachable from where the model runs.

It also pins that exactly one branch in the store can return ok:true, and
that it is the one comparing a code against a row this member owns.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## Self-review

**Spec coverage.** Every section maps to a task: the two-timestamp split to
Task 2; the flow's seven steps to Tasks 3, 4, 6 and 8; friction and
`AUTH_TRUSTED_DEVICE_DAYS` to Task 5; honest failure messages to Task 6's
`explain`; each self-guarding bullet to Tasks 1, 3, 5 and 6; the
prompt-injection boundary to Task 11; the removal list to Task 10; the testing
list to the tasks owning each behaviour. Nothing in the spec is unowned.

**Placeholders.** None. Every code step carries the actual content; no step
says "similar to Task N" or "add error handling".

**Type consistency.** `CodePurpose` is `'LOGIN' | 'STEP_UP'` in Task 3 and the
same literals in Tasks 4, 6 and 8. `VerifyResult['reason']` has the same five
members in Task 3's type, Task 3's tests and Task 6's `explain`.
`checkTrustedDevice` returns `{ trusted, rotated }` in Task 5 and is destructured
that way in Task 6. `deliverCode` takes and receives the same object shape in
Tasks 4 and 6. `requiresReentry` keeps its three-parameter signature, so Task
9's call sites need no reshaping.

**Review Focus coverage.** Formatting on a pasted code is Task 1 Step 1 plus
Task 8's field filter; silent delivery failure is Task 4 and Task 6; the
superseded-code message is Task 3 and Task 6; cross-account cookie replay is
Task 5; the deactivated account is Task 3, both at issue and at redemption.
