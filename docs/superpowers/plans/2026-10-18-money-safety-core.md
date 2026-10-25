# Money Safety Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every outbound movement of money pass a clearing period, a weekly window, an automatic Stripe check and a named human, with one ledger behind all of it.

**Architecture:** A new `src/lib/money/` directory holds the policy modules this phase adds (clearing, window, payout state, verification, authorisation, the Friday run, chargebacks). The existing append-only `ShopSellerLedgerEntry` stays the single ledger; nothing here introduces a second one. `withdraw()` is split: requesting debits the ledger and queues a `ShopPayout`, and the transfer moves to a Friday run that settles refunds first. Courses stop paying coaches directly and credit the wallet like every other earning.

**Tech Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Stripe Connect Express, Jest. Timezone handling uses the built-in `Intl.DateTimeFormat` with `timeZone`, not a new dependency: `date-fns@4` is present but its timezone package is not.

**Spec:** `docs/superpowers/specs/2026-10-18-money-custody-refunds-disputes-design.md`

## Global Constraints

- Plain ASCII only in source and docs. Non-ASCII is silently transliterated; verify with `LC_ALL=C grep -c '[^ -~]' <file>` returning 0.
- Every money threshold, window bound and percentage is an env-backed accessor with a validated range and a documented default, in the shape of the existing `shopEarningHoldDays`. No money constant at a call site.
- The ledger is append-only: a database trigger rejects UPDATE and DELETE. A reversal, a return or a chargeback is a new opposite entry, never an edit.
- Concurrency uses the project's conditional-claim pattern: `updateMany` with the liveness predicate in the WHERE, then check `count`, inside a transaction. This depends on READ COMMITTED and comments must say so.
- Prisma: `migrate diff --from-migrations` then `deploy`, never `--from-schema-datasource`. Strip the pgvector `DROP INDEX` every diff emits. Classify every new model in `src/lib/residency/classification.ts`.
- `.env*` is gitignored with "No exceptions". Never force-add an env file.
- Tests run as plain `npm test`, or `npx jest <path>` for a subset. Never pass `--runInBand`. The suite is not green: before blaming your change for a failing suite, `git stash`, run that suite alone for its baseline, then `git stash pop`.
- Withdrawal zone is the IANA name `America/New_York`, never a literal EST offset.
- Git: commit per task. Do not push; the owner pushes.

## Review Focus

Five conditions the spec implies that no task's happy path exercises. Each has its test added to the task that owns the code.

1. **A daylight-saving weekend.** `America/New_York` shifts in March and November; a window computed from a fixed UTC offset opens an hour wrong for eight months of the year. Owned by Task 3.
2. **Verification passing, then the balance falling before Friday.** Verification runs at request time and the transfer runs days later, so a refund landing in between can make an authorised payout exceed the seller's balance. Owned by Task 9.
3. **Two withdrawal requests in the same millisecond.** `createdAt` is `TIMESTAMP(3)` with no tiebreak, so first-come-first-served has no defined order for a tie. The login-code work hit this exact bug. Owned by Task 6.
4. **A chargeback for a sale already refunded.** The buyer gets money twice and the seller is debited twice unless the chargeback is idempotent per source. Owned by Task 12.
5. **A seller whose balance is already negative.** After a refund past zero, a withdrawal request must be refused rather than transferring money the seller does not have. Owned by Task 4, and re-pinned on the new path in Task 6, because Task 6 replaces the function Task 4 tests.

## Where custody is pinned

D1 confirms the existing custody rule rather than changing it, so no task implements it. What enforces it is the absence of a transfer at earning time, and two tests assert that absence: Task 6's "creates no Stripe transfer" and Task 10's "credits the coach wallet instead of transferring". Task 10 removes the only remaining code path that moved money into a connected account before payout. A reviewer looking for custody coverage should look there.

---

### Task 1: The money directory, CODEOWNERS, and the clearing policy

**Files:**
- Create: `src/lib/money/clearing.ts`
- Create: `.github/CODEOWNERS`
- Test: `__tests__/money-clearing.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `type ClearingKind = 'SERVICE' | 'DIGITAL_SALE'`; `serviceClearingDays(env?: NodeJS.ProcessEnv): number`; `digitalClearingDays(env?: NodeJS.ProcessEnv): number`; `clearsAt(kind: ClearingKind, from: Date, env?: NodeJS.ProcessEnv): Date`.

Spec note (D15, my call): `CODEOWNERS` names both the new directory and the existing money files by path, rather than moving existing files. Moving `src/lib/shop/ledger.ts` and its neighbours would rewrite imports across more than seventy files for no behavioural gain, and `CODEOWNERS` matches paths perfectly well without it. New money logic goes in `src/lib/money/`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('clearing policy', () => {
  it('defaults services to 3 days and digital sales to same-day', () => {
    expect(serviceClearingDays({} as NodeJS.ProcessEnv)).toBe(3)
    expect(digitalClearingDays({} as NodeJS.ProcessEnv)).toBe(0)
  })

  it('honours a valid override and rejects an invalid one', () => {
    expect(serviceClearingDays({ MONEY_SERVICE_CLEARING_DAYS: '5' } as never)).toBe(5)
    expect(serviceClearingDays({ MONEY_SERVICE_CLEARING_DAYS: '-1' } as never)).toBe(3)
    expect(serviceClearingDays({ MONEY_SERVICE_CLEARING_DAYS: '91' } as never)).toBe(3)
    expect(serviceClearingDays({ MONEY_SERVICE_CLEARING_DAYS: 'soon' } as never)).toBe(3)
  })

  it('clears a service exactly 3 days on, to the millisecond', () => {
    const from = new Date('2026-10-18T12:00:00.000Z')
    expect(clearsAt('SERVICE', from, {} as never).toISOString()).toBe('2026-10-21T12:00:00.000Z')
  })

  it('clears a digital sale at the instant it is credited', () => {
    const from = new Date('2026-10-18T12:00:00.000Z')
    expect(clearsAt('DIGITAL_SALE', from, {} as never).getTime()).toBe(from.getTime())
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/money-clearing.test.ts`
Expected: FAIL, cannot resolve `@/lib/money/clearing`.

- [ ] **Step 3: Implement `serviceClearingDays`, `digitalClearingDays` and `clearsAt` in `src/lib/money/clearing.ts`**

Range 0 to 90 inclusive for both, matching `shopEarningHoldDays`. Env names `MONEY_SERVICE_CLEARING_DAYS` and `MONEY_DIGITAL_CLEARING_DAYS`. File header comment states the ASCII rule and cites D2.

- [ ] **Step 4: Write `.github/CODEOWNERS`**

Name the repository owner for `/src/lib/money/`, `/src/lib/shop/ledger.ts`, `/src/lib/shop/payouts.ts`, `/src/lib/wallet/`, `/src/lib/escrow/`, `/src/lib/course-builder/sales.ts`, `/src/lib/coach-products/orders.ts`, `/src/app/api/webhooks/stripe/`, `/src/app/api/cron/`, and `/prisma/schema.prisma`. Add a comment stating that this enforces nothing until branch protection requires review on the GitHub remote, which is an owner-owned setting (D15).

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest __tests__/money-clearing.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/money/clearing.ts __tests__/money-clearing.test.ts .github/CODEOWNERS
git commit -m "feat(money): clearing policy in a restricted money directory"
```

---

### Task 2: Apply the clearing policy to services and digital sales

**Files:**
- Modify: `src/lib/wallet/wallet.ts` (`creditEarning`, around line 140)
- Modify: `src/lib/shop/ledger.ts` (`shopEarningHoldDays` and `creditSales`, lines 22-50)
- Test: `__tests__/wallet.integration.test.ts`, `__tests__/shop-sellers.integration.test.ts`

**Interfaces:**
- Consumes: `clearsAt`, `ClearingKind` from Task 1.
- Produces: no new exports. `creditEarning`'s signature is unchanged; `input.now` keeps meaning the credit instant, not the availability instant.

- [ ] **Step 1: Write the failing tests**

Add to `__tests__/wallet.integration.test.ts`:

```ts
it('a session earning is not available until 3 days on', async () => {
  const now = new Date('2026-10-18T12:00:00.000Z')
  await prisma.$transaction((tx) =>
    creditEarning(tx, { userId, kind: 'SESSION_EARNING', amountCents: 5000, sourceRef: 'escrow:t2a', note: 'test', now })
  )
  expect((await walletBalance(userId, now)).availableCents).toBe(0)
  expect((await walletBalance(userId, new Date('2026-10-21T12:00:00.000Z'))).availableCents).toBe(5000)
})
```

Add to `__tests__/shop-sellers.integration.test.ts`:

```ts
it('a digital sale is available the moment it is credited', async () => {
  const paidAt = new Date('2026-10-18T12:00:00.000Z')
  await creditSales(orderId, paidAt)
  expect((await sellerBalance(sellerUserId, paidAt)).availableCents).toBeGreaterThan(0)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/wallet.integration.test.ts __tests__/shop-sellers.integration.test.ts`
Expected: FAIL. The wallet test fails because `availableCents` is already 5000 at `now`; the shop test fails because the sale is still inside the 7-day hold.

- [ ] **Step 3: Set `availableAt` from the clearing policy in both writers**

In `creditEarning`, `availableAt: clearsAt('SERVICE', input.now ?? new Date())`. Replace the comment "available at once (the escrow or hold that preceded it was the waiting period)" with one citing D2 and the 3-day clearing.

In `src/lib/shop/ledger.ts`, make `shopEarningHoldDays` delegate to `digitalClearingDays` so `SHOP_EARNING_HOLD_DAYS` keeps working for an operator who has set it, and have `creditSales` compute `availableAt` through `clearsAt('DIGITAL_SALE', paidAt)`. Update the accessor's comment: the hold existed so a refund was still possible, and D7 now closes that window after 7 hours.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest __tests__/wallet.integration.test.ts __tests__/shop-sellers.integration.test.ts`
Expected: PASS. Other assertions in both suites may move; compare against a `git stash` baseline before treating a failure as yours.

- [ ] **Step 5: Commit**

```bash
git add src/lib/wallet/wallet.ts src/lib/shop/ledger.ts __tests__/wallet.integration.test.ts __tests__/shop-sellers.integration.test.ts
git commit -m "feat(money): services clear after 3 days, digital sales same-day"
```

---

### Task 3: The withdrawal window

**Files:**
- Create: `src/lib/money/window.ts`
- Test: `__tests__/money-window.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `WITHDRAWAL_ZONE: 'America/New_York'`; `windowOpen(now: Date, env?: NodeJS.ProcessEnv): boolean`; `nextWindowOpensAt(now: Date, env?: NodeJS.ProcessEnv): Date`.

Approach: derive the zone-local weekday, hour and minute with `Intl.DateTimeFormat(WITHDRAWAL_ZONE, { weekday, hour, minute, hour12: false }).formatToParts(now)`. Do not add a dependency and do not compute from a fixed offset. Open from Thursday 16:00 up to but not including Friday 08:00 (D3).

- [ ] **Step 1: Write the failing tests**

```ts
describe('withdrawal window', () => {
  // 2026-10-22 is a Thursday. EDT (UTC-4) is in force in October.
  it('opens at Thursday 16:00 Eastern and not a minute before', () => {
    expect(windowOpen(new Date('2026-10-22T19:59:00Z'))).toBe(false)
    expect(windowOpen(new Date('2026-10-22T20:00:00Z'))).toBe(true)
  })

  it('closes at Friday 08:00 Eastern', () => {
    expect(windowOpen(new Date('2026-10-23T11:59:00Z'))).toBe(true)
    expect(windowOpen(new Date('2026-10-23T12:00:00Z'))).toBe(false)
  })

  it('is shut on every other day', () => {
    expect(windowOpen(new Date('2026-10-21T20:00:00Z'))).toBe(false) // Wednesday
    expect(windowOpen(new Date('2026-10-24T20:00:00Z'))).toBe(false) // Saturday
    expect(windowOpen(new Date('2026-10-26T20:00:00Z'))).toBe(false) // Monday
  })

  // Review Focus 1: EST (UTC-5) is in force in January, so the same wall
  // clock is an hour later in UTC. A fixed-offset implementation fails here.
  it('tracks the zone across the daylight-saving change', () => {
    expect(windowOpen(new Date('2027-01-21T20:59:00Z'))).toBe(false)
    expect(windowOpen(new Date('2027-01-21T21:00:00Z'))).toBe(true)
    expect(windowOpen(new Date('2027-01-22T12:59:00Z'))).toBe(true)
    expect(windowOpen(new Date('2027-01-22T13:00:00Z'))).toBe(false)
  })

  it('reports when the window next opens', () => {
    expect(nextWindowOpensAt(new Date('2026-10-19T12:00:00Z')).toISOString()).toBe('2026-10-22T20:00:00.000Z')
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/money-window.test.ts`
Expected: FAIL, cannot resolve `@/lib/money/window`.

- [ ] **Step 3: Implement `windowOpen` and `nextWindowOpensAt` in `src/lib/money/window.ts`**

Bounds are env-backed per the global constraints: `MONEY_WINDOW_OPEN_DAY` (default `THU`), `MONEY_WINDOW_OPEN_HOUR` (16, range 0-23), `MONEY_WINDOW_CLOSE_DAY` (`FRI`), `MONEY_WINDOW_CLOSE_HOUR` (8, range 0-23). The file comment must say why the zone is an IANA name: literal EST is UTC-5 year round and would open every window an hour late from March to November.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest __tests__/money-window.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/money/window.ts __tests__/money-window.test.ts
git commit -m "feat(money): the Thursday-to-Friday withdrawal window"
```

---

### Task 4: The $100 threshold and the negative-balance guard

**Files:**
- Modify: `src/lib/shop/payouts.ts` (`minWithdrawalCents`, lines 56-60)
- Test: `__tests__/shop-payouts.integration.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `minWithdrawalCents` unchanged in signature; its default becomes 10000.

- [ ] **Step 1: Write the failing tests**

```ts
it('the smallest withdrawal is $100', () => {
  expect(minWithdrawalCents({} as NodeJS.ProcessEnv)).toBe(10000)
})

it('refuses a balance below the floor', async () => {
  await creditLedger(sellerUserId, 9999)
  await expect(withdraw(sellerUserId, null, stubStripe)).rejects.toThrow(/smallest withdrawal/)
})

// Review Focus 5: a refund past zero leaves the seller owing money.
it('refuses a request when the balance is negative', async () => {
  await creditLedger(sellerUserId, -5000)
  await expect(withdraw(sellerUserId, null, stubStripe)).rejects.toThrow(/nothing available/)
  await expect(withdraw(sellerUserId, 1000, stubStripe)).rejects.toThrow(/more than your available balance/)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/shop-payouts.integration.test.ts`
Expected: FAIL on the first two; the negative-balance test should already pass, which is what pins the existing guard against a later regression.

- [ ] **Step 3: Change the `minWithdrawalCents` default to 10000 in `src/lib/shop/payouts.ts`**

Keep `SHOP_MIN_WITHDRAWAL_CENTS` as the override and the `>= 1` validation. Update the comment: the floor is now the owner's $100 threshold (D3), not only a guard against a transfer that is mostly fees.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest __tests__/shop-payouts.integration.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/shop/payouts.ts __tests__/shop-payouts.integration.test.ts
git commit -m "feat(money): raise the withdrawal floor to \$100"
```

---

### Task 5: The payout state table and its migration

**Files:**
- Create: `src/lib/money/payout-state.ts`
- Modify: `prisma/schema.prisma` (`ShopPayoutStatus`, line 6690; `ShopPayout`, line 6696)
- Create: `prisma/migrations/<timestamp>_payout_authorisation/migration.sql`
- Test: `__tests__/money-payout-state.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `PAYOUT_STATUSES` (readonly tuple); `type PayoutStatus`; `type PayoutActor = 'SELLER' | 'ADMIN' | 'SYSTEM'`; `canTransition(from: PayoutStatus, to: PayoutStatus, by: PayoutActor): boolean`; `sourcesFor(to: PayoutStatus, by: PayoutActor): PayoutStatus[]`; `isTerminal(status: PayoutStatus): boolean`.

The table, modelled exactly on `src/lib/coach-products/order-state.ts`:

```
REQUESTED  -> VERIFIED, REJECTED        (SYSTEM verifies; ADMIN rejects)
VERIFIED   -> AUTHORISED, REJECTED      (ADMIN only)
AUTHORISED -> PAID, FAILED              (SYSTEM, in the Friday run)
PAID, FAILED, REJECTED -> terminal
```

`ShopPayout` gains `verifiedAt`, `verificationFailureReason`, `authorisedByUserId`, `authorisedAt`, `rejectedByUserId`, `rejectedAt`, and `queuedAt` (see Task 6).

- [ ] **Step 1: Write the failing tests**

```ts
it('allows only the documented edges', () => {
  expect(canTransition('REQUESTED', 'VERIFIED', 'SYSTEM')).toBe(true)
  expect(canTransition('VERIFIED', 'AUTHORISED', 'ADMIN')).toBe(true)
  expect(canTransition('AUTHORISED', 'PAID', 'SYSTEM')).toBe(true)
})

it('refuses an authorisation that skips verification', () => {
  expect(canTransition('REQUESTED', 'AUTHORISED', 'ADMIN')).toBe(false)
})

it('never lets a seller authorise or pay', () => {
  expect(canTransition('VERIFIED', 'AUTHORISED', 'SELLER')).toBe(false)
  expect(canTransition('AUTHORISED', 'PAID', 'SELLER')).toBe(false)
})

it('names every source state for a move, for an updateMany WHERE', () => {
  expect(sourcesFor('REJECTED', 'ADMIN').sort()).toEqual(['REQUESTED', 'VERIFIED'])
})

it('treats PAID, FAILED and REJECTED as terminal', () => {
  for (const s of ['PAID', 'FAILED', 'REJECTED'] as const) expect(isTerminal(s)).toBe(true)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/money-payout-state.test.ts`
Expected: FAIL, cannot resolve `@/lib/money/payout-state`.

- [ ] **Step 3: Implement the table in `src/lib/money/payout-state.ts`**

Pure and database-free, with the same `EDGES` record shape and the same header comment style as `order-state.ts`, including the ASCII line.

- [ ] **Step 4: Add the enum values and columns to `prisma/schema.prisma`, then migrate**

Run: `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/<timestamp>_payout_authorisation/migration.sql`, strip the pgvector `DROP INDEX`, then `npx prisma migrate deploy`. `ShopPayout` is an existing model so no residency classification change is needed; confirm that in the commit message.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest __tests__/money-payout-state.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/money/payout-state.ts prisma/schema.prisma prisma/migrations __tests__/money-payout-state.test.ts
git commit -m "feat(money): payout states for verification and authorisation"
```

---

### Task 6: Withdrawal becomes a request

**Files:**
- Create: `src/lib/money/requests.ts`
- Modify: `src/app/api/shop/withdraw/route.ts`
- Modify: `src/lib/shop/payouts.ts` (remove the transfer from `withdraw`)
- Test: `__tests__/money-requests.integration.test.ts`

**Interfaces:**
- Consumes: `windowOpen` (Task 3), `minWithdrawalCents` (Task 4), `sourcesFor` (Task 5), `walletLockKey` from `src/lib/wallet/lock.ts`, `sellerBalance` from `src/lib/shop/ledger.ts`.
- Produces: `requestWithdrawal(userId: string, requestedCents: number | null, now?: Date): Promise<{ payoutId: string; amountCents: number; queuedAt: Date }>`.

What changes: steps 1 and 2 of the old `withdraw()` stay (advisory lock, balance read, ledger debit, `ShopPayout` row); steps 3 and 4 move to Task 9's Friday run. The route returns the queued request rather than a transfer result.

Review Focus 3: `queuedAt` is a dedicated `TIMESTAMP(6)` column set from the request, not `createdAt`, which is `TIMESTAMP(3)` and can tie. Order by `queuedAt` then `id` so first-come-first-served is total.

- [ ] **Step 1: Write the failing tests**

```ts
const INSIDE = new Date('2026-10-22T20:30:00Z')  // Thursday, window open
const OUTSIDE = new Date('2026-10-20T20:30:00Z') // Tuesday

it('refuses a request outside the window', async () => {
  await creditLedger(sellerUserId, 20000)
  await expect(requestWithdrawal(sellerUserId, null, OUTSIDE)).rejects.toThrow(/window/i)
})

it('queues a request inside the window and debits the ledger', async () => {
  await creditLedger(sellerUserId, 20000)
  const res = await requestWithdrawal(sellerUserId, null, INSIDE)
  expect(res.amountCents).toBe(20000)
  const payout = await prisma.shopPayout.findUnique({ where: { id: res.payoutId } })
  expect(payout?.status).toBe('REQUESTED')
  expect((await sellerBalance(sellerUserId, INSIDE)).availableCents).toBe(0)
})

it('creates no Stripe transfer', async () => {
  await creditLedger(sellerUserId, 20000)
  await requestWithdrawal(sellerUserId, null, INSIDE)
  expect(stubStripe.createTransfer).not.toHaveBeenCalled()
})

// Review Focus 3: first come, first served must be a total order.
it('orders two requests in the same millisecond deterministically', async () => {
  await creditLedger(sellerA, 20000)
  await creditLedger(sellerB, 20000)
  const [a, b] = await Promise.all([
    requestWithdrawal(sellerA, null, INSIDE),
    requestWithdrawal(sellerB, null, INSIDE),
  ])
  const queue = await prisma.shopPayout.findMany({
    where: { id: { in: [a.payoutId, b.payoutId] } },
    orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
  })
  expect(queue).toHaveLength(2)
  expect(new Set(queue.map((p) => p.id)).size).toBe(2)
})

it('serialises a double click so the same money is spent once', async () => {
  await creditLedger(sellerUserId, 20000)
  const results = await Promise.allSettled([
    requestWithdrawal(sellerUserId, 20000, INSIDE),
    requestWithdrawal(sellerUserId, 20000, INSIDE),
  ])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
})

// Review Focus 5, re-pinned: Task 4 asserted this on withdraw(), which this
// task deletes. The guard has to survive the move, not just exist before it.
it('refuses a request when the balance is negative', async () => {
  await creditLedger(sellerUserId, -5000)
  await expect(requestWithdrawal(sellerUserId, null, INSIDE)).rejects.toThrow(/nothing available/)
  await expect(requestWithdrawal(sellerUserId, 1000, INSIDE)).rejects.toThrow(/more than your available balance/)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/money-requests.integration.test.ts`
Expected: FAIL, cannot resolve `@/lib/money/requests`.

- [ ] **Step 3: Implement `requestWithdrawal` in `src/lib/money/requests.ts`**

Reuse the existing transaction body from `withdraw()` verbatim where it already works: `pg_advisory_xact_lock(hashtext(walletLockKey(userId)))`, the available-entries sum, the `amount <= 0` and `amount > available` and `amount < minWithdrawalCents()` refusals, then the `ShopPayout` and the negative `WITHDRAWAL` entry in the same transaction. Add the window check before the lock and set `queuedAt`. Throw `HttpError(409, ...)` as the existing code does, with a message naming when the window next opens.

- [ ] **Step 4: Strip the transfer from `src/lib/shop/payouts.ts` and point the route at `requestWithdrawal`**

`withdraw()` is replaced by `requestWithdrawal`; delete the Stripe call, the `PAID` update and the `WITHDRAWAL_RETURN` catch from it, leaving those to Task 9. `src/app/api/shop/withdraw/route.ts` returns 201 with the queued request and no longer maps a `FAILED` result to 502.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest __tests__/money-requests.integration.test.ts __tests__/shop-payouts.integration.test.ts`
Expected: PASS. Rewrite any assertion in `shop-payouts.integration.test.ts` that expected an immediate transfer; that behaviour is deliberately gone.

- [ ] **Step 6: Commit**

```bash
git add src/lib/money/requests.ts src/lib/shop/payouts.ts src/app/api/shop/withdraw/route.ts __tests__/money-requests.integration.test.ts __tests__/shop-payouts.integration.test.ts
git commit -m "feat(money): withdrawal becomes a queued request inside the window"
```

---

### Task 7: Automatic Stripe verification

**Files:**
- Create: `src/lib/money/verification.ts`
- Modify: `src/lib/shop/payouts.ts` (`PayoutStripe` interface and `livePayoutStripe`)
- Test: `__tests__/money-verification.integration.test.ts`

**Interfaces:**
- Consumes: `sourcesFor` (Task 5), `payoutDestination` and `PayoutStripe` from `src/lib/shop/payouts.ts`.
- Produces: `verifyPayoutRequest(payoutId: string, stripeApi: PayoutStripe, now?: Date): Promise<{ ok: true } | { ok: false; reason: string }>`. `PayoutStripe` gains `retrieveBalance(): Promise<{ availableCents: number }>`.

This is the owner's "Stripe must authenticate our account before we move any money" (D4 step 2): the connected account must report `payoutsEnabled`, and the platform balance must cover the amount, before any human sees the request.

- [ ] **Step 1: Write the failing tests**

```ts
it('verifies a request whose account is enabled and balance covers it', async () => {
  const { payoutId } = await queueRequest(sellerUserId, 20000)
  const stripeApi = stub({ payoutsEnabled: true, availableCents: 50000 })
  await expect(verifyPayoutRequest(payoutId, stripeApi)).resolves.toEqual({ ok: true })
  expect((await prisma.shopPayout.findUnique({ where: { id: payoutId } }))?.status).toBe('VERIFIED')
})

it('refuses when Stripe has not enabled payouts on the account', async () => {
  const { payoutId } = await queueRequest(sellerUserId, 20000)
  const res = await verifyPayoutRequest(payoutId, stub({ payoutsEnabled: false, availableCents: 50000 }))
  expect(res).toEqual({ ok: false, reason: expect.stringMatching(/payouts/i) })
  const payout = await prisma.shopPayout.findUnique({ where: { id: payoutId } })
  expect(payout?.status).toBe('REQUESTED')
  expect(payout?.verificationFailureReason).toMatch(/payouts/i)
})

it('refuses when the platform balance cannot cover the amount', async () => {
  const { payoutId } = await queueRequest(sellerUserId, 20000)
  const res = await verifyPayoutRequest(payoutId, stub({ payoutsEnabled: true, availableCents: 100 }))
  expect(res.ok).toBe(false)
})

it('does not re-verify an already verified request', async () => {
  const { payoutId } = await queueRequest(sellerUserId, 20000)
  const stripeApi = stub({ payoutsEnabled: true, availableCents: 50000 })
  await verifyPayoutRequest(payoutId, stripeApi)
  await verifyPayoutRequest(payoutId, stripeApi)
  expect(stripeApi.retrieveBalance).toHaveBeenCalledTimes(1)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/money-verification.integration.test.ts`
Expected: FAIL, cannot resolve `@/lib/money/verification`.

- [ ] **Step 3: Implement `verifyPayoutRequest` in `src/lib/money/verification.ts` and add `retrieveBalance` to `PayoutStripe`**

`retrieveBalance` in `livePayoutStripe` reads `stripe.balance.retrieve()` and sums the `usd` available entry. The status move uses the conditional-claim pattern: `updateMany` with `where: { id, status: { in: sourcesFor('VERIFIED', 'SYSTEM') } }`, then check `count`, which is what makes the fourth test pass without a separate read.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest __tests__/money-verification.integration.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/money/verification.ts src/lib/shop/payouts.ts __tests__/money-verification.integration.test.ts
git commit -m "feat(money): verify a payout against Stripe before any human sees it"
```

---

### Task 8: Admin authorisation, with no self-authorisation

**Files:**
- Create: `src/lib/money/authorise.ts`
- Create: `src/app/api/admin/money/payouts/[payoutId]/authorise/route.ts`
- Create: `src/app/api/admin/money/payouts/[payoutId]/reject/route.ts`
- Test: `__tests__/money-authorise.integration.test.ts`

**Interfaces:**
- Consumes: `sourcesFor` (Task 5).
- Produces: `authorisePayout(payoutId: string, adminUserId: string, now?: Date): Promise<void>`; `rejectPayout(payoutId: string, adminUserId: string, reason: string, now?: Date): Promise<void>`.

A rejection returns the money with a `WITHDRAWAL_RETURN` entry, exactly as a Stripe failure does, because the ledger is append-only.

- [ ] **Step 1: Write the failing tests**

```ts
it('authorises a verified request and names the admin', async () => {
  const { payoutId } = await verifiedRequest(sellerUserId, 20000)
  await authorisePayout(payoutId, adminUserId)
  const payout = await prisma.shopPayout.findUnique({ where: { id: payoutId } })
  expect(payout?.status).toBe('AUTHORISED')
  expect(payout?.authorisedByUserId).toBe(adminUserId)
})

// D4, my call: accountability for a money decision has to name someone else.
it('refuses an admin authorising their own withdrawal', async () => {
  const { payoutId } = await verifiedRequest(adminUserId, 20000)
  await expect(authorisePayout(payoutId, adminUserId)).rejects.toThrow(/your own/i)
})

it('refuses an unverified request', async () => {
  const { payoutId } = await queueRequest(sellerUserId, 20000)
  await expect(authorisePayout(payoutId, adminUserId)).rejects.toThrow()
})

it('authorises once under two simultaneous clicks', async () => {
  const { payoutId } = await verifiedRequest(sellerUserId, 20000)
  const results = await Promise.allSettled([
    authorisePayout(payoutId, adminUserId),
    authorisePayout(payoutId, otherAdminUserId),
  ])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
})

it('returns the money to the balance on a rejection', async () => {
  const { payoutId } = await verifiedRequest(sellerUserId, 20000)
  await rejectPayout(payoutId, adminUserId, 'balance disputed')
  expect((await sellerBalance(sellerUserId, new Date())).availableCents).toBe(20000)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/money-authorise.integration.test.ts`
Expected: FAIL, cannot resolve `@/lib/money/authorise`.

- [ ] **Step 3: Implement `authorisePayout` and `rejectPayout` in `src/lib/money/authorise.ts`**

Both move state with a conditional claim over `sourcesFor(...)` and check `count`, which is what makes the simultaneous-click test pass. `authorisePayout` reads the payout's `sellerUserId` and refuses when it equals `adminUserId`.

- [ ] **Step 4: Add the two admin routes**

Both follow the authorisation shape of `src/app/api/admin/disputes/[claimId]/resolve/route.ts`: session, then `role !== 'ADMIN' && role !== 'SUPER_ADMIN'` gives 403. Reject takes a reason of **10 to 300 characters**, validated in `rejectPayout` as well as in the route.

Amended during execution (Ruling 16). An earlier draft said 10 to 2000, copied from the resolve route, but that route writes to an unbounded encrypted column whereas the rejection reason lands in the ledger's `note`, a `VarChar(300)`. Promising 2000 meant silently truncating an admin's written justification for refusing someone's withdrawal. The contract now matches the storage, and the length is checked in the library too so a direct caller cannot lose data.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest __tests__/money-authorise.integration.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/money/authorise.ts "src/app/api/admin/money" __tests__/money-authorise.integration.test.ts
git commit -m "feat(money): a named admin authorises every payout, never their own"
```

---

### Task 9: The Friday run, refunds before payouts

**Files:**
- Create: `src/lib/money/friday-run.ts`
- Create: `src/app/api/cron/friday-settlement/route.ts`
- Test: `__tests__/money-friday-run.integration.test.ts`

**Interfaces:**
- Consumes: `sourcesFor` (Task 5), `PayoutStripe` with `createTransfer` from `src/lib/shop/payouts.ts`.
- Produces: `runFridaySettlement(stripeApi: PayoutStripe, opts?: { now?: Date; limit?: number }): Promise<{ refundsSettled: number; payoutsPaid: number; payoutsFailed: number; payoutsStale: number }>`.

Order is the whole point (D5): refunds settle first, then authorised payouts transfer in `queuedAt` order. The cron authenticates with `CRON_SECRET` and `constantTimeEqual`, copying `src/app/api/cron/course-payouts/route.ts`.

Review Focus 2: verification happened at request time, days earlier. Re-check the seller's available balance immediately before each transfer and skip any payout the balance no longer covers, recording it as stale rather than paying it.

- [ ] **Step 1: Write the failing tests**

```ts
it('settles refunds before it pays anybody', async () => {
  const order = await recordCalls() // records 'refund' and 'transfer' in sequence
  await runFridaySettlement(order.stripeApi)
  expect(order.calls.indexOf('refund')).toBeLessThan(order.calls.indexOf('transfer'))
})

it('transfers only authorised payouts', async () => {
  const requested = await queueRequest(sellerA, 20000)
  const authorised = await authorisedRequest(sellerB, 20000)
  await runFridaySettlement(stubStripe)
  expect((await prisma.shopPayout.findUnique({ where: { id: authorised.payoutId } }))?.status).toBe('PAID')
  expect((await prisma.shopPayout.findUnique({ where: { id: requested.payoutId } }))?.status).toBe('REQUESTED')
})

it('pays in queue order, first come first served', async () => {
  const second = await authorisedRequest(sellerB, 20000, new Date('2026-10-22T21:00:00Z'))
  const first = await authorisedRequest(sellerA, 20000, new Date('2026-10-22T20:00:00Z'))
  await runFridaySettlement(stubStripe)
  expect(stubStripe.createTransfer.mock.calls.map((c) => c[0].metadata.payoutId))
    .toEqual([first.payoutId, second.payoutId])
})

// Review Focus 2: a refund landed between verification and Friday.
it('skips an authorised payout the balance no longer covers', async () => {
  const { payoutId } = await authorisedRequest(sellerUserId, 20000)
  await reverseEarning({ userId: sellerUserId, amountCents: 20000, sourceRef: 'refund:rf1', note: 'refund' })
  const result = await runFridaySettlement(stubStripe)
  expect(result.payoutsStale).toBe(1)
  expect(stubStripe.createTransfer).not.toHaveBeenCalled()
  expect((await prisma.shopPayout.findUnique({ where: { id: payoutId } }))?.status).toBe('AUTHORISED')
})

it('returns the money and marks FAILED when Stripe refuses', async () => {
  const { payoutId } = await authorisedRequest(sellerUserId, 20000)
  await runFridaySettlement(refusingStripe)
  expect((await prisma.shopPayout.findUnique({ where: { id: payoutId } }))?.status).toBe('FAILED')
  expect((await sellerBalance(sellerUserId, new Date())).availableCents).toBe(20000)
})

it('is idempotent across two runs', async () => {
  const { payoutId } = await authorisedRequest(sellerUserId, 20000)
  await runFridaySettlement(stubStripe)
  await runFridaySettlement(stubStripe)
  expect(stubStripe.createTransfer).toHaveBeenCalledTimes(1)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/money-friday-run.integration.test.ts`
Expected: FAIL, cannot resolve `@/lib/money/friday-run`.

- [ ] **Step 3: Implement `runFridaySettlement` in `src/lib/money/friday-run.ts`**

Settle refunds first, then select `AUTHORISED` payouts ordered by `queuedAt` then `id`. Per payout: take the seller's wallet lock, re-read the available balance, skip as stale when it no longer covers the amount, otherwise claim `AUTHORISED -> PAID` conditionally and call `createTransfer` with the existing key `shop-withdrawal-${payoutId}` so a replayed run cannot pay twice. On refusal, claim `FAILED` and write `WITHDRAWAL_RETURN`, exactly as the old `withdraw()` catch did.

- [ ] **Step 4: Add the cron route**

Copy the `CRON_SECRET` and `constantTimeEqual` guard and `maxDuration = 300` from `src/app/api/cron/course-payouts/route.ts`. Return counts only, never amounts or user ids.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest __tests__/money-friday-run.integration.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/money/friday-run.ts src/app/api/cron/friday-settlement __tests__/money-friday-run.integration.test.ts
git commit -m "feat(money): the Friday run settles refunds before it pays anybody"
```

---

### Task 10: Courses move to the wallet

**Files:**
- Modify: `src/lib/course-builder/sales.ts` (`payOne` around line 258, `refundSale` around line 357)
- Delete: `src/app/api/cron/course-payouts/route.ts`
- Test: `__tests__/course-sales.integration.test.ts`

**Interfaces:**
- Consumes: `creditEarning` and `reverseEarning` from `src/lib/wallet/wallet.ts`, `clearsAt` (Task 1).
- Produces: `runCoursePayouts` is removed. Nothing consumes it after this task.

Spec R1. A course sale credits the coach's wallet with `COURSE_EARNING` and `sourceRef: 'course-sale:<id>'`, which the ledger's unique index on `(sourceRef, kind)` already makes idempotent. Sales already `TRANSFERRED` keep reversing through `reverseTransfer`, because that money has genuinely left; only `PAID` sales take the new path.

- [ ] **Step 1: Write the failing tests**

```ts
it('credits the coach wallet instead of transferring', async () => {
  const sale = await paidSale({ coachPayoutCents: 8000 })
  await settleCourseSale(sale.id)
  expect(stubStripe.createTransfer).not.toHaveBeenCalled()
  const entry = await prisma.shopSellerLedgerEntry.findUnique({
    where: { sourceRef_kind: { sourceRef: `course-sale:${sale.id}`, kind: 'COURSE_EARNING' } },
  })
  expect(entry?.amountCents).toBe(8000)
})

it('credits once when settled twice', async () => {
  const sale = await paidSale({ coachPayoutCents: 8000 })
  await settleCourseSale(sale.id)
  await settleCourseSale(sale.id)
  const entries = await prisma.shopSellerLedgerEntry.findMany({
    where: { sourceRef: `course-sale:${sale.id}`, kind: 'COURSE_EARNING' },
  })
  expect(entries).toHaveLength(1)
})

it('reverses a wallet credit on refund, without touching Stripe transfers', async () => {
  const sale = await paidSale({ coachPayoutCents: 8000 })
  await settleCourseSale(sale.id)
  await refundSale(adminActor, sale.id, stubStripe)
  expect(stubStripe.reverseTransfer).not.toHaveBeenCalled()
  expect((await walletBalance(coachUserId, new Date())).availableCents).toBeLessThanOrEqual(0)
})

it('still reverses the transfer for a sale paid out the old way', async () => {
  const sale = await transferredSale({ coachPayoutCents: 8000, stripeTransferId: 'tr_old' })
  await refundSale(adminActor, sale.id, stubStripe)
  expect(stubStripe.reverseTransfer).toHaveBeenCalledWith('tr_old', { amount: 8000 }, expect.any(String))
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/course-sales.integration.test.ts`
Expected: FAIL. The first test fails because `payOne` still transfers.

- [ ] **Step 3: Replace the transfer in `payOne` with `creditEarning`**

Rename the exported entry point to `settleCourseSale(saleId: string, now?: Date): Promise<void>`, credit inside the same transaction as the sale's status move so the credit and the move happen together or not at all, and drop `transferAfter` from the selection criteria: the clearing period now lives on the ledger entry, not on the sale. Keep `COURSE_PAYOUT_HOLD_DAYS` honoured for sales created before this deploy, so in-flight sales are grandfathered rather than migrated.

- [ ] **Step 4: Point `refundSale` at `reverseEarning` for wallet-credited sales**

Branch on `sale.status`: `TRANSFERRED` keeps `reverseTransfer`; a wallet-credited sale calls `reverseEarning` with the same `sourceRef`. Keep the existing comment's reasoning about the platform never being out of pocket for a transfer it cannot recover.

- [ ] **Step 5: Delete the cron route and its references**

Remove `src/app/api/cron/course-payouts/route.ts`. Grep for `runCoursePayouts` and `myvow-cron-course-payouts` and remove every reference, including the systemd timer named in the deleted file's comment. Report any deployment file you cannot change so the owner can retire the timer.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx jest __tests__/course-sales.integration.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 7: Commit**

```bash
git add src/lib/course-builder/sales.ts __tests__/course-sales.integration.test.ts
git rm src/app/api/cron/course-payouts/route.ts
git commit -m "feat(money): course sales credit the wallet instead of paying out directly"
```

---

### Task 11: Routes out for a balance below the floor

**Files:**
- Create: `src/lib/money/below-floor.ts`
- Create: `src/app/api/admin/money/payouts/initiate/route.ts`
- Test: `__tests__/money-below-floor.integration.test.ts`

**Interfaces:**
- Consumes: `requestWithdrawal` (Task 6), `verifyPayoutRequest` (Task 7), `authorisePayout` (Task 8).
- Produces: `adminInitiatedPayout(input: { sellerUserId: string; adminUserId: string; reason: string; now?: Date }): Promise<{ payoutId: string }>`; `sweepDormantBalances(opts?: { now?: Date; limit?: number }): Promise<{ noticesSent: number; swept: number }>`.

Spec A6: the $100 floor governs the seller's own control, not whether their money is reachable. All three routes out still go through verification and a named admin, so none of them is a path around the human gate.

- [ ] **Step 1: Write the failing tests**

```ts
it('lets an admin initiate a payout below the floor', async () => {
  await creditLedger(sellerUserId, 4000)
  const { payoutId } = await adminInitiatedPayout({ sellerUserId, adminUserId, reason: 'account closure' })
  expect((await prisma.shopPayout.findUnique({ where: { id: payoutId } }))?.amountCents).toBe(4000)
})

it('still refuses the seller their own below-floor withdrawal', async () => {
  await creditLedger(sellerUserId, 4000)
  await expect(requestWithdrawal(sellerUserId, null, INSIDE)).rejects.toThrow(/smallest withdrawal/)
})

it('an admin-initiated payout still needs verification and authorisation', async () => {
  await creditLedger(sellerUserId, 4000)
  const { payoutId } = await adminInitiatedPayout({ sellerUserId, adminUserId, reason: 'account closure' })
  expect((await prisma.shopPayout.findUnique({ where: { id: payoutId } }))?.status).toBe('REQUESTED')
})

it('notices a dormant balance before it sweeps it', async () => {
  await creditLedger(sellerUserId, 4000, new Date('2025-01-01T00:00:00Z'))
  const first = await sweepDormantBalances({ now: new Date('2026-10-18T00:00:00Z') })
  expect(first).toEqual({ noticesSent: 1, swept: 0 })
})

it('sweeps only after the notice period has elapsed', async () => {
  await creditLedger(sellerUserId, 4000, new Date('2025-01-01T00:00:00Z'))
  await sweepDormantBalances({ now: new Date('2026-10-18T00:00:00Z') })
  const second = await sweepDormantBalances({ now: new Date('2026-11-18T00:00:00Z') })
  expect(second.swept).toBe(1)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/money-below-floor.integration.test.ts`
Expected: FAIL, cannot resolve `@/lib/money/below-floor`.

- [ ] **Step 3: Implement `adminInitiatedPayout` and `sweepDormantBalances` in `src/lib/money/below-floor.ts`**

`adminInitiatedPayout` reuses `requestWithdrawal`'s transaction body but skips the window and the floor, recording the admin and the reason; it does not skip verification or authorisation. `sweepDormantBalances` is driven by env-backed accessors `MONEY_DORMANT_DAYS` (default 365, range 90-1095) and `MONEY_DORMANT_NOTICE_DAYS` (default 30, range 7-90), and sends its notice through the existing notification path in `src/lib/notifications/events.ts`.

- [ ] **Step 4: Add the admin route**

Same admin guard as Task 8's routes. Reason of 10 to 300 characters, matching Ruling 16: the reason is stored in the ledger's `note` column, so the contract matches the storage and the length is validated in the library as well as the route.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest __tests__/money-below-floor.integration.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/money/below-floor.ts src/app/api/admin/money/payouts/initiate __tests__/money-below-floor.integration.test.ts
git commit -m "feat(money): closure, dormancy and admin routes out below the floor"
```

---

### Task 12: Chargebacks on every surface

**Files:**
- Create: `src/lib/money/chargeback.ts`
- Modify: `prisma/schema.prisma` (`ShopLedgerKind`, line 6605)
- Create: `prisma/migrations/<timestamp>_chargeback_ledger_kind/migration.sql`
- Modify: `src/app/api/webhooks/stripe/route.ts` (lines 117-153)
- Test: `__tests__/money-chargeback.integration.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `recordChargeback(input: { paymentIntentId: string | null; chargeId: string | null; amountCents: number; disputeId: string }): Promise<{ matched: 'escrow' | 'shop' | 'course' | 'coach-product' | 'platform' | null }>`. `ShopLedgerKind` gains `CHARGEBACK`.

Spec A2: whoever the money came from bears it. A chargeback against a seller's sale debits that seller's wallet, past zero if need be, and future earnings repay it. A chargeback against a MyVow sale is MyVow's and writes no seller entry.

Review Focus 4: idempotent per dispute. The unique index on `(sourceRef, kind)` does the work with `sourceRef: 'chargeback:<disputeId>'`.

- [ ] **Step 1: Write the failing tests**

```ts
it('debits the seller when the sale was theirs', async () => {
  const sale = await paidShopOrder({ sellerUserId, amountCents: 5000, paymentIntentId: 'pi_1' })
  const res = await recordChargeback({ paymentIntentId: 'pi_1', chargeId: null, amountCents: 5000, disputeId: 'dp_1' })
  expect(res.matched).toBe('shop')
  expect((await sellerBalance(sellerUserId, new Date())).availableCents).toBe(-5000)
})

it('matches a course sale and a coach product order', async () => {
  await paidCourseSale({ paymentIntentId: 'pi_2' })
  expect((await recordChargeback({ paymentIntentId: 'pi_2', chargeId: null, amountCents: 5000, disputeId: 'dp_2' })).matched).toBe('course')
  await paidCoachProductOrder({ paymentIntentId: 'pi_3' })
  expect((await recordChargeback({ paymentIntentId: 'pi_3', chargeId: null, amountCents: 5000, disputeId: 'dp_3' })).matched).toBe('coach-product')
})

it('writes no seller entry for a MyVow sale', async () => {
  await paidShopOrder({ sellerUserId: null, amountCents: 5000, paymentIntentId: 'pi_4' })
  const res = await recordChargeback({ paymentIntentId: 'pi_4', chargeId: null, amountCents: 5000, disputeId: 'dp_4' })
  expect(res.matched).toBe('platform')
  expect(await prisma.shopSellerLedgerEntry.count({ where: { kind: 'CHARGEBACK' } })).toBe(0)
})

// Review Focus 4: the sale was already refunded, so the seller must not pay twice.
it('debits once for a replayed dispute webhook', async () => {
  await paidShopOrder({ sellerUserId, amountCents: 5000, paymentIntentId: 'pi_5' })
  await recordChargeback({ paymentIntentId: 'pi_5', chargeId: null, amountCents: 5000, disputeId: 'dp_5' })
  await recordChargeback({ paymentIntentId: 'pi_5', chargeId: null, amountCents: 5000, disputeId: 'dp_5' })
  expect(await prisma.shopSellerLedgerEntry.count({ where: { sourceRef: 'chargeback:dp_5' } })).toBe(1)
})

it('reports no match for a payment that is not ours', async () => {
  const res = await recordChargeback({ paymentIntentId: 'pi_none', chargeId: null, amountCents: 5000, disputeId: 'dp_6' })
  expect(res.matched).toBeNull()
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest __tests__/money-chargeback.integration.test.ts`
Expected: FAIL, cannot resolve `@/lib/money/chargeback`.

- [ ] **Step 3: Add `CHARGEBACK` to `ShopLedgerKind` and migrate**

Same migration procedure as Task 5. Document the kind in the schema comment block alongside the other kinds.

- [ ] **Step 4: Implement `recordChargeback` in `src/lib/money/chargeback.ts`**

Try each surface in turn by payment reference: escrow first, keeping the existing `CHARGED_BACK` transition so current behaviour is unchanged, then shop order, course sale, coach product order. A matched seller sale writes a negative `CHARGEBACK` entry with `sourceRef: 'chargeback:<disputeId>'`. A match with no seller returns `'platform'` and writes nothing.

- [ ] **Step 5: Call it from the webhook**

Replace the escrow-only block at lines 117-153 with a call to `recordChargeback`. Keep the `console.warn` for a null match and keep the existing comment about chargeback rights not being contractable away.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx jest __tests__/money-chargeback.integration.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 7: Commit**

```bash
git add src/lib/money/chargeback.ts prisma/schema.prisma prisma/migrations src/app/api/webhooks/stripe/route.ts __tests__/money-chargeback.integration.test.ts
git commit -m "feat(money): chargebacks land on whoever the money came from"
```

---

## Final verification

- [ ] **Run the whole suite**

Run: `npm test`
Expected: no new failures against the pre-branch baseline. The suite is not green; take a baseline with `git stash` before attributing any failure to this work.

- [ ] **Typecheck**

Run: `npm run typecheck`
Expected: clean. If it reports a single error inside `.next/types/validator.ts`, that generated file is corrupt and hides every other error; delete that one file and run again.

- [ ] **Confirm plain ASCII across the new files**

Run: `LC_ALL=C grep -rn '[^ -~]' src/lib/money/ .github/CODEOWNERS`
Expected: no output.

## Owner-owned steps after this phase

- Branch protection on the GitHub remote requiring the owner's review for the paths in `.github/CODEOWNERS`, without which it enforces nothing.
- Retire the `myvow-cron-course-payouts` systemd timer and schedule the new `friday-settlement` cron.
- Set `SHOP_MIN_WITHDRAWAL_CENTS` to 10000, or accept the new default.
- Confirm `SHOW default_transaction_isolation` is READ COMMITTED in production, which the conditional-claim pattern depends on.
