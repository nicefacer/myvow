# MyVow AI Subscription Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the MyVow AI chat paid tiers to real Stripe subscription checkout, set the tier only via a signed Stripe webhook, and delete the unauthenticated free-tier-granting path.

**Architecture:** An `ai-subscription.ts` module holds the tier→Stripe-price map and idempotent `CovenantSubscription` state appliers. A new `ai_subscription` PaymentKind (PLATFORM) routes the signed webhook. The checkout route creates a real subscription Checkout session; the webhook activates/past-dues/downgrades; a cancel route cancels at period end. The mock checkout page and the open `covenant-payment` endpoint are removed.

**Tech Stack:** TypeScript, Next.js 15 route handlers, Prisma 5, Stripe Node SDK (`2023-10-16`), the `PaymentKind` registry, Jest.

## Global Constraints

- A paid tier (`CovenantSubscription.tier` = `STANDER`/`MIRACLE`) is set ONLY by the signature-verified `POST /api/webhooks/stripe` handler. No other endpoint may set a tier after this work.
- `ai_subscription` is `settlement: 'PLATFORM'` — company revenue, never a counselor payout.
- The registry label must match `/^MyVow [a-z]+$/` (single lowercase word) → label is `'MyVow chat'`. The statement suffix charset is `[A-Za-z0-9 ]`, length ≤ 12 → `'AI'`.
- Tier prices come from `STRIPE_PRICE_STANDER` / `STRIPE_PRICE_MIRACLE` (Stripe recurring Price ids); `priceIdForTier` throws if the env var is unset.
- Cancellation is cancel-at-period-end; the downgrade to FREE happens on the `customer.subscription.deleted` webhook.
- New modules import the shared singleton `import { prisma } from '@/lib/prisma'`.
- Integration tests: `myvow_test`, node environment, serial jest (`maxWorkers: 1`). Run `npm run test:db:reset` before the full suite. Docker `myvow-pg` on host 5433.
- Commit after every task. Start on a new branch `ai-subscription`.

---

### Task 1: The `ai-subscription.ts` module

**Files:**
- Create: `src/lib/ai-subscription.ts`
- Create: `__tests__/ai-subscription.test.ts` (unit, pure functions)
- Create: `__tests__/ai-subscription.integration.test.ts` (node env, the DB appliers)

**Interfaces:**
- Consumes: `prisma` from `@/lib/prisma`.
- Produces:
  - `type PaidAiTier = 'STANDER' | 'MIRACLE'`
  - `function isPaidAiTier(value: unknown): value is PaidAiTier`
  - `function priceIdForTier(tier: PaidAiTier): string`
  - `async function activateAiSubscription(input: { userId: string; tier: PaidAiTier; stripeCustomerId: string | null; stripeSubscriptionId: string | null }): Promise<void>`
  - `async function markAiSubscriptionPastDue(stripeSubscriptionId: string): Promise<void>`
  - `async function downgradeAiSubscriptionToFree(stripeSubscriptionId: string): Promise<void>`

- [ ] **Step 1: Write the failing unit test**

Create `__tests__/ai-subscription.test.ts`:

```ts
import { isPaidAiTier, priceIdForTier } from '@/lib/ai-subscription'

describe('isPaidAiTier', () => {
  it('accepts the two paid tiers', () => {
    expect(isPaidAiTier('STANDER')).toBe(true)
    expect(isPaidAiTier('MIRACLE')).toBe(true)
  })
  it('rejects everything else', () => {
    for (const v of ['FREE', 'GUEST', 'stander', '', undefined, null, 5]) {
      expect(isPaidAiTier(v)).toBe(false)
    }
  })
})

describe('priceIdForTier', () => {
  const saved = { ...process.env }
  afterEach(() => {
    process.env.STRIPE_PRICE_STANDER = saved.STRIPE_PRICE_STANDER
    process.env.STRIPE_PRICE_MIRACLE = saved.STRIPE_PRICE_MIRACLE
  })

  it('returns the configured price id per tier', () => {
    process.env.STRIPE_PRICE_STANDER = 'price_stander_123'
    process.env.STRIPE_PRICE_MIRACLE = 'price_miracle_456'
    expect(priceIdForTier('STANDER')).toBe('price_stander_123')
    expect(priceIdForTier('MIRACLE')).toBe('price_miracle_456')
  })

  it('throws when the env price id is unset, rather than returning empty', () => {
    delete process.env.STRIPE_PRICE_STANDER
    expect(() => priceIdForTier('STANDER')).toThrow(/STRIPE_PRICE_STANDER/)
  })
})
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx jest __tests__/ai-subscription.test.ts`
Expected: FAIL — `Cannot find module '@/lib/ai-subscription'`

- [ ] **Step 3: Write the module**

Create `src/lib/ai-subscription.ts`:

```ts
import { prisma } from '@/lib/prisma'

/** The MyVow AI tiers that require payment. FREE/GUEST are not sold. */
export type PaidAiTier = 'STANDER' | 'MIRACLE'

export function isPaidAiTier(value: unknown): value is PaidAiTier {
  return value === 'STANDER' || value === 'MIRACLE'
}

/**
 * The Stripe recurring Price id for a tier, from the environment. Throws when
 * unset so a misconfigured deploy fails loudly at checkout time rather than
 * creating a Stripe session with an empty price.
 */
export function priceIdForTier(tier: PaidAiTier): string {
  const envKey = tier === 'STANDER' ? 'STRIPE_PRICE_STANDER' : 'STRIPE_PRICE_MIRACLE'
  const priceId = process.env[envKey]
  if (!priceId) throw new Error(`${envKey} is not set; cannot start an AI subscription checkout`)
  return priceId
}

/**
 * Grants (or renews) a user's paid tier. Called only from the signed Stripe
 * webhook. Idempotent: an upsert keyed on the unique userId, so a redelivered
 * checkout.session.completed sets the same state once.
 */
export async function activateAiSubscription(input: {
  userId: string
  tier: PaidAiTier
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
}): Promise<void> {
  await prisma.covenantSubscription.upsert({
    where: { userId: input.userId },
    update: {
      tier: input.tier,
      status: 'ACTIVE',
      stripeId: input.stripeCustomerId,
      stripeSubId: input.stripeSubscriptionId,
      messageCount: 0,
      lastResetDate: new Date(),
    },
    create: {
      userId: input.userId,
      tier: input.tier,
      status: 'ACTIVE',
      stripeId: input.stripeCustomerId,
      stripeSubId: input.stripeSubscriptionId,
      messageCount: 0,
    },
  })
}

/**
 * A failed renewal. The tier is left in place (short grace) and the status
 * flags PAST_DUE. Matched by stripeSubId with updateMany, so an event for a
 * subscription we do not track simply changes nothing.
 */
export async function markAiSubscriptionPastDue(stripeSubscriptionId: string): Promise<void> {
  await prisma.covenantSubscription.updateMany({
    where: { stripeSubId: stripeSubscriptionId },
    data: { status: 'PAST_DUE' },
  })
}

/**
 * The period-end downgrade. Stripe fires customer.subscription.deleted when a
 * cancel-at-period-end subscription actually ends; the tier drops to FREE.
 */
export async function downgradeAiSubscriptionToFree(stripeSubscriptionId: string): Promise<void> {
  await prisma.covenantSubscription.updateMany({
    where: { stripeSubId: stripeSubscriptionId },
    data: { tier: 'FREE', status: 'CANCELED' },
  })
}
```

- [ ] **Step 4: Run the unit test to confirm it passes**

Run: `npx jest __tests__/ai-subscription.test.ts`
Expected: PASS, 4 tests

- [ ] **Step 5: Write the integration test for the appliers**

Create `__tests__/ai-subscription.integration.test.ts`:

```ts
/**
 * @jest-environment node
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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const {
  activateAiSubscription,
  markAiSubscriptionPastDue,
  downgradeAiSubscriptionToFree,
} = require('@/lib/ai-subscription')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUser() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prisma.user.create({
    data: { email: `ai-${suffix}@test.invalid`, firstName: 'Ai', lastName: 'Sub' },
    select: { id: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('AI subscription appliers', () => {
  it('activate upserts tier + ACTIVE and stores the Stripe ids, idempotently', async () => {
    const u = await makeUser()
    for (let i = 0; i < 2; i++) {
      await activateAiSubscription({
        userId: u.id, tier: 'STANDER', stripeCustomerId: 'cus_1', stripeSubscriptionId: 'sub_1',
      })
    }
    const rows = await prisma.covenantSubscription.findMany({ where: { userId: u.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ tier: 'STANDER', status: 'ACTIVE', stripeSubId: 'sub_1', stripeId: 'cus_1', messageCount: 0 })
  })

  it('past-due flags status without dropping the tier', async () => {
    const u = await makeUser()
    await activateAiSubscription({ userId: u.id, tier: 'MIRACLE', stripeCustomerId: 'cus_2', stripeSubscriptionId: 'sub_2' })
    await markAiSubscriptionPastDue('sub_2')
    const row = await prisma.covenantSubscription.findUnique({ where: { userId: u.id } })
    expect(row.status).toBe('PAST_DUE')
    expect(row.tier).toBe('MIRACLE')
  })

  it('downgrade drops the tier to FREE and CANCELED', async () => {
    const u = await makeUser()
    await activateAiSubscription({ userId: u.id, tier: 'STANDER', stripeCustomerId: 'cus_3', stripeSubscriptionId: 'sub_3' })
    await downgradeAiSubscriptionToFree('sub_3')
    const row = await prisma.covenantSubscription.findUnique({ where: { userId: u.id } })
    expect(row.tier).toBe('FREE')
    expect(row.status).toBe('CANCELED')
  })

  it('an event for an unknown subscription changes nothing', async () => {
    await expect(downgradeAiSubscriptionToFree('sub_does_not_exist')).resolves.toBeUndefined()
  })
})
```

- [ ] **Step 6: Run the integration test**

Run: `npm run test:db:reset && npx jest __tests__/ai-subscription.integration.test.ts`
Expected: PASS, 4 tests. (If `User` requires a field the helper omits, check `schema.prisma` and add the minimum — do not change the module.)

- [ ] **Step 7: Commit**

```bash
git add src/lib/ai-subscription.ts __tests__/ai-subscription.test.ts __tests__/ai-subscription.integration.test.ts
git commit -m "Add the AI subscription module

Tier->Stripe-price map and idempotent CovenantSubscription state appliers
(activate / past-due / downgrade). The appliers are the only writers of a
paid tier and are called only from the signed Stripe webhook.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 2: The `ai_subscription` payment kind and webhook branches

Bundled: adding `ai_subscription` to the registry makes `PaymentKind` include it, and `handleCheckoutCompleted`'s exhaustive `switch (kind)` (with its `never` default) fails `tsc` until a case exists. So the registry entry and the webhook handling land together.

**Files:**
- Modify: `src/lib/escrow/payment-kinds.ts`
- Modify: `src/app/api/webhooks/stripe/route.ts`
- Modify: `__tests__/payment-kinds.test.ts`
- Modify: `__tests__/stripe-webhook.test.ts`

**Interfaces:**
- Consumes: `activateAiSubscription`, `markAiSubscriptionPastDue`, `downgradeAiSubscriptionToFree` (Task 1); `kindFromMetadataType` (existing).
- Produces: `PAYMENT_KINDS.ai_subscription` (metadataType `'ai_subscription'`, label `'MyVow chat'`, suffix `'AI'`, PLATFORM). The webhook activates/past-dues/downgrades AI subscriptions.

- [ ] **Step 1: Add the registry entry**

In `src/lib/escrow/payment-kinds.ts`, add to `PAYMENT_KINDS` (after `shop_order`):

```ts
  ai_subscription: {
    metadataType: 'ai_subscription',
    label: 'MyVow chat',
    statementSuffix: 'AI',
    settlement: 'PLATFORM',
  },
```

- [ ] **Step 2: Pin it in the registry test**

In `__tests__/payment-kinds.test.ts`, inside the `describe('PAYMENT_KINDS', ...)` block, add:

```ts
  it('classifies the AI subscription as platform revenue', () => {
    expect(specFor('ai_subscription').settlement).toBe('PLATFORM')
    expect(specFor('ai_subscription').metadataType).toBe('ai_subscription')
  })
```

Run: `npx jest __tests__/payment-kinds.test.ts`
Expected: PASS. The generic invariants (label `/^MyVow [a-z]+$/`, suffix charset/length, unique metadata type, settlement is PLATFORM/COUNSELOR, counselor set unchanged) now also cover `ai_subscription` automatically.

- [ ] **Step 3: Add the `ai_subscription` case to `handleCheckoutCompleted`**

In `src/app/api/webhooks/stripe/route.ts`, add these imports:

```ts
import {
  activateAiSubscription,
  markAiSubscriptionPastDue,
  downgradeAiSubscriptionToFree,
  isPaidAiTier,
} from '@/lib/ai-subscription'
```

In `handleCheckoutCompleted`'s `switch (kind)`, add a case (before the `default:` never-guard):

```ts
    case 'ai_subscription': {
      const userId = session.metadata?.userId
      const tier = session.metadata?.tier
      if (!userId || !isPaidAiTier(tier)) return
      await activateAiSubscription({
        userId,
        tier,
        stripeCustomerId: typeof session.customer === 'string' ? session.customer : null,
        stripeSubscriptionId: typeof session.subscription === 'string' ? session.subscription : null,
      })
      return
    }
```

- [ ] **Step 4: Handle past-due and deletion for AI subscriptions**

In the `case 'invoice.payment_failed':` block, alongside the existing `retainerSubscription.updateMany`, add:

```ts
        // An AI subscription that failed to renew: flag PAST_DUE, keep the tier
        // as a short grace. updateMany no-ops for a non-AI subscription id.
        await markAiSubscriptionPastDue(subscriptionId)
```

Replace the body of `case 'customer.subscription.deleted':` with:

```ts
    case 'customer.subscription.deleted': {
      const subscription = event.data.object as Stripe.Subscription
      // The period-end downgrade for a cancelled AI subscription. updateMany
      // no-ops for any subscription that is not an AI one.
      await downgradeAiSubscriptionToFree(subscription.id)
      break
    }
```

Note on `invoice.payment_succeeded`: no change. That branch calls `openRetainerPeriod`, which looks up a `RetainerSubscription` by the Stripe subscription id and returns null for an AI subscription — so an AI renewal opens no escrow, exactly as a training renewal does not. The lookup miss is the guard, consistent with the existing design.

- [ ] **Step 5: Extend the webhook dispatch test**

In `__tests__/stripe-webhook.test.ts`, add to the `describe('webhook dispatch', ...)` block:

```ts
  it('resolves the AI subscription metadata type', () => {
    expect(kindFromMetadataType('ai_subscription')).toBe('ai_subscription')
  })
```

- [ ] **Step 6: Typecheck and run the touched suites**

Run: `npm run typecheck`
Expected: clean. A `never`-guard error in `handleCheckoutCompleted` means the `ai_subscription` case is missing — add it.

Run: `npm run test:db:reset && npx jest __tests__/payment-kinds.test.ts __tests__/stripe-webhook.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/escrow/payment-kinds.ts src/app/api/webhooks/stripe/route.ts __tests__/payment-kinds.test.ts __tests__/stripe-webhook.test.ts
git commit -m "Route AI subscription lifecycle through the signed webhook

Adds the ai_subscription PaymentKind (PLATFORM) and the webhook branches:
checkout.session.completed activates the tier, invoice.payment_failed
flags PAST_DUE, customer.subscription.deleted downgrades to FREE. All
matched by stripeSubId with updateMany, so unrelated subscriptions no-op.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 3: Rewrite the checkout route and delete the fake path

**Files:**
- Modify: `src/app/api/stripe/checkout/route.ts`
- Delete: `src/app/api/webhooks/covenant-payment/route.ts`
- Delete: `src/app/(main)/payment-mock-redirect/page.tsx`
- Create: `__tests__/ai-checkout-route.integration.test.ts`

**Interfaces:**
- Consumes: `isPaidAiTier`, `priceIdForTier` (Task 1); the `ai_subscription` metadata type (Task 2).
- Produces: `POST /api/stripe/checkout` returns `{ url }` for a real Stripe subscription session; the fake tier-granting path no longer exists.

- [ ] **Step 1: Rewrite `POST /api/stripe/checkout`**

Replace the entire contents of `src/app/api/stripe/checkout/route.ts` with:

```ts
import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { isPaidAiTier, priceIdForTier } from '@/lib/ai-subscription'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_mock', {
  apiVersion: '2023-10-16' as any,
})

/**
 * Starts a real Stripe subscription checkout for a MyVow AI paid tier. This
 * route only STARTS the session; the tier itself is granted solely by the
 * signed checkout.session.completed webhook, so a client cannot self-grant.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as any)?.id
  if (!session?.user || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { tier } = await req.json().catch(() => ({}))
  if (!isPaidAiTier(tier)) {
    return NextResponse.json({ error: 'Invalid tier' }, { status: 400 })
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  try {
    const checkout = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceIdForTier(tier), quantity: 1 }],
      customer_email: session.user.email ?? undefined,
      client_reference_id: userId,
      metadata: { type: 'ai_subscription', userId, tier },
      subscription_data: { metadata: { type: 'ai_subscription', userId, tier } },
      success_url: `${baseUrl}/chatrestore/chat?upgraded=1`,
      cancel_url: `${baseUrl}/chatrestore/chat`,
    })
    if (!checkout.url) throw new Error('Stripe returned a session with no URL')
    return NextResponse.json({ url: checkout.url })
  } catch (error) {
    console.error('[ai-checkout] error:', error)
    return NextResponse.json({ error: 'Could not start checkout.' }, { status: 500 })
  }
}
```

- [ ] **Step 2: Delete the fake path**

Run:
```bash
git rm src/app/api/webhooks/covenant-payment/route.ts "src/app/(main)/payment-mock-redirect/page.tsx"
```

(These are the unauthenticated tier-grant and the mock page that called it. `ChatInterface.tsx` posts to `/api/stripe/checkout` and does `window.location.href = data.url`, so it needs no change — it now receives a real Stripe URL.)

- [ ] **Step 3: Write the checkout route test**

Create `__tests__/ai-checkout-route.integration.test.ts`:

```ts
/**
 * @jest-environment node
 */
export {}

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

const create = jest.fn(async () => ({ url: 'https://checkout.stripe.test/session', id: 'cs_ai_1' }))
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({ checkout: { sessions: { create } } })))

/* eslint-disable @typescript-eslint/no-var-requires */
const { POST } = require('@/app/api/stripe/checkout/route')
/* eslint-enable @typescript-eslint/no-var-requires */

function req(body: unknown) {
  return new Request('http://localhost/api/stripe/checkout', {
    method: 'POST',
    body: JSON.stringify(body),
  }) as any
}

beforeAll(() => {
  process.env.STRIPE_PRICE_STANDER = 'price_stander_test'
  process.env.STRIPE_PRICE_MIRACLE = 'price_miracle_test'
})
beforeEach(() => {
  currentSession = null
  create.mockClear()
})

describe('POST /api/stripe/checkout', () => {
  it('401 when unauthenticated', async () => {
    const res = await POST(req({ tier: 'STANDER' }))
    expect(res.status).toBe(401)
  })

  it('400 for a non-paid tier', async () => {
    currentSession = { user: { id: 'u1', email: 'u@test.invalid' } }
    const res = await POST(req({ tier: 'FREE' }))
    expect(res.status).toBe(400)
  })

  it('creates a subscription session tagged ai_subscription and returns its url', async () => {
    currentSession = { user: { id: 'u1', email: 'u@test.invalid' } }
    const res = await POST(req({ tier: 'STANDER' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.url).toContain('checkout.stripe.test')
    const arg = create.mock.calls[0][0]
    expect(arg.mode).toBe('subscription')
    expect(arg.line_items[0].price).toBe('price_stander_test')
    expect(arg.metadata).toMatchObject({ type: 'ai_subscription', userId: 'u1', tier: 'STANDER' })
    expect(arg.client_reference_id).toBe('u1')
  })
})
```

- [ ] **Step 4: Clarify the env vars**

In `.env.example`, replace the two bare price lines:

```
STRIPE_PRICE_STANDER=
STRIPE_PRICE_MIRACLE=
```

with a documented pair:

```
# MyVow AI subscription — the two Stripe RECURRING Price ids for the paid AI
# chat tiers ($19.99 STANDER / $49.99 MIRACLE). Create the two recurring Prices
# in Stripe and paste their price_… ids here. Referenced by the AI checkout
# route; a paid tier cannot start if these are unset. (Matrimony+ tiers, if they
# ever get checkout, would need their own price ids.)
STRIPE_PRICE_STANDER=
STRIPE_PRICE_MIRACLE=
```

- [ ] **Step 5: Run the test, then typecheck**

Run: `npx jest __tests__/ai-checkout-route.integration.test.ts`
Expected: PASS, 3 tests.
Run: `npm run typecheck`
Expected: clean. (If a test elsewhere referenced the deleted `covenant-payment` route, remove that reference — nothing should.)

- [ ] **Step 6: Commit**

```bash
git add src/app/api/stripe/checkout/route.ts __tests__/ai-checkout-route.integration.test.ts .env.example
git commit -m "Wire AI checkout to real Stripe and delete the free-tier hole

The checkout route now creates a real subscription Checkout session
tagged with ai_subscription metadata; it only starts the session, never
grants a tier. Deletes the unauthenticated covenant-payment endpoint and
the mock-redirect page that together let any caller grant any account a
free paid tier.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 4: The cancel endpoint

**Files:**
- Create: `src/app/api/chatrestore/subscription/cancel/route.ts`
- Create: `__tests__/ai-cancel-route.integration.test.ts`

**Interfaces:**
- Consumes: `stripeGateway.cancelSubscriptionAtPeriodEnd(stripeSubscriptionId: string): Promise<{ cancelAt: Date | null }>` (existing, `@/lib/escrow/stripe-gateway`); the shared `prisma`.
- Produces: `POST /api/chatrestore/subscription/cancel` → cancels at period end.

- [ ] **Step 1: Write the route**

Create `src/app/api/chatrestore/subscription/cancel/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Cancels the caller's own AI subscription at period end. The tier is kept
 * until the paid period ends; the downgrade to FREE arrives on the
 * customer.subscription.deleted webhook. Never downgrades immediately.
 */
export async function POST() {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as any)?.id
  if (!session?.user || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const sub = await prisma.covenantSubscription.findUnique({
    where: { userId },
    select: { stripeSubId: true, status: true },
  })
  if (!sub?.stripeSubId) {
    return NextResponse.json({ error: 'No active subscription to cancel.' }, { status: 400 })
  }

  try {
    const { cancelAt } = await stripeGateway.cancelSubscriptionAtPeriodEnd(sub.stripeSubId)
    return NextResponse.json({ cancelAt })
  } catch (err) {
    console.error('[ai-cancel] failed', err)
    return NextResponse.json({ error: 'Could not cancel the subscription.' }, { status: 500 })
  }
}
```

- [ ] **Step 2: Write the test**

Create `__tests__/ai-cancel-route.integration.test.ts`:

```ts
/**
 * @jest-environment node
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

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

const cancelSubscriptionAtPeriodEnd = jest.fn(async () => ({ cancelAt: new Date('2026-10-01T00:00:00Z') }))
jest.mock('@/lib/escrow/stripe-gateway', () => ({
  stripeGateway: { cancelSubscriptionAtPeriodEnd },
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { POST } = require('@/app/api/chatrestore/subscription/cancel/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

async function makeUserWithSub(stripeSubId: string | null) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const u = await prisma.user.create({
    data: { email: `cancel-${suffix}@test.invalid`, firstName: 'C', lastName: 'X' },
    select: { id: true },
  })
  await prisma.covenantSubscription.create({
    data: { userId: u.id, tier: stripeSubId ? 'STANDER' : 'FREE', status: 'ACTIVE', stripeSubId },
  })
  return u.id
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => { currentSession = null; cancelSubscriptionAtPeriodEnd.mockClear() })

describe('POST /api/chatrestore/subscription/cancel', () => {
  it('401 when unauthenticated', async () => {
    const res = await POST()
    expect(res.status).toBe(401)
  })

  it('400 when the user has no stripe subscription', async () => {
    const userId = await makeUserWithSub(null)
    currentSession = { user: { id: userId } }
    const res = await POST()
    expect(res.status).toBe(400)
    expect(cancelSubscriptionAtPeriodEnd).not.toHaveBeenCalled()
  })

  it('cancels at period end and returns the date', async () => {
    const userId = await makeUserWithSub('sub_cancel_1')
    currentSession = { user: { id: userId } }
    const res = await POST()
    expect(res.status).toBe(200)
    expect(cancelSubscriptionAtPeriodEnd).toHaveBeenCalledWith('sub_cancel_1')
  })
})
```

- [ ] **Step 3: Run the test and typecheck**

Run: `npm run test:db:reset && npx jest __tests__/ai-cancel-route.integration.test.ts && npm run typecheck`
Expected: PASS, 3 tests; typecheck clean.

- [ ] **Step 4: Commit**

```bash
git add src/app/api/chatrestore/subscription/cancel/route.ts __tests__/ai-cancel-route.integration.test.ts
git commit -m "Add the AI subscription cancel-at-period-end endpoint

Cancels the caller's own subscription via the gateway's
cancelSubscriptionAtPeriodEnd; the tier is kept until the paid period
ends and the downgrade arrives on the subscription.deleted webhook.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 5: Full-suite verification

**Files:** none modified.

- [ ] **Step 1: Typecheck and the whole suite**

Run: `npm run typecheck && npm run test:db:reset && npx jest`
Expected: clean typecheck; whole suite green including the new AI suites.

- [ ] **Step 2: Confirm the fake path is gone**

Run: `ls src/app/api/webhooks/covenant-payment/route.ts "src/app/(main)/payment-mock-redirect/page.tsx" 2>&1`
Expected: both report "No such file".

Run: `grep -rn "covenant-payment\|payment-mock-redirect" src/`
Expected: no match — nothing references the deleted path.

- [ ] **Step 3: Confirm a paid tier is written in only one place**

Run: `grep -rn "tier: 'STANDER'\|tier: 'MIRACLE'\|tier: input.tier\|tier: tier" src/ | grep -v "test"`
Expected: the only writers are in `src/lib/ai-subscription.ts` (activate) — no route or client sets a paid tier directly.

- [ ] **Step 4: Commit any final adjustments**

```bash
git add -A
git commit -m "Verify AI subscription wiring end to end"
```

---

## What this plan does not do

Matrimony+ / `CoachSubscription` checkout; a Stripe Customer Portal; mid-period STANDER↔MIRACLE proration (the user cancels and re-subscribes); annual billing. All out of scope per the spec.
