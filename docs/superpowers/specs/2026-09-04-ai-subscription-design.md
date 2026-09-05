# MyVow AI Subscription — Real Stripe Wiring

**Date:** 2026-09-04
**Status:** Approved, ready for implementation planning
**Scope:** The MyVow AI chat paid tiers (`CovenantSubscription.tier`
FREE/STANDER/MIRACLE). A payment feature and a security fix. One focused plan.
Matrimony+ (`CoachSubscription`) is a separate product line with no checkout and
is out of scope.

## Problem

Paying for the AI tiers does not charge anyone, and worse, anyone can grant
themselves a paid tier for free:

- **`POST /api/stripe/checkout` is a stub.** The real
  `stripe.checkout.sessions.create` is commented out; it returns a redirect to
  `/payment-mock-redirect`.
- **`POST /api/webhooks/covenant-payment` is an open tier-granter.** It has no
  authentication and no signature check. It takes `{ userId, tier, status }`
  from any caller and upserts `CovenantSubscription.tier`. A request of
  `{ userId: <any account>, tier: "MIRACLE", status: "COMPLETED" }` grants that
  account the top tier — to anyone on the internet, for free. The mock redirect
  page calls exactly this from the browser.

So there is no revenue path and a wide-open revenue hole in the same flow.

## The constraint that shapes everything

**A paid tier is granted only by a signature-verified Stripe webhook.**

After this work there is no client-callable endpoint that sets a tier. The
checkout route only *starts* a Stripe Checkout session; the tier changes solely
in response to Stripe's own signed `checkout.session.completed` /
`customer.subscription.deleted` / `invoice.payment_failed` events, which the
existing `POST /api/webhooks/stripe` already verifies with
`stripe.webhooks.constructEvent`.

## Design

### 1. Delete the fake path

Remove `src/app/api/webhooks/covenant-payment/route.ts` and
`src/app/(main)/payment-mock-redirect/page.tsx`. Nothing legitimate depends on
either — they exist only to simulate payment. This is the security fix; it must
land in the same change that provides the real path, so there is never a window
with neither.

### 2. Payment kind

Add `ai_subscription` to the `PaymentKind` registry
(`src/lib/escrow/payment-kinds.ts`): `metadataType: 'ai_subscription'`,
`label: 'MyVow AI'`, `statementSuffix: 'AI'`, `settlement: 'PLATFORM'`. PLATFORM
because this is company subscription revenue that never settles to a counselor
— the registry's settlement test already asserts the counselor set is exactly
the three counseling kinds, so this addition is covered by construction.

### 3. `src/lib/ai-subscription.ts` — the module

Holds everything AI-subscription-shaped so the route and webhook stay thin:

```ts
export type PaidAiTier = 'STANDER' | 'MIRACLE'

/** Maps a paid tier to its configured Stripe recurring Price id. */
export function priceIdForTier(tier: PaidAiTier): string
//   STANDER -> STRIPE_PRICE_STANDER, MIRACLE -> STRIPE_PRICE_MIRACLE
//   Throws if the env var is unset, so a misconfigured deploy fails loudly
//   rather than creating a checkout with an empty price.

/** True for 'STANDER'|'MIRACLE'; the route uses it to reject anything else. */
export function isPaidAiTier(value: unknown): value is PaidAiTier

/**
 * Applies a Stripe subscription state to the user's CovenantSubscription.
 * Idempotent (upsert / updateMany), so a redelivered webhook is safe.
 */
export async function activateAiSubscription(input: {
  userId: string
  tier: PaidAiTier
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
}): Promise<void>            // tier set, status ACTIVE, messageCount reset to 0

export async function markAiSubscriptionPastDue(stripeSubscriptionId: string): Promise<void>
export async function downgradeAiSubscriptionToFree(stripeSubscriptionId: string): Promise<void>
```

`activateAiSubscription` upserts by `userId` (which is `@unique` on
`CovenantSubscription`). The two lifecycle functions match by `stripeSubId` via
`updateMany` (it is not unique, and `updateMany` no-ops rather than throwing on
a redelivered event or an unmatched id).

### 4. Rewrite `POST /api/stripe/checkout`

- Require an authenticated session (401 otherwise).
- `isPaidAiTier(tier)` or 400.
- Create a real subscription Checkout session:
  `mode: 'subscription'`, `line_items: [{ price: priceIdForTier(tier), quantity: 1 }]`,
  `customer_email`, `client_reference_id: userId`,
  `metadata: { type: 'ai_subscription', userId, tier }`,
  `subscription_data: { metadata: { type: 'ai_subscription', userId, tier } }`,
  success/cancel URLs on `/chatrestore/chat`.
- Return `{ url: session.url }`. `ChatInterface.tsx` already does
  `window.location.href = data.url`, so the UI is unchanged.

Putting `type` in both the session and the subscription metadata means both the
`checkout.session.completed` event and the later `invoice.*` /
`customer.subscription.*` events can identify an AI subscription.

### 5. Webhook branches (`src/app/api/webhooks/stripe/route.ts`)

- `checkout.session.completed`, kind `ai_subscription`: read
  `metadata.userId`, `metadata.tier`, `session.subscription`, `session.customer`;
  call `activateAiSubscription`.
- `invoice.payment_succeeded`: an AI subscription's renewal needs no ledger
  action (unlike a counseling retainer, which opens a period escrow). Guard the
  existing retainer handling so it does not run for an `ai_subscription`
  metadata type; an AI renewal simply keeps the tier ACTIVE.
- `invoice.payment_failed`: if the subscription's metadata type is
  `ai_subscription`, `markAiSubscriptionPastDue`. (The current branch only
  touches `RetainerSubscription`; it gains the AI case.)
- `customer.subscription.deleted`: `downgradeAiSubscriptionToFree` for the
  matching subscription. (Currently this branch only logs.)

### 6. Cancel — `POST /api/chatrestore/subscription/cancel`

Authenticated user; looks up their `CovenantSubscription.stripeSubId`; calls the
gateway's existing `cancelSubscriptionAtPeriodEnd(stripeSubId)`
(`stripe-gateway.ts`). The tier stays until the period they paid for ends; the
actual downgrade to FREE arrives via the `customer.subscription.deleted`
webhook. Cancel-at-period-end, matching the counseling and training
subscriptions and ROSCA fairness.

### 7. Environment

`STRIPE_PRICE_STANDER` and `STRIPE_PRICE_MIRACLE` (already in `.env.example`)
are the MyVow AI recurring Price ids. The operator creates the two recurring
Prices in Stripe and sets these. Documented in `.env.example` as the AI tiers'
prices (Matrimony+, if it ever gets checkout, would need its own vars).

## Testing

- **`__tests__/ai-subscription.test.ts`** (unit): `priceIdForTier` returns the
  env price and throws when unset; `isPaidAiTier` accepts STANDER/MIRACLE and
  rejects FREE/GUEST/'' /undefined.
- **`__tests__/ai-subscription.integration.test.ts`** (node, `myvow_test`):
  `activateAiSubscription` upserts tier+ACTIVE and resets `messageCount`;
  `markAiSubscriptionPastDue` sets PAST_DUE for the matching `stripeSubId`;
  `downgradeAiSubscriptionToFree` sets tier FREE + CANCELED; each is idempotent
  on a second call.
- **`__tests__/ai-checkout-route.integration.test.ts`** (node): the rewritten
  `POST /api/stripe/checkout` returns 401 unauthenticated, 400 for a bad tier,
  and — with the Stripe SDK mocked — a `{ url }` for a valid tier, with
  `metadata.type === 'ai_subscription'` on the created session. Mirrors the
  `next-auth` mocking harness introduced by the payroll route tests.
- **Webhook dispatch**: extend `__tests__/stripe-webhook.test.ts` so
  `kindFromMetadataType('ai_subscription')` resolves, and that an
  `ai_subscription` completed session routes to activation.
- **Regression**: a test (or the route-file's absence) confirming
  `/api/webhooks/covenant-payment` no longer exists.

Integration tests follow the serial-jest + `myvow_test` discipline.

## Out of scope

Matrimony+ / `CoachSubscription` checkout; a Stripe Customer Portal; proration
on tier switch (STANDER↔MIRACLE mid-period); annual billing; and the message-
count reset cron (the existing chat route already resets on read). A mid-period
tier switch is handled the blunt way for MVP: the user cancels and re-subscribes
— noted as a follow-up, not built.

## Consequences

The AI tiers become real revenue: a paid tier is reachable only through a Stripe
Checkout the user actually pays, and is set only by a signed Stripe webhook. The
open `covenant-payment` grant — today a one-request path to a free top tier for
any account — is deleted. Cancellation is fair (period-end). Nothing about the
counseling money paths changes; `ai_subscription` is PLATFORM revenue and the
registry keeps it from ever reaching a counselor payout.
