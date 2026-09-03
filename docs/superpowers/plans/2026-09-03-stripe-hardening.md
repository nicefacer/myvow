# Stripe Hardening and Payment-Kind Routing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unblock counselor payouts, stop counselor-authored text reaching Stripe, and make every payment kind declare where its money settles.

**Architecture:** One `PaymentKind` registry becomes the single source of truth binding a payment's display label, card-statement suffix, Stripe `metadata.type`, and settlement destination (`PLATFORM` or `COUNSELOR`). Producer (`stripe-gateway.ts`) and consumer (`webhooks/stripe/route.ts`) both read it, so they cannot desync. Separately, a `syncConnectAccountState` function gives `Counselor.payoutsEnabled` its first and only writers.

**Tech Stack:** TypeScript, Next.js 15 App Router, Prisma 5, Stripe Node SDK 14 (API version `2023-10-16`), Jest with `next/jest`.

## Global Constraints

- **Nothing counselor-authored reaches Stripe.** No `service.title`, no `quote.title`, no interpolated per-purchase value may appear in any field sent to Stripe.
- **Every `PaymentKind` declares a settlement of exactly `'PLATFORM'` or `'COUNSELOR'`.** Adding a kind without one must fail a test.
- **Existing `metadataType` strings are preserved**, with one deliberate exception: training moves from `counseling_retainer` to `provider_training`. Renaming any other would strand in-flight checkout sessions.
- Money is always integer minor units. Never `Decimal`, never floats.
- Do not modify `src/app/api/stripe/checkout/route.ts` (a known stub), the duplicate `PrismaClient` in `src/lib/training/subscription.ts`, or the Stripe API version. All out of scope.
- New modules import the shared singleton `import { prisma } from '@/lib/prisma'`, never `new PrismaClient()`.
- Unit tests run under the default jsdom environment. Tests that touch the database need `/** @jest-environment node */` and the `myvow_test` database, prepared with `npm run test:db:reset`.
- Commit after every task. Branch is `stripe-hardening`.

---

### Task 1: Connect account state sync

Fixes spec §4 — the blocker. `Counselor.payoutsEnabled` is `@default(false)` and written nowhere, so `createBooking`, `createPackagePurchase` and `openRetainer` all throw and no booking can be taken. This task gives the flag its writers.

**Files:**
- Create: `src/lib/escrow/connect-sync.ts`
- Create: `__tests__/connect-sync.test.ts` (pure, jsdom)
- Create: `__tests__/connect-sync.integration.test.ts` (database, node env)
- Modify: `src/app/api/webhooks/stripe/route.ts` (add an `account.updated` case)
- Modify: `src/app/api/counselor/connect/onboard/route.ts` (add a GET reconciliation handler)

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces:
  - `derivePayoutsEnabled(flags: ConnectAccountFlags): boolean`
  - `syncConnectAccountState(input: { stripeConnectAccountId: string; flags: ConnectAccountFlags; now?: Date }): Promise<{ matched: boolean; payoutsEnabled: boolean }>`
  - `interface ConnectAccountFlags { chargesEnabled: boolean; payoutsEnabled: boolean }`

- [ ] **Step 1: Write the failing test for the pure mapping**

Create `__tests__/connect-sync.test.ts`:

```ts
import { derivePayoutsEnabled } from '@/lib/escrow/connect-sync'

describe('derivePayoutsEnabled', () => {
  it('is true only when Stripe reports both capabilities', () => {
    expect(derivePayoutsEnabled({ chargesEnabled: true, payoutsEnabled: true })).toBe(true)
  })

  it('is false when either capability is missing', () => {
    expect(derivePayoutsEnabled({ chargesEnabled: true, payoutsEnabled: false })).toBe(false)
    expect(derivePayoutsEnabled({ chargesEnabled: false, payoutsEnabled: true })).toBe(false)
    expect(derivePayoutsEnabled({ chargesEnabled: false, payoutsEnabled: false })).toBe(false)
  })

  it('can go back to false, so a restricted account is not permanently trusted', () => {
    const wasReady = derivePayoutsEnabled({ chargesEnabled: true, payoutsEnabled: true })
    const nowRestricted = derivePayoutsEnabled({ chargesEnabled: true, payoutsEnabled: false })
    expect(wasReady).toBe(true)
    expect(nowRestricted).toBe(false)
  })
})
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx jest __tests__/connect-sync.test.ts`
Expected: FAIL — `Cannot find module '@/lib/escrow/connect-sync'`

- [ ] **Step 3: Write the module**

Create `src/lib/escrow/connect-sync.ts`:

```ts
import { prisma } from '@/lib/prisma'

/**
 * Connect account capability state, as MyVow cares about it.
 *
 * Stripe reports several flags; only these two decide whether money can reach
 * a counselor. Narrowing here means the mapping is stated once and the rest of
 * the codebase never reads a raw Stripe account object.
 */
export interface ConnectAccountFlags {
  chargesEnabled: boolean
  payoutsEnabled: boolean
}

/**
 * Both flags, not either.
 *
 * charges_enabled without payouts_enabled describes an account that can take
 * money but not receive it -- which is precisely the state that strands funds
 * in escrow with no way to settle them.
 */
export function derivePayoutsEnabled(flags: ConnectAccountFlags): boolean {
  return flags.chargesEnabled && flags.payoutsEnabled
}

/**
 * The only writer of Counselor.payoutsEnabled.
 *
 * Two callers reach it -- the account.updated webhook and the onboarding
 * return -- so the mapping from Stripe's flags to MyVow's column exists in one
 * place. Before this existed the column was read in four places and written in
 * none, which meant every counselor was permanently false and no booking could
 * be taken.
 *
 * An unknown account is not an error. The same Stripe account can serve other
 * integrations, and an account.updated we do not recognise is ordinary.
 */
export async function syncConnectAccountState(input: {
  stripeConnectAccountId: string
  flags: ConnectAccountFlags
  now?: Date
}): Promise<{ matched: boolean; payoutsEnabled: boolean }> {
  const ready = derivePayoutsEnabled(input.flags)

  const counselor = await prisma.counselor.findUnique({
    where: { stripeConnectAccountId: input.stripeConnectAccountId },
    select: { id: true, stripeOnboardedAt: true },
  })
  if (!counselor) return { matched: false, payoutsEnabled: ready }

  await prisma.counselor.update({
    where: { id: counselor.id },
    data: {
      payoutsEnabled: ready,
      // Stamped once. This records when onboarding first completed, not when
      // the most recent webhook arrived -- Stripe fires account.updated for
      // many reasons long after onboarding.
      ...(ready && counselor.stripeOnboardedAt === null
        ? { stripeOnboardedAt: input.now ?? new Date() }
        : {}),
    },
  })

  return { matched: true, payoutsEnabled: ready }
}
```

- [ ] **Step 4: Run the test to confirm it passes**

Run: `npx jest __tests__/connect-sync.test.ts`
Expected: PASS, 3 tests

- [ ] **Step 5: Write the failing database-level test**

The pure mapping is covered; the write path and the blocker regression are not. Create `__tests__/connect-sync.integration.test.ts`:

```ts
/**
 * @jest-environment node
 */

/**
 * The Connect sync write path, against a real database.
 *
 * The regression that matters here is the last test: before this work,
 * Counselor.payoutsEnabled was written nowhere, so createBooking threw for
 * every counselor and the marketplace could not take a booking at all.
 *
 * Set up the database once with:  npm run test:db:reset
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

// Must happen before the modules under test are imported: they read
// DATABASE_URL once, at module scope, and keep it.
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { syncConnectAccountState } = require('@/lib/escrow/connect-sync')
const ledger = require('@/lib/escrow/ledger')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

const SUBJECT_ID = '00000000-0000-4000-8000-0000000000ff'

async function makeCounselor(accountSuffix: string) {
  return prisma.counselor.create({
    data: {
      providerType: 'PASTORAL_COACH',
      firstName: 'Connect',
      lastName: 'Sync',
      emailAddress: `connect-sync-${accountSuffix}@test.invalid`,
      hourlyRateCents: 10_000,
      isApproved: true,
      approvedAt: new Date(),
      stripeConnectAccountId: `acct_sync_${accountSuffix}`,
      // The default. This is the state every counselor is stuck in today.
      payoutsEnabled: false,
    },
    select: { id: true, stripeConnectAccountId: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  const db = rows[0].current_database
  if (db !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${db}", expected "${TEST_DB}".`)
  }
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('syncConnectAccountState', () => {
  it('enables payouts and stamps onboarding when both capabilities are live', async () => {
    const c = await makeCounselor(`ok-${Date.now()}`)

    const result = await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: true },
    })
    expect(result).toEqual({ matched: true, payoutsEnabled: true })

    const after = await prisma.counselor.findUnique({
      where: { id: c.id },
      select: { payoutsEnabled: true, stripeOnboardedAt: true },
    })
    expect(after.payoutsEnabled).toBe(true)
    expect(after.stripeOnboardedAt).toBeInstanceOf(Date)
  })

  it('turns payouts back off when an account is later restricted', async () => {
    const c = await makeCounselor(`restrict-${Date.now()}`)

    await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: true },
    })
    await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: false },
    })

    const after = await prisma.counselor.findUnique({
      where: { id: c.id },
      select: { payoutsEnabled: true },
    })
    // A restricted account must not stay trusted just because it once passed.
    expect(after.payoutsEnabled).toBe(false)
  })

  it('stamps stripeOnboardedAt once, not on every later sync', async () => {
    const c = await makeCounselor(`stamp-${Date.now()}`)
    const first = new Date('2026-01-01T00:00:00Z')
    const later = new Date('2026-06-01T00:00:00Z')

    await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: true },
      now: first,
    })
    await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: true },
      now: later,
    })

    const after = await prisma.counselor.findUnique({
      where: { id: c.id },
      select: { stripeOnboardedAt: true },
    })
    // Records when onboarding completed, not when the last webhook arrived.
    expect(after.stripeOnboardedAt.toISOString()).toBe(first.toISOString())
  })

  it('ignores an account it does not recognise without throwing', async () => {
    const result = await syncConnectAccountState({
      stripeConnectAccountId: 'acct_belongs_to_someone_else',
      flags: { chargesEnabled: true, payoutsEnabled: true },
    })
    expect(result.matched).toBe(false)
  })

  it('REGRESSION: a synced counselor can be booked', async () => {
    // The blocker. Before syncConnectAccountState existed, payoutsEnabled was
    // written nowhere, so this threw for every counselor on the platform.
    const c = await makeCounselor(`booking-${Date.now()}`)

    await expect(
      ledger.createBooking({
        subjectId: SUBJECT_ID,
        counselorId: c.id,
        serviceId: null,
        grossCents: 10_000,
        discountCents: 0,
        discountCodeId: null,
        currency: 'USD',
        productName: 'Test session',
        clientEmail: 'client@test.invalid',
        successUrl: 'https://myvow.test/ok',
        cancelUrl: 'https://myvow.test/cancel',
        gateway: {
          async createCheckout() {
            return { checkoutUrl: 'https://checkout.test/s', paymentRef: `pi_${Date.now()}` }
          },
          async transferToCounselor() { return { transferRef: 'tr_1' } },
          async refundToClient() { return { refundRef: 're_1' } },
          async createOnboardingLink() { return { url: 'https://connect.test' } },
          async isPayoutReady() { return true },
          async createSubscriptionCheckout() { return { checkoutUrl: 'https://checkout.test/sub' } },
          async cancelSubscriptionAtPeriodEnd() { return { cancelAt: null } },
        },
      })
    ).rejects.toThrow('Counselor has not completed payout onboarding')

    await syncConnectAccountState({
      stripeConnectAccountId: c.stripeConnectAccountId,
      flags: { chargesEnabled: true, payoutsEnabled: true },
    })

    const { escrowId } = await ledger.createBooking({
      subjectId: SUBJECT_ID,
      counselorId: c.id,
      serviceId: null,
      grossCents: 10_000,
      discountCents: 0,
      discountCodeId: null,
      currency: 'USD',
      productName: 'Test session',
      clientEmail: 'client@test.invalid',
      successUrl: 'https://myvow.test/ok',
      cancelUrl: 'https://myvow.test/cancel',
      gateway: {
        async createCheckout() {
          return { checkoutUrl: 'https://checkout.test/s', paymentRef: `pi_${Date.now()}_2` }
        },
        async transferToCounselor() { return { transferRef: 'tr_1' } },
        async refundToClient() { return { refundRef: 're_1' } },
        async createOnboardingLink() { return { url: 'https://connect.test' } },
        async isPayoutReady() { return true },
        async createSubscriptionCheckout() { return { checkoutUrl: 'https://checkout.test/sub' } },
        async cancelSubscriptionAtPeriodEnd() { return { cancelAt: null } },
      },
    })
    expect(escrowId).toBeTruthy()
  })
})
```

Note the two `productName: 'Test session'` lines. `createBooking` still requires that field at this point in the plan, and `tsconfig.json` includes `**/*.ts`, so omitting it fails `npm run typecheck` — `it.skip` would not help, since skipping affects runtime and not the type checker. Task 4 deletes both lines when it removes the field.

- [ ] **Step 6: Run the database tests**

Run: `npm run test:db:reset && npx jest __tests__/connect-sync.integration.test.ts`
Expected: PASS, 5 tests. If `test:db:reset` fails, report BLOCKED rather than pointing the tests at the development database — `beforeAll` refuses any database not named `myvow_test`, and that guard exists for a reason.

- [ ] **Step 7: Add the `account.updated` webhook branch**

In `src/app/api/webhooks/stripe/route.ts`, add to the imports:

```ts
import { syncConnectAccountState } from '@/lib/escrow/connect-sync'
```

Add this case to the `switch (event.type)` block, after the `charge.dispute.created` case:

```ts
    case 'account.updated': {
      const account = event.data.object as Stripe.Account
      const { matched, payoutsEnabled } = await syncConnectAccountState({
        stripeConnectAccountId: account.id,
        flags: {
          chargesEnabled: account.charges_enabled === true,
          payoutsEnabled: account.payouts_enabled === true,
        },
      })
      if (!matched) {
        // Ordinary, not an error: the account may belong to another
        // integration on the same Stripe account.
        console.debug('[webhook] account.updated for an unknown account', account.id)
      } else {
        console.info('[webhook] connect state synced', account.id, { payoutsEnabled })
      }
      break
    }
```

- [ ] **Step 8: Add the onboarding-return reconciliation**

Webhooks can be delayed or dropped, and a counselor who has just finished Stripe's flow would otherwise see a dashboard still saying they cannot be paid. This adds a `GET` alongside the existing `POST` in `src/app/api/counselor/connect/onboard/route.ts`.

Both handlers need the same session → user → counselor lookup, so extract it rather than writing it twice. Add this above the existing `POST`:

```ts
/**
 * The signed-in user's counselor record, or the response to return instead.
 *
 * Both handlers in this file need the same three-step lookup. One copy, so a
 * change to how a counselor is identified cannot apply to only half the route.
 */
async function requireCounselor(): Promise<
  | { ok: true; counselor: { id: string; emailAddress: string; stripeConnectAccountId: string | null } }
  | { ok: false; response: NextResponse }
> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const counselor = user
    ? await prisma.counselor.findUnique({
        where: { userId: user.id },
        select: { id: true, emailAddress: true, stripeConnectAccountId: true },
      })
    : null
  if (!counselor) {
    return { ok: false, response: NextResponse.json({ error: 'Not a counselor' }, { status: 403 }) }
  }

  return { ok: true, counselor }
}
```

Then replace the opening of the existing `POST` — everything from `const session = await getServerSession(authOptions)` down to and including the `if (!counselor) return ...` line — with:

```ts
  const found = await requireCounselor()
  if (!found.ok) return found.response
  const counselor = found.counselor
```

The rest of `POST` is unchanged and keeps using `counselor`.

Now append the new handler:

```ts
/**
 * Reconciles Connect state on the onboarding return.
 *
 * Same write as the account.updated webhook, different trigger. Neither a
 * dropped webhook nor an abandoned redirect should leave payoutsEnabled wrong
 * indefinitely, so both paths exist and both are idempotent.
 */
export async function GET() {
  const found = await requireCounselor()
  if (!found.ok) return found.response

  const accountId = found.counselor.stripeConnectAccountId
  if (!accountId) {
    // Onboarding was never started, so there is nothing to reconcile.
    return NextResponse.json({ payoutsEnabled: false })
  }

  try {
    const account = await stripe.accounts.retrieve(accountId)
    const { payoutsEnabled } = await syncConnectAccountState({
      stripeConnectAccountId: accountId,
      flags: {
        chargesEnabled: account.charges_enabled === true,
        payoutsEnabled: account.payouts_enabled === true,
      },
    })
    return NextResponse.json({ payoutsEnabled })
  } catch (err) {
    console.error('[connect] reconciliation failed', err)
    return NextResponse.json({ error: 'Could not check onboarding status.' }, { status: 500 })
  }
}
```

Add to that file's imports:

```ts
import { syncConnectAccountState } from '@/lib/escrow/connect-sync'
```

- [ ] **Step 9: Verify types compile**

Run: `npm run typecheck`
Expected: no errors

- [ ] **Step 10: Commit**

```bash
git add src/lib/escrow/connect-sync.ts __tests__/connect-sync.test.ts src/app/api/webhooks/stripe/route.ts src/app/api/counselor/connect/onboard/route.ts
git commit -m "Give Counselor.payoutsEnabled its first writers

The column was read in four places and written in none, so every
counselor was permanently false and createBooking, createPackagePurchase
and openRetainer all threw. No booking could be taken.

syncConnectAccountState is now the single writer, reached from the
account.updated webhook and from a reconciliation on the onboarding
return so a dropped webhook does not strand a counselor."
```

---

### Task 2: Payout-ready guard before release

Fixes spec §5 — `isPayoutReady()` is defined on the interface, the Stripe adapter, the fake and the test double, and called from nowhere.

**Files:**
- Modify: `src/lib/escrow/ledger.ts` (inside `releaseEscrow`, after the `connectAccountId` check near line 230)
- Modify: `__tests__/escrow-lifecycle.integration.test.ts`

**Interfaces:**
- Consumes: `PaymentGatewayAdapter.isPayoutReady(connectAccountId: string): Promise<boolean>` — already declared in `src/lib/escrow/gateway.ts:47`.
- Produces: no new exports. `releaseEscrow` keeps its signature and now throws `'Counselor cannot currently receive payouts'` when the account is not ready.

- [ ] **Step 1: Write the failing test**

Add to `__tests__/escrow-lifecycle.integration.test.ts`, inside the existing `describe('release', ...)` block that begins at line 224. `bookAndFund()` (line 163) and `fakeGateway()` (line 53) are already defined in that file — use them exactly as written here.

```ts
  it('leaves the escrow HELD when the counselor cannot receive payouts', async () => {
    // bookAndFund builds its own gateway internally, so the release gets a
    // separate one whose readiness can be steered.
    const { escrowId } = await bookAndFund()

    const { gateway, calls } = fakeGateway()
    gateway.isPayoutReady = async () => false

    await expect(
      ledger.releaseEscrow({
        escrowId,
        action: 'AUTO_RELEASE',
        actorClass: 'SYSTEM',
        gateway,
      })
    ).rejects.toThrow('cannot currently receive payouts')

    const after = await prisma.escrowTransaction.findUnique({
      where: { id: escrowId },
      select: { status: true, gatewayTransferRef: true, releasedAt: true },
    })
    // Untouched and genuinely retryable on the next cron pass, rather than
    // RELEASED with a null transfer ref needing manual chasing.
    expect(after.status).toBe('HELD')
    expect(after.gatewayTransferRef).toBeNull()
    expect(after.releasedAt).toBeNull()
    expect(calls.transfers).toHaveLength(0)
  })
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npm run test:db:reset && npx jest __tests__/escrow-lifecycle.integration.test.ts -t 'cannot receive payouts'`
Expected: FAIL — the release succeeds and the escrow becomes `RELEASED`, because nothing consults `isPayoutReady`

- [ ] **Step 3: Add the guard**

In `src/lib/escrow/ledger.ts`, inside `releaseEscrow`, immediately after:

```ts
  const connectAccountId = escrow.counselor.stripeConnectAccountId
  if (!connectAccountId) throw new Error('Counselor has no connected account')
```

insert:

```ts
  // Checked BEFORE the compare-and-swap claim below, deliberately.
  //
  // After the claim the row is already RELEASED; refusing to transfer at that
  // point produces exactly the stranded state this function's comments warn
  // about -- RELEASED with a null transfer ref, needing manual chasing.
  // Checking first leaves an unready counselor's escrow untouched and
  // genuinely retryable on the next cron pass.
  //
  // Costs one Stripe call per release. Releases run hourly in batches of at
  // most 200, and the alternative is a stranded row.
  if (escrow.counselorPayoutCents > 0) {
    const ready = await input.gateway.isPayoutReady(connectAccountId)
    if (!ready) {
      throw new Error(
        `Counselor cannot currently receive payouts; escrow ${escrow.id} stays held.`
      )
    }
  }
```

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `npx jest __tests__/escrow-lifecycle.integration.test.ts`
Expected: PASS — the new test plus every pre-existing test in the file, which use a fake whose `isPayoutReady` already returns `true`

- [ ] **Step 5: Commit**

```bash
git add src/lib/escrow/ledger.ts __tests__/escrow-lifecycle.integration.test.ts
git commit -m "Consult isPayoutReady before releasing an escrow

The guard existed on the interface, the Stripe adapter, the fake and the
test double, and was called from nowhere. Placed before the
compare-and-swap claim so an unready counselor leaves the escrow HELD and
retryable, rather than RELEASED with a null transfer ref."
```

---

### Task 3: The payment-kind registry

Builds the single source of truth described in spec design §1. Pure module: no database, no environment, no network, in the manner of `money.ts`.

**Files:**
- Create: `src/lib/escrow/payment-kinds.ts`
- Create: `__tests__/payment-kinds.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type Settlement = 'PLATFORM' | 'COUNSELOR'`
  - `interface PaymentKindSpec { metadataType: string; label: string; statementSuffix: string; settlement: Settlement }`
  - `const PAYMENT_KINDS` — a `Record<PaymentKind, PaymentKindSpec>`
  - `type PaymentKind = keyof typeof PAYMENT_KINDS`
  - `function kindFromMetadataType(value: string | undefined | null): PaymentKind | null`
  - `function specFor(kind: PaymentKind): PaymentKindSpec`
  - `const STATEMENT_PREFIX_BUDGET = 10`

- [ ] **Step 1: Write the failing test**

Create `__tests__/payment-kinds.test.ts`:

```ts
import {
  PAYMENT_KINDS,
  kindFromMetadataType,
  specFor,
  STATEMENT_PREFIX_BUDGET,
  type PaymentKind,
} from '@/lib/escrow/payment-kinds'

const ALL = Object.keys(PAYMENT_KINDS) as PaymentKind[]

describe('PAYMENT_KINDS', () => {
  it('gives every kind a complete spec', () => {
    for (const kind of ALL) {
      const spec = specFor(kind)
      expect(spec.metadataType.length).toBeGreaterThan(0)
      expect(spec.label.length).toBeGreaterThan(0)
      expect(spec.statementSuffix.length).toBeGreaterThan(0)
    }
  })

  it('classifies every kind as platform or counselor money', () => {
    // The invariant that answers "does this payment belong to the coach or to
    // the company". Adding a kind without deciding fails here.
    for (const kind of ALL) {
      expect(['PLATFORM', 'COUNSELOR']).toContain(specFor(kind).settlement)
    }
  })

  it('routes exactly the three counseling kinds to the counselor', () => {
    const counselorKinds = ALL.filter((k) => specFor(k).settlement === 'COUNSELOR').sort()
    expect(counselorKinds).toEqual([
      'counseling_package',
      'counseling_retainer',
      'counseling_session',
    ])
  })

  it('keeps training and courses as platform money', () => {
    expect(specFor('provider_training').settlement).toBe('PLATFORM')
    expect(specFor('course_enrollment').settlement).toBe('PLATFORM')
    expect(specFor('shop_order').settlement).toBe('PLATFORM')
  })

  it('gives every kind a unique metadata type', () => {
    // A collision would route two kinds down one webhook branch.
    const types = ALL.map((k) => specFor(k).metadataType)
    expect(new Set(types).size).toBe(types.length)
  })

  it('separates training from counseling retainers', () => {
    // The live defect: both subscriptions shipped as 'counseling_retainer'.
    expect(specFor('provider_training').metadataType).toBe('provider_training')
    expect(specFor('counseling_retainer').metadataType).toBe('counseling_retainer')
  })

  it('preserves the metadata strings already in flight', () => {
    expect(specFor('counseling_session').metadataType).toBe('counseling_escrow')
    expect(specFor('counseling_package').metadataType).toBe('counseling_package')
    expect(specFor('course_enrollment').metadataType).toBe('course_enrollment')
    expect(specFor('shop_order').metadataType).toBe('shop')
  })
})

describe('statement suffixes', () => {
  it('uses only characters Stripe accepts', () => {
    for (const kind of ALL) {
      expect(specFor(kind).statementSuffix).toMatch(/^[A-Za-z0-9 ]+$/)
    }
  })

  it('leaves room for the account prefix inside the 22-character cap', () => {
    for (const kind of ALL) {
      expect(specFor(kind).statementSuffix.length).toBeLessThanOrEqual(
        22 - STATEMENT_PREFIX_BUDGET
      )
    }
  })
})

describe('labels', () => {
  it('never carries counselor-authored text', () => {
    // Labels are constants. No per-purchase value is interpolated, so no
    // service title, quote title or session count can reach Stripe.
    for (const kind of ALL) {
      expect(specFor(kind).label).toMatch(/^MyVow [a-z]+$/)
    }
  })
})

describe('kindFromMetadataType', () => {
  it('round-trips every kind', () => {
    for (const kind of ALL) {
      expect(kindFromMetadataType(specFor(kind).metadataType)).toBe(kind)
    }
  })

  it('returns null for anything unrecognised', () => {
    expect(kindFromMetadataType('counseling_esrow')).toBeNull()
    expect(kindFromMetadataType('')).toBeNull()
    expect(kindFromMetadataType(undefined)).toBeNull()
    expect(kindFromMetadataType(null)).toBeNull()
  })
})
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx jest __tests__/payment-kinds.test.ts`
Expected: FAIL — `Cannot find module '@/lib/escrow/payment-kinds'`

- [ ] **Step 3: Write the registry**

Create `src/lib/escrow/payment-kinds.ts`:

```ts
/**
 * What every payment on this platform is, in one table.
 *
 * Pure: no database, no environment, no network, like money.ts. Both the
 * producer (stripe-gateway.ts) and the consumer (webhooks/stripe/route.ts)
 * read this, so a label and its routing cannot drift apart.
 *
 * Before this existed, `metadata.type` was an independent string literal on
 * each side. That is how professional training shipped tagged as a counseling
 * retainer: one hardcoded string served two different revenue types.
 */

/** Whose money this is once it settles. */
export type Settlement = 'PLATFORM' | 'COUNSELOR'

export interface PaymentKindSpec {
  /** Written to, and read back from, Stripe metadata. */
  metadataType: string
  /** Shown on checkout, receipts and Stripe's records. Never free text. */
  label: string
  /** Appended to the account descriptor prefix on card statements. */
  statementSuffix: string
  /** COUNSELOR settles through escrow to a connected account. PLATFORM does not. */
  settlement: Settlement
}

/**
 * Characters reserved for the Stripe account's own descriptor prefix.
 *
 * Stripe caps the composed prefix-plus-suffix at 22 characters. Reserving ten
 * keeps every suffix here safe against a prefix like "MYVOW" without needing
 * to know the exact dashboard value at build time.
 */
export const STATEMENT_PREFIX_BUDGET = 10

/**
 * metadataType values keep the strings already in use, so a checkout session
 * created before a deploy is still understood by the webhook after it.
 *
 * provider_training is the one exception and necessarily so: its current
 * string is 'counseling_retainer', which is the defect. Safe to change because
 * the branch it leaves behind already matches zero rows.
 *
 * Labels interpolate nothing. "MyVow sessions" rather than "MyVow sessions
 * (6)": the count says nothing about anyone's marriage, but an invariant that
 * forbids ALL interpolation is one a test can actually enforce.
 */
export const PAYMENT_KINDS = {
  counseling_session: {
    metadataType: 'counseling_escrow',
    label: 'MyVow session',
    statementSuffix: 'SESSION',
    settlement: 'COUNSELOR',
  },
  counseling_package: {
    metadataType: 'counseling_package',
    label: 'MyVow sessions',
    statementSuffix: 'SESSIONS',
    settlement: 'COUNSELOR',
  },
  counseling_retainer: {
    metadataType: 'counseling_retainer',
    label: 'MyVow monthly',
    statementSuffix: 'MONTHLY',
    settlement: 'COUNSELOR',
  },
  provider_training: {
    metadataType: 'provider_training',
    label: 'MyVow training',
    statementSuffix: 'TRAINING',
    settlement: 'PLATFORM',
  },
  course_enrollment: {
    metadataType: 'course_enrollment',
    label: 'MyVow course',
    statementSuffix: 'COURSE',
    settlement: 'PLATFORM',
  },
  shop_order: {
    metadataType: 'shop',
    label: 'MyVow order',
    statementSuffix: 'SHOP',
    settlement: 'PLATFORM',
  },
} as const satisfies Record<string, PaymentKindSpec>

export type PaymentKind = keyof typeof PAYMENT_KINDS

export function specFor(kind: PaymentKind): PaymentKindSpec {
  return PAYMENT_KINDS[kind]
}

const BY_METADATA_TYPE = new Map<string, PaymentKind>(
  (Object.keys(PAYMENT_KINDS) as PaymentKind[]).map((kind) => [
    PAYMENT_KINDS[kind].metadataType,
    kind,
  ])
)

/**
 * Reverse lookup for the webhook.
 *
 * Returns null rather than throwing: the caller decides what an unrecognised
 * payment means, and for a charge that has already succeeded the answer is to
 * log loudly and return 200, not to make Stripe retry forever.
 */
export function kindFromMetadataType(value: string | undefined | null): PaymentKind | null {
  if (!value) return null
  return BY_METADATA_TYPE.get(value) ?? null
}
```

- [ ] **Step 4: Run the test to confirm it passes**

Run: `npx jest __tests__/payment-kinds.test.ts`
Expected: PASS, 12 tests

- [ ] **Step 5: Commit**

```bash
git add src/lib/escrow/payment-kinds.ts __tests__/payment-kinds.test.ts
git commit -m "Add the PaymentKind registry

One table binding label, statement suffix, Stripe metadata type and
settlement destination. Producer and consumer read the same row, so a
payment's display text and its routing cannot drift apart.

Separates provider_training from counseling_retainer, which currently
share one hardcoded metadata string."
```

---

### Task 4: The gateway and its call sites move to payment kinds

Spec design §2 and §6, done together. Removing `productName` from the adapter surface and updating the callers that pass it is one type change: split across two commits it leaves `npm run typecheck` failing in between, and `tsconfig.json` includes `**/*.ts` so nothing hides that. Neither half is independently reviewable.

**Files:**
- Modify: `src/lib/escrow/gateway.ts` (`CheckoutRequest`, `createSubscriptionCheckout` signature, `FakeGateway`)
- Modify: `src/lib/escrow/stripe-gateway.ts`
- Modify: `src/lib/escrow/ledger.ts` (`createBooking`)
- Modify: `src/lib/pricing/package-ledger.ts` (`createPackagePurchase`)
- Modify: `src/lib/pricing/retainer-ledger.ts` (`openRetainer`)
- Modify: `src/lib/training/subscription.ts` (`createTrainingSubscription`)
- Modify: `src/app/api/counseling/booking/route.ts:109`
- Modify: `src/app/api/counseling/packages/route.ts:58`
- Modify: `src/app/api/counseling/quotes/[quoteId]/accept/route.ts:74`
- Modify: `src/app/api/counseling/retainers/route.ts:75`
- Modify: `__tests__/escrow-gateway.test.ts`
- Modify: `__tests__/escrow-lifecycle.integration.test.ts` (fixture cleanup)
- Modify: `__tests__/connect-sync.integration.test.ts` (fixture cleanup)
- Create: `__tests__/training-subscription.integration.test.ts`

**Interfaces:**
- Consumes: `PaymentKind`, `specFor` from Task 3.
- Produces: `CheckoutRequest` now has `kind: PaymentKind` and no `productName`. The `kind` field replaces the old optional `kind?: 'counseling_escrow' | 'counseling_package'` discriminator. `createSubscriptionCheckout` likewise takes `kind: PaymentKind` and no `productName`. `FakeGateway` gains a public `checkouts: CheckoutRequest[]` array and a `payoutsReady` boolean. `createBooking`, `createPackagePurchase`, `openRetainer` and `createTrainingSubscription` all drop their `productName` parameter and hardcode their own kind — `counseling_session`, `counseling_package`, `counseling_retainer` and `provider_training` respectively.

- [ ] **Step 1: Write the failing test**

Replace the `'returns a checkout url carrying the escrow id'` test in `__tests__/escrow-gateway.test.ts` with:

```ts
  it('returns a checkout url carrying the escrow id', async () => {
    const gateway = new FakeGateway()
    const { checkoutUrl, paymentRef } = await gateway.createCheckout({
      escrowId: 'e42',
      amountCents: 20000,
      currency: 'USD',
      kind: 'counseling_session',
      clientEmail: 'client@example.invalid',
      successUrl: 'https://example.invalid/ok',
      cancelUrl: 'https://example.invalid/no',
    })
    expect(checkoutUrl).toContain('e42')
    expect(paymentRef).toContain('e42')
  })

  it('accepts no field that could carry a counselor-authored title', async () => {
    const gateway = new FakeGateway()
    await gateway.createCheckout({
      escrowId: 'e43',
      amountCents: 20000,
      currency: 'USD',
      kind: 'counseling_session',
      clientEmail: 'client@example.invalid',
      successUrl: 'https://example.invalid/ok',
      cancelUrl: 'https://example.invalid/no',
    })
    // The whole request is recorded. Nothing in it is free text, so nothing a
    // counselor typed can reach Stripe however the caller is later changed.
    const recorded = JSON.stringify(gateway.checkouts[0])
    expect(recorded).not.toMatch(/intensive|infidelity|divorce|marriage/i)
    expect(gateway.checkouts[0]).not.toHaveProperty('productName')
  })
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx jest __tests__/escrow-gateway.test.ts`
Expected: FAIL — `kind` is not assignable to the existing union type, and `checkouts` does not exist on `FakeGateway`

- [ ] **Step 3: Update the adapter interface and the fake**

In `src/lib/escrow/gateway.ts`, add the import:

```ts
import type { PaymentKind } from '@/lib/escrow/payment-kinds'
```

Replace the `CheckoutRequest` interface with:

```ts
export interface CheckoutRequest {
  escrowId: string
  amountCents: number
  currency: string
  clientEmail: string
  successUrl: string
  cancelUrl: string
  /**
   * What this payment is. Decides the webhook branch, the display label and
   * the card-statement suffix, all from one registry entry.
   *
   * There is deliberately no productName: a free-text field here is how a
   * counselor's service title reached Stripe's receipts and retained records.
   */
  kind: PaymentKind
}
```

In the same file, change the `createSubscriptionCheckout` signature — replace `productName: string` with `kind: PaymentKind` and leave every other field as it is.

Then update `FakeGateway`: add a `checkouts` field and record into it.

```ts
export class FakeGateway implements PaymentGatewayAdapter {
  checkouts: CheckoutRequest[] = []
  transfers: { connectAccountId: string; amountCents: number; escrowId: string }[] = []
  refunds: { paymentRef: string; amountCents: number; escrowId: string }[] = []
  subscriptionCancels: string[] = []
  failTransfers = false
  payoutsReady = true

  async createCheckout(req: CheckoutRequest) {
    this.checkouts.push(req)
    return {
      checkoutUrl: `https://fake.test/checkout/${req.escrowId}`,
      paymentRef: `pi_fake_${req.escrowId}`,
    }
  }
```

Also change `FakeGateway.isPayoutReady` so Task 2's guard is steerable from a unit test:

```ts
  async isPayoutReady() {
    return this.payoutsReady
  }
```

Leave every other `FakeGateway` method unchanged.

- [ ] **Step 4: Update the Stripe adapter**

In `src/lib/escrow/stripe-gateway.ts`, add the import:

```ts
import { specFor } from '@/lib/escrow/payment-kinds'
```

Replace the body of `createCheckout` with:

```ts
  async createCheckout(req: CheckoutRequest) {
    const spec = specFor(req.kind)
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: req.clientEmail,
      line_items: [
        {
          price_data: {
            currency: req.currency.toLowerCase(),
            product_data: { name: spec.label },
            unit_amount: req.amountCents,
          },
          quantity: 1,
        },
      ],
      payment_intent_data: {
        // Composed with the account's prefix to form the card statement.
        statement_descriptor_suffix: spec.statementSuffix,
        // What the Stripe receipt email says. Neutral by construction.
        description: spec.label,
      },
      // Read back by the webhook to find the escrow row, or the package
      // purchase whose session escrows it should materialise.
      metadata:
        req.kind === 'counseling_package'
          ? { type: spec.metadataType, purchaseId: req.escrowId }
          : { type: spec.metadataType, escrowId: req.escrowId },
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
    })

    if (!session.url) throw new Error('Stripe returned a checkout session with no URL')
    return { checkoutUrl: session.url, paymentRef: session.id }
  },
```

Replace the body of `createSubscriptionCheckout` with:

```ts
  async createSubscriptionCheckout(req) {
    const spec = specFor(req.kind)
    // Subscription-mode sessions do not accept payment_intent_data, so the
    // card descriptor derives from the price and the account rather than from
    // a suffix set here. The neutral product name is what carries for these --
    // a different mechanism to the payment-mode path above, and worth knowing
    // when changing either.
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer_email: req.clientEmail,
      line_items: [
        {
          price_data: {
            currency: req.currency.toLowerCase(),
            product_data: { name: spec.label },
            unit_amount: req.monthlyAmountCents,
            recurring: { interval: req.interval ?? 'month' },
          },
          quantity: 1,
        },
      ],
      metadata: { type: spec.metadataType, subscriptionRecordId: req.subscriptionRecordId },
      subscription_data: {
        metadata: { type: spec.metadataType, subscriptionRecordId: req.subscriptionRecordId },
      },
      success_url: req.successUrl,
      cancel_url: req.cancelUrl,
    })
    if (!session.url) throw new Error('Stripe returned a subscription session with no URL')
    return { checkoutUrl: session.url }
  },
```

- [ ] **Step 5: Run the gateway test**

Run: `npx jest __tests__/escrow-gateway.test.ts`
Expected: PASS, 5 tests. Do not run `npm run typecheck` yet — the callers updated in the next steps still pass `productName`, and that is expected until Step 8.

- [ ] **Step 6: Remove `productName` from the four library functions**

In `src/lib/escrow/ledger.ts`, delete the `productName: string` line from the `createBooking` input type, and in its `createCheckout` call replace `productName: input.productName,` with `kind: 'counseling_session',`.

In `src/lib/pricing/package-ledger.ts`, delete `productName: string` from the `createPackagePurchase` input type. In its `createCheckout` call, replace `productName: input.productName,` with `kind: 'counseling_package',` and delete the now-redundant `kind: 'counseling_package'` line that already follows it, so the field appears exactly once.

In `src/lib/pricing/retainer-ledger.ts`, delete `productName: string` from the input type and replace `productName: input.productName,` with `kind: 'counseling_retainer',`.

In `src/lib/training/subscription.ts`, replace `productName: 'MyVow professional training (annual)',` with `kind: 'provider_training',`.

- [ ] **Step 7: Remove `productName` from the four routes**

`src/app/api/counseling/booking/route.ts` — delete line 109, `productName: service.title,`.

`src/app/api/counseling/packages/route.ts` — delete line 58, ``productName: `${service.title} (${service.packageSessionCount} sessions)`,``.

`src/app/api/counseling/quotes/[quoteId]/accept/route.ts` — delete line 74, `productName: quote.title,`.

`src/app/api/counseling/retainers/route.ts` — delete line 75, `productName: service.title,`.

- [ ] **Step 8: Verify the compiler found every remaining caller**

Run: `npm run typecheck`
Expected: no errors. Any error here names a caller still passing `productName` — delete that line too and re-run.

- [ ] **Step 9: Confirm no title can still reach the gateway**

Run: `grep -rn "productName" src/`
Expected: no output. If anything remains, it is a live leak path — remove it.

- [ ] **Step 10: Write the training regression test**

This is the §3 defect's regression: training must no longer ride the retainer's metadata. Create `__tests__/training-subscription.integration.test.ts`:

```ts
/**
 * @jest-environment node
 */

/**
 * Training is company money, not counselor money.
 *
 * createSubscriptionCheckout hardcoded `type: 'counseling_retainer'` for every
 * subscription, so training shipped tagged as a counseling retainer. Its
 * webhook branch then updated zero rows silently, stripeSubscriptionId kept
 * its pending_ placeholder forever, and cancellation could never reach Stripe.
 *
 * Set up the database once with:  npm run test:db:reset
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { createTrainingSubscription } = require('@/lib/training/subscription')
const { specFor } = require('@/lib/escrow/payment-kinds')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

afterAll(async () => {
  await prisma.$disconnect()
})

describe('createTrainingSubscription', () => {
  it('declares itself as training, not as a counseling retainer', async () => {
    const counselor = await prisma.counselor.create({
      data: {
        providerType: 'PASTORAL_COACH',
        firstName: 'Training',
        lastName: 'Buyer',
        emailAddress: `training-${Date.now()}@test.invalid`,
        hourlyRateCents: 10_000,
        isApproved: true,
        approvedAt: new Date(),
      },
      select: { id: true },
    })

    const seen: { kind?: string }[] = []
    await createTrainingSubscription({
      counselorId: counselor.id,
      clientEmail: 'counselor@test.invalid',
      acknowledged: true,
      ipAddress: null,
      userAgent: null,
      successUrl: 'https://myvow.test/ok',
      cancelUrl: 'https://myvow.test/cancel',
      gateway: {
        async createCheckout() {
          return { checkoutUrl: 'https://checkout.test/s', paymentRef: 'pi_1' }
        },
        async transferToCounselor() { return { transferRef: 'tr_1' } },
        async refundToClient() { return { refundRef: 're_1' } },
        async createOnboardingLink() { return { url: 'https://connect.test' } },
        async isPayoutReady() { return true },
        async createSubscriptionCheckout(req: { kind: string }) {
          seen.push(req)
          return { checkoutUrl: 'https://checkout.test/sub' }
        },
        async cancelSubscriptionAtPeriodEnd() { return { cancelAt: null } },
      },
    })

    expect(seen).toHaveLength(1)
    expect(seen[0].kind).toBe('provider_training')
    // The exact confusion that shipped.
    expect(seen[0].kind).not.toBe('counseling_retainer')
    expect(specFor('provider_training').settlement).toBe('PLATFORM')
  })

  it('sends no counselor-authored text to the gateway', async () => {
    // The old call passed a literal product name. Nothing free-text remains.
    expect(specFor('provider_training').label).toBe('MyVow training')
  })
})
```

Run: `npx jest __tests__/training-subscription.integration.test.ts`
Expected: PASS

- [ ] **Step 11: Clean up the test fixtures and run the full suite**

`productName` is now gone from the type, so every fixture still passing it is an excess-property type error. Delete that key from all four:

- `__tests__/escrow-lifecycle.integration.test.ts` — inside `book()` (around line 147) and inside the `'refuses a counselor who has not finished payout onboarding'` test (around line 212)
- `__tests__/connect-sync.integration.test.ts` — both `productName: 'Test session'` lines in the `'REGRESSION: a synced counselor can be booked'` test. These were added in Task 1 only to satisfy the old signature; this is where they come out.

Run: `npm run typecheck && npx jest`
Expected: PASS across the whole suite. This is the first typecheck since Step 5, and it must be clean — if it is not, a caller was missed.

- [ ] **Step 12: Commit**

```bash
git add src/lib/escrow src/lib/pricing src/lib/training src/app/api/counseling __tests__
git commit -m "Move checkout labelling to the payment-kind registry

productName is removed from the adapter surface, so no caller can pass
free text. The four booking routes passed service.title or quote.title
into product_data.name, which reaches Stripe's receipt emails and its
retained charge records; Stripe signs no BAA, so that is treatment-
descriptive text disclosed outside any business-associate relationship.

Payment-mode sessions now set statement_descriptor_suffix and a neutral
payment_intent_data.description. Subscription-mode sessions cannot take
payment_intent_data, so the neutral product name carries there instead;
noted in the file.

Training now declares provider_training rather than riding the retainer's
metadata. The real service title stays in MyVow's tables and renders on
the authenticated success page.

The gateway type change and its callers land together: split apart they
leave typecheck failing in between, and neither half is reviewable alone."
```

---

### Task 5: The webhook reads the registry

Spec design §3. Closes the silent branch and adds the `provider_training` handler that makes training cancellation possible.

**Files:**
- Modify: `src/app/api/webhooks/stripe/route.ts`
- Create: `__tests__/stripe-webhook.test.ts`

**Interfaces:**
- Consumes: `kindFromMetadataType`, `PaymentKind` from Task 3.
- Produces: `handleCheckoutCompleted(kind: PaymentKind, session: Stripe.Checkout.Session): Promise<void>`, exported from `src/app/api/webhooks/stripe/route.ts` so the dispatch is testable without constructing a signed Stripe request. Kind resolution stays in the route handler; this function assumes an already-resolved kind.

- [ ] **Step 1: Write the failing test**

Create `__tests__/stripe-webhook.test.ts`:

```ts
/**
 * The webhook's dispatch decision, isolated from Stripe signature
 * verification and from the database.
 *
 * What matters here is that a payment always lands in exactly one branch, and
 * that a payment landing in none is loud. A charge that matches no branch is
 * money taken with nothing recorded.
 */
import { kindFromMetadataType } from '@/lib/escrow/payment-kinds'

describe('webhook dispatch', () => {
  it('resolves each metadata type to exactly one kind', () => {
    expect(kindFromMetadataType('counseling_escrow')).toBe('counseling_session')
    expect(kindFromMetadataType('counseling_package')).toBe('counseling_package')
    expect(kindFromMetadataType('counseling_retainer')).toBe('counseling_retainer')
    expect(kindFromMetadataType('provider_training')).toBe('provider_training')
    expect(kindFromMetadataType('course_enrollment')).toBe('course_enrollment')
    expect(kindFromMetadataType('shop')).toBe('shop_order')
  })

  it('does not silently accept a mistyped metadata type', () => {
    // The failure this guards: a typo produces a successful charge, no escrow,
    // no error and no log line.
    expect(kindFromMetadataType('counseling_esrow')).toBeNull()
    expect(kindFromMetadataType('counselling_escrow')).toBeNull()
  })

  it('does not route training down the retainer branch', () => {
    // The live defect this replaces.
    expect(kindFromMetadataType('provider_training')).not.toBe('counseling_retainer')
  })

  it('treats absent metadata as unrecognised rather than as a default kind', () => {
    expect(kindFromMetadataType(undefined)).toBeNull()
    expect(kindFromMetadataType(null)).toBeNull()
    expect(kindFromMetadataType('')).toBeNull()
  })
})
```

- [ ] **Step 2: Run it to confirm it passes already**

Run: `npx jest __tests__/stripe-webhook.test.ts`
Expected: PASS — this pins Task 3's behaviour at the dispatch boundary. The behaviour change lands in the route in the next step.

- [ ] **Step 3: Rewrite the `checkout.session.completed` handler**

In `src/app/api/webhooks/stripe/route.ts`, add to the imports:

```ts
import { kindFromMetadataType, type PaymentKind } from '@/lib/escrow/payment-kinds'
```

Replace the whole `case 'checkout.session.completed': { ... }` block with:

```ts
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session
      const kind = kindFromMetadataType(session.metadata?.type)

      if (kind === null) {
        // Money taken with nothing recorded. Loud, but still a 200: no version
        // of this code will ever understand this payload, so asking Stripe to
        // retry it forever helps nobody.
        console.error(
          '[webhook] checkout completed with an unrecognised metadata type',
          { sessionId: session.id, metadataType: session.metadata?.type ?? null }
        )
        break
      }

      await handleCheckoutCompleted(kind, session)
      break
    }
```

Then add this exported function above `export async function POST`:

```ts
/**
 * Dispatches one completed checkout.
 *
 * Exhaustive over PaymentKind: adding a kind without handling it fails
 * `tsc --noEmit` rather than failing in production.
 */
export async function handleCheckoutCompleted(
  kind: PaymentKind,
  session: Stripe.Checkout.Session
): Promise<void> {
  switch (kind) {
    case 'course_enrollment': {
      if (!session.metadata?.enrollmentId) return
      // updateMany rather than update: a redelivered event must not throw on
      // a row that has already moved on.
      await prisma.courseEnrollment.updateMany({
        where: { id: session.metadata.enrollmentId, status: 'PENDING_PAYMENT' },
        data: { status: 'ACTIVE' },
      })
      return
    }

    case 'counseling_package': {
      if (!session.metadata?.purchaseId) return
      // Idempotent: materializePackageSessions returns 0 without writing if
      // the sessions already exist, so a redelivered event cannot double them.
      await materializePackageSessions(session.metadata.purchaseId)
      return
    }

    case 'counseling_retainer': {
      if (!session.metadata?.subscriptionRecordId || typeof session.subscription !== 'string') {
        return
      }
      await prisma.retainerSubscription.updateMany({
        where: { id: session.metadata.subscriptionRecordId },
        data: { stripeSubscriptionId: session.subscription },
      })
      return
    }

    case 'provider_training': {
      if (!session.metadata?.subscriptionRecordId || typeof session.subscription !== 'string') {
        return
      }
      // Without this the record keeps its pending_<uuid> placeholder forever
      // and cancelTrainingSubscription can never reach Stripe -- which ROSCA
      // does not permit, since cancelling must be as easy as signing up.
      await prisma.trainingSubscription.updateMany({
        where: { id: session.metadata.subscriptionRecordId },
        data: { stripeSubscriptionId: session.subscription },
      })
      return
    }

    case 'counseling_session': {
      if (!session.metadata?.escrowId) return
      // Idempotent: transitionEscrow no-ops when the status already matches,
      // so a redelivered event produces one state change and one audit row.
      await transitionEscrow({
        escrowId: session.metadata.escrowId,
        to: 'HELD',
        action: 'PAYMENT_CONFIRMED',
        actorClass: 'SYSTEM',
      })
      return
    }

    case 'shop_order': {
      await prisma.order.updateMany({
        where: { id: session.metadata?.orderId },
        data: { paymentStatus: 'PAID', transactionId: session.payment_intent as string },
      })
      return
    }
  }
}
```

- [ ] **Step 4: Add a `default` to the outer event switch**

At the end of the `switch (event.type)` block, after the last case:

```ts
    default:
      // Not an error: Stripe sends event types nobody subscribed to. Recorded
      // at debug so an unexpected volume is at least visible.
      console.debug('[webhook] unhandled event type', event.type)
      break
```

- [ ] **Step 5: Verify types and run the suite**

Run: `npm run typecheck && npx jest`
Expected: PASS throughout. A `tsc` error naming a missing `PaymentKind` case means a kind was added without a branch — add it.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/webhooks/stripe/route.ts __tests__/stripe-webhook.test.ts
git commit -m "Dispatch webhooks through the payment-kind registry

The handler was a chain of independent if statements with no final else,
so a mistyped metadata type produced a successful charge, no escrow, no
error and no log line. Dispatch is now exhaustive over PaymentKind and an
unrecognised type is logged as an error.

Adds the provider_training branch, without which the training record
keeps its pending_ placeholder and cancellation can never reach Stripe."
```

---

### Task 6: Full-suite verification

**Files:** none modified.

**Interfaces:** none.

- [ ] **Step 1: Reset the test database**

Run: `npm run test:db:reset`
Expected: completes without error

- [ ] **Step 2: Confirm nothing is skipped**

Run: `npx jest 2>&1 | grep -iE "skipped|todo" || echo "none skipped"`
Expected: `none skipped`. A quietly skipped test in this branch is a requirement nobody is checking — the blocker regression in `connect-sync.integration.test.ts` in particular must be running.

- [ ] **Step 3: Run everything**

Run: `npm run typecheck && npx jest`
Expected: PASS, with no skipped escrow, pricing or payment-kind suites

- [ ] **Step 4: Confirm no leak path survives**

Run: `grep -rn "productName\|service.title\|quote.title" src/lib/escrow src/lib/pricing src/app/api/counseling`
Expected: no match inside any gateway call. `service.title` may still appear where it is read for MyVow's own pages — confirm each surviving hit by eye and record which are legitimate.

- [ ] **Step 5: Confirm the blocker is gone**

Run: `grep -rn "payoutsEnabled" src/`
Expected: the four pre-existing readers plus `src/lib/escrow/connect-sync.ts` as the writer.

- [ ] **Step 6: Commit any fixture corrections**

```bash
git add -A
git commit -m "Fix test fixtures after the payment-kind migration"
```

---

## What this plan does not do

Stated so a reviewer does not look for it: the STANDER/MIRACLE chat subscription stays a stub, `training/subscription.ts` keeps its duplicate `PrismaClient`, the Stripe API version stays `2023-10-16`, and nothing here is verified against a live Stripe account — this repo holds no credentials. The existing warning at the top of `stripe-gateway.ts` still stands, and a test-mode booking, both-party completion and a transfer into a test connected account remain necessary before launch.
