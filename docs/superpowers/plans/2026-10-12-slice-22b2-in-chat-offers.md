# Slice 22b-2: Custom Offers Inside the Storefront Chat

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a coach close a client inside the storefront chat -- compose a priced offer, send it into the thread, and have the buyer accept it into the existing escrow rail.

**Architecture:** This is mostly wiring, not building. `ServiceQuote` already carries a bespoke price, a hashed scope agreement, an enforced expiry, four of the five statuses, a working send route and a working accept route that charges through escrow and honours the clinical gate. This slice adds the four columns the in-chat pattern needs, a `DECLINED` status, an `OFFER` message kind so the offer appears in the thread in sequence, a compose UI for the coach, and accept/decline for the buyer.

**Tech Stack:** Next.js App Router (RSC + client components), Prisma on Postgres, zod at the API boundary, jest (`--runInBand`), Tailwind.

**Spec:** `docs/superpowers/specs/2026-10-10-slice-22-coach-storefront-and-gigs-design.md` section 4.5, as amended 2026-10-12

## What already exists -- read this before writing anything

Do not rebuild any of it.

- **`ServiceQuote`** (`prisma/schema.prisma`): `counselorId`, `subjectId` (the client's pseudonymous token), `title`, `description`, `amountCents`, `currency`, `includedDeliverables`, `exclusions`, `contentHash`, `expiresAt`, `status`, `acceptedEscrowId`.
- **`QuoteStatus`**: `SENT | ACCEPTED | EXPIRED | WITHDRAWN`.
- **Send:** `POST /api/counselor/quotes` -- validates, resolves the client by email to a `subjectId`, hashes the scope with `hashScope(included, exclusions)`, sets `expiresAt` from `expiresInDays`.
- **Accept:** `POST /api/counseling/quotes/[quoteId]/accept` -- checks the verdict (including `QUOTE_EXPIRED`), calls **`requireClinicalGates`**, then `createBooking({ subjectId, counselorId, serviceId: null, grossCents, ..., gateway: stripeGateway })` and records `acceptedEscrowId`.
- **`createBooking`** (`src/lib/escrow/ledger.ts`): refuses when the counselor is unapproved or `payoutsEnabled` is false, freezes `platformFeeBps`, and returns `{ escrowId, checkoutUrl }`. Its own comment says `serviceId: null` is "for a bespoke quote, which carries its own agreed deliverables".
- **`moderatePromotionRequest`** (`src/lib/ai/agents.ts`): the advisory-moderation pattern -- returns `{ flagged, reason? }`, defaults to unflagged on any failure, never blocks.
- **The chat thread** from slice 22b-1: `Conversation` / `Message`, `GET`/`POST /api/coach/chat/[handle]`, and `StorefrontChat.tsx`.

**There is no coach-side UI for sending a quote today.** The API exists and nothing calls it.

## Owner decisions this plan implements

1. **Extend `ServiceQuote`; do not add a `CoachOffer`.** A second bespoke-pricing table would mean two expiry semantics, two escrow wirings and two acceptance paths.
2. **The clinical gate is mandatory.** Accepting an offer calls `requireClinicalGates` before any escrow exists, exactly as the existing quote acceptance does. A bespoke price is still the start of a covered-entity relationship: from a clinical therapist it owes the notice under 45 CFR 164.520(c)(2)(i) and a signed BAA. Pastoral coaches pass straight through.
3. **`PRODUCT_LINK` is refused by the API until Slice 22c**, which builds the product checkout its acceptance depends on. A coach must not be able to send an offer a buyer cannot accept.

## Global Constraints

- **Plain ASCII only.** Non-ASCII is silently transliterated in this repository. Use HTML entities in JSX (`&mdash;`, `&rsquo;`) and `--` in comments. Verify by codepoint: `grep -nP '[^\x00-\x7F]'`. A dash that LOOKS fine in a terminal may be U+2014. Some files carry pre-existing non-ASCII -- only ADDED lines must be clean.
- **`npm run lint` is a real gate and starts from zero.** `eslint src --ext .ts,.tsx --max-warnings 0`. It must stay exit 0; any failure is yours. `react/no-unescaped-entities` makes a raw apostrophe in JSX text an error.
- **Run tests as:** `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude"`. The bare command exhausts Postgres connections; the `.claude` worktrees hold duplicate copies of every test file.
- **The jest suite is NOT green and its failures are non-deterministic** (`FATAL: sorry, too many clients already`). Judge only the suites you touch, run in isolation.
- **Integration tests** need `@jest-environment node`, `export {}`, and the repoint-then-require pattern (set `process.env.DATABASE_URL` to `myvow_test` BEFORE any `require` of app code). Any destructive statement must first assert `SELECT current_database()` equals `myvow_test` and throw otherwise.
- **Migrations:** `prisma migrate diff --from-migrations` REQUIRES `--shadow-database-url`; create a scratch database, diff, drop it. **Every diff this repo emits contains a pgvector `DROP INDEX` you MUST delete before applying.** Then `migrate deploy`, `prisma generate`, `npm run db:check` (expects "No drift"), and **`npm run test:db:reset`** before any integration suite.
- **New Prisma models go in `MODEL_CLASSIFICATION`** (`src/lib/residency/classification.ts`) or the residency test fails the build. This slice adds no new model, but it does add enum members.
- **Money is integer minor units.** `amountCents`, never a float.
- **Ownership is fail-closed:** another user's row is a **404**, never a 403.
- **Components holding state need `'use client'`** or the page renders blank (RSC boundary).
- **Do not start a dev server.** One may be on port 3001.
- Commit per task. Local `main`; **do not push**.

## Review Focus

Five input classes the spec implies that no happy path exercises. Each has its test pinned to the task that owns it.

1. **A coach with no `Counselor` row, or with `payoutsEnabled` false**, must not be able to send an offer at all -- otherwise a buyer accepts something that cannot be charged or paid out. Refuse at compose time, not at acceptance -- Task 3.
2. **Someone other than the named buyer accepting an offer**, or a buyer accepting another coach's offer, must be a 404 and must leave the status untouched -- Task 4.
3. **An expired, declined, withdrawn or already-accepted offer must not be acceptable**, and a second accept of the same offer must not create a second escrow. The status transition and the escrow creation must be atomic against a double-click -- Task 4.
4. **A clinical therapist's offer accepted without the notice or BAA** is the compliance failure this slice must not ship. The gate must run before any escrow row exists, and its refusal must be surfaced, not swallowed -- Task 4.
5. **A `PRODUCT_LINK` offer** must be refused at compose with an actionable message, so a coach never sends one a buyer cannot accept -- Task 3.

---

### Task 1: Extend the quote schema

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_service_quote_in_chat/migration.sql`

**Interfaces:**
- Consumes: nothing.
- Produces: `ServiceQuote.conversationId String?`, `.kind QuoteKind @default(CUSTOM_SESSION)`, `.durationLabel String?`, `.deliveryDays Int?`; `enum QuoteKind { CUSTOM_SESSION BUNDLE PRODUCT_LINK }`; `QuoteStatus` gains `DECLINED`.

- [ ] **Step 1: Add the columns and enum members**

In `prisma/schema.prisma`, inside `ServiceQuote`, after `acceptedEscrowId`:

```prisma
  /// The chat thread this offer was sent into. NULL for a quote sent outside
  /// a conversation, which is how every quote before this slice was created --
  /// so this stays optional rather than backfilled.
  conversationId String?
  conversation   Conversation? @relation(fields: [conversationId], references: [id], onDelete: SetNull)

  kind QuoteKind @default(CUSTOM_SESSION)

  /// The coach's own words for the shape of the work: "90 minutes",
  /// "3 sessions over a month". Free text because a bespoke offer is bespoke.
  durationLabel String?
  deliveryDays  Int?
```

`onDelete: SetNull` deliberately: deleting a conversation must not delete the financial record of an offer that may already have been accepted and charged.

Add the back-relation `quotes ServiceQuote[]` to `Conversation`.

Add the enum and extend the existing one:

```prisma
enum QuoteKind {
  CUSTOM_SESSION
  BUNDLE
  /// Accepted into the enum but refused by the API until Slice 22c builds the
  /// product checkout its acceptance depends on. A coach must not be able to
  /// send an offer a buyer cannot accept.
  PRODUCT_LINK
}
```

and add `DECLINED` to `QuoteStatus`, with a comment: today a client can only let a quote lapse, and "no thanks" is a different fact from "ran out of time".

Also in this task, so the whole slice needs ONE migration and Task 3 never has
to write a placeholder message: `MessageKind` gains `OFFER`, and `Message`
gains

```prisma
  /// A real relation, unlike attachmentMediaId which this schema deliberately
  /// leaves un-FK'd: an offer is a commerce object, and a message pointing at
  /// a deleted offer would be a priced promise with nothing behind it.
  offerId String?
  offer   ServiceQuote? @relation(fields: [offerId], references: [id], onDelete: Restrict)
```

`onDelete: Restrict`, not Cascade: an accepted offer is a financial record and
must not vanish with a message. Add the back-relation to `ServiceQuote`.

- [ ] **Step 2: Generate and apply the migration**

```bash
SHADOW="postgresql://postgres:postgres@localhost:5433/myvow_shadow_22b2"
npx prisma db execute --url "postgresql://postgres:postgres@localhost:5433/postgres" \
  --stdin <<< 'DROP DATABASE IF EXISTS myvow_shadow_22b2; CREATE DATABASE myvow_shadow_22b2;'
npx prisma migrate diff --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "$SHADOW" --script > prisma/migrations/temp.sql
```

**Delete the pgvector `DROP INDEX "sermon_chunks_embedding_idx"` line.** Confirm what remains is only: one `CREATE TYPE "QuoteKind"`, two `ALTER TYPE ... ADD VALUE` (`QuoteStatus.DECLINED` and `MessageKind.OFFER`), four `ALTER TABLE "service_quotes" ADD COLUMN`, one `ALTER TABLE "messages" ADD COLUMN "offerId"`, and two foreign keys. **If anything else appears, STOP and report rather than applying.**

```bash
mkdir -p prisma/migrations/20261012140000_service_quote_in_chat
mv prisma/migrations/temp.sql prisma/migrations/20261012140000_service_quote_in_chat/migration.sql
npx prisma migrate deploy
npx prisma generate
npx prisma db execute --url "postgresql://postgres:postgres@localhost:5433/postgres" \
  --stdin <<< 'DROP DATABASE IF EXISTS myvow_shadow_22b2;'
```

**A caution specific to this migration:** Postgres cannot use a new enum value in the same transaction that adds it. If `migrate deploy` fails on the `ALTER TYPE`, split the migration so `ADD VALUE` lands in its own statement before anything references `DECLINED`. Nothing in this task references it, so this should not arise -- but say in your report whether it did.

- [ ] **Step 3: Verify**

Run: `npm run db:check` -- expects "No drift", with the pgvector `DROP INDEX` reported as ignored.
Run: `npm run test:db:reset` -- expects "myvow_test is ready."
Run: `npx tsc --noEmit` and `npm run lint` -- both exit 0.
Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "residency"` -- PASS (no new model, so no classification change; this proves nothing was missed).

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(coach): in-chat fields on ServiceQuote

Four optional columns and two enum members rather than a second bespoke-pricing
table. conversationId is nullable because every quote before this slice was
sent outside a chat, and SetNull because deleting a conversation must not
delete the financial record of an offer that may already have been charged.

QuoteStatus gains DECLINED: today a client can only let a quote lapse, and
'no thanks' is a different fact from 'ran out of time'."
```

---

### Task 2: The offer repository

**Files:**
- Create: `src/lib/coach-offers/offers.ts`
- Create: `__tests__/coach-offers.integration.test.ts`

**Interfaces:**
- Consumes: `prisma`; `hashScope` from `@/lib/escrow/scope`.
- Produces:
  - `type OfferKind = 'CUSTOM_SESSION' | 'BUNDLE' | 'PRODUCT_LINK'`
  - `OFFER_SENDABLE_KINDS: readonly OfferKind[]` -- `['CUSTOM_SESSION', 'BUNDLE']`
  - `createOffer(input): Promise<{ id: string }>`
  - `listThreadOffers(conversationId: string, viewerUserId: string)`
  - `offerForBuyer(quoteId: string, buyerSubjectId: string)` -- null when not theirs
  - `declineOffer(quoteId: string, buyerSubjectId: string): Promise<boolean>`
  - `withdrawOffer(quoteId: string, counselorId: string): Promise<boolean>`
  - `effectiveStatus(quote: { status: string; expiresAt: Date }, now?: Date): string` -- pure; returns `'EXPIRED'` for a `SENT` quote past `expiresAt`

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-offers.integration.test.ts` with the standard integration boilerplate. Cover:

```ts
describe('effectiveStatus (pure)', () => {
  it('REGRESSION: a SENT quote past its expiry reads EXPIRED without a job having run', () => {
    // Expiry is lazy here, as it is for boostedUntil and UserPresence.
    const past = new Date(Date.now() - 1000)
    expect(effectiveStatus({ status: 'SENT', expiresAt: past })).toBe('EXPIRED')
  })
  it('leaves a terminal status alone even if the expiry has passed', () => {
    const past = new Date(Date.now() - 1000)
    for (const status of ['ACCEPTED', 'DECLINED', 'WITHDRAWN']) {
      expect(effectiveStatus({ status, expiresAt: past })).toBe(status)
    }
  })
  it('a SENT quote inside its window is still SENT', () => {
    expect(effectiveStatus({ status: 'SENT', expiresAt: new Date(Date.now() + 60_000) })).toBe('SENT')
  })
})

describe('createOffer', () => {
  it('stores the offer against the thread with a hashed scope', async () => { /* assert conversationId, contentHash non-empty, status SENT */ })
  it('REGRESSION: a scope hash is stable for the same text and differs for different text', async () => { /* two offers, same scope -> same hash; changed exclusions -> different */ })
})

describe('offerForBuyer / declineOffer / withdrawOffer', () => {
  it('REGRESSION: another buyer cannot read or decline an offer', async () => {
    // Fail-closed: not theirs is null / false, never a 403.
    expect(await offerForBuyer(quoteId, otherSubjectId)).toBeNull()
    expect(await declineOffer(quoteId, otherSubjectId)).toBe(false)
    // and the status is untouched
  })
  it('REGRESSION: another coach cannot withdraw an offer', async () => { /* false, status untouched */ })
  it('declining moves SENT to DECLINED, and a second decline is a no-op', async () => { /* second call false, declinedAt unchanged */ })
  it('REGRESSION: an ACCEPTED offer cannot be declined or withdrawn', async () => { /* both false */ })
})

describe('listThreadOffers', () => {
  it('returns the thread offers for a participant, newest last', async () => { /* ... */ })
  it('REGRESSION: a non-participant gets nothing', async () => { /* empty, not a throw */ })
})
```

Write the fixtures: a `Counselor` with `isApproved: true` and `payoutsEnabled: true`, a `CoachProfile` linked to it, a buyer `User` (use its `subjectId`), a `Conversation` with both participants.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-offers"`
Expected: FAIL -- cannot find `@/lib/coach-offers/offers`.

- [ ] **Step 3: Write the repository**

Create `src/lib/coach-offers/offers.ts`. Requirements, in this repo's established style:

- Every status-changing write uses `updateMany` scoped by BOTH the id and the owner (`subjectId` for the buyer, `counselorId` for the coach) **and** by the statuses it is legal to move from -- e.g. decline is `where: { id, subjectId, status: 'SENT' }`. The returned count decides true/false. That makes ownership and the legal transition one atomic check, with no read-then-write window, and means a not-owned id is indistinguishable from an illegal transition.
- `effectiveStatus` is pure and exported, so the lazy expiry rule is testable without a database. Nothing schedules a sweep -- the same approach as `boostedUntil` and `UserPresence`.
- `createOffer` hashes the scope with `hashScope`, exactly as `POST /api/counselor/quotes` does, so what was promised cannot be rewritten after the fact.
- Document at the top that authz for the ROUTE-level concerns (block checks, coach payability) lives in the route, not here -- or the next reader will assume this layer covers it.

- [ ] **Step 4: Run test to verify it passes**

Run the same command. Expected: PASS.
Run `npx tsc --noEmit` and `npm run lint` -- both exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/lib/coach-offers __tests__/coach-offers.integration.test.ts
git commit -m "feat(coach): the in-chat offer repository

Every status change is an updateMany scoped by id, owner AND legal source
status, so ownership and the transition are one atomic check with no
read-then-write window -- and a not-owned id is indistinguishable from an
illegal transition. Expiry is lazy and pure, so nothing has to sweep."
```

---

### Task 3: Compose and send an offer

**Files:**
- Create: `src/app/api/coach/offers/route.ts`
- Create: `__tests__/coach-offers-routes.integration.test.ts`

**Interfaces:**
- Consumes: `createOffer`, `OFFER_SENDABLE_KINDS` (Task 2); `handle`, `requireActor`, `limitWrites`, `parseBody`, `HttpError` from `@/lib/coach-storefront/http`; `moderatePromotionRequest` from `@/lib/ai/agents`; `isBlockedEither` from `@/lib/social/block`; `notify`.
- Produces: `POST /api/coach/offers`.

- [ ] **Step 1: Write the failing test**

Create `__tests__/coach-offers-routes.integration.test.ts`, mocking `getServerSession` as `__tests__/coach-storefront-routes.integration.test.ts` does. Cover:

```ts
it('a coach sends an offer into her own thread', async () => { /* 201, row exists with conversationId */ })
it('REGRESSION: refuses a coach with no Counselor row', async () => { /* 403, nothing written */ })
it('REGRESSION: refuses a coach whose payoutsEnabled is false', async () => {
  // Taking money that cannot be paid out is worse than refusing the sale --
  // the same rule createBooking enforces, moved to compose time so the buyer
  // never sees an offer that cannot be charged.
  /* 403, nothing written */
})
it('REGRESSION: refuses PRODUCT_LINK until the product checkout exists', async () => {
  /* 400, message mentions it is not available yet, nothing written */
})
it('REGRESSION: a non-participant coach cannot send into a thread', async () => { /* 404, nothing written */ })
it('REGRESSION: a blocked pair cannot be sent an offer', async () => { /* 404 or 403 per the route rule, nothing written */ })
it('rejects a non-integer, negative or oversized amount', async () => { /* 400 each */ })
it('rejects a missing or too-short scope', async () => { /* 400 */ })
it('records a moderation flag without blocking the send', async () => {
  // Advisory only, like moderatePromotionRequest: flagged for an admin,
  // never silently auto-removed.
})
it('401 for a signed-out caller, with nothing written', async () => { /* ... */ })
```

- [ ] **Step 2: Run test to verify it fails**

Expected: FAIL -- cannot find the route module.

- [ ] **Step 3: Write the route**

`POST /api/coach/offers`:

1. `requireActor()`, then `limitWrites(actor, 'coach-offers', 20)`.
2. Resolve the caller's `CoachProfile` AND its `Counselor`. **Refuse with 403 when there is no counselor row, when `isApproved` is false, or when `payoutsEnabled` is false** -- with a message telling her to finish payout onboarding. This is Review Focus 1: the rule `createBooking` enforces at charge time, moved to compose time so a buyer never sees an unacceptable offer.
3. `parseBody` with zod: `conversationId` (string), `kind` (enum over `OFFER_SENDABLE_KINDS` -- so `PRODUCT_LINK` fails validation with a clear message; add `.refine` or a custom error if the default zod message is not actionable), `title` (3..150), `description` (optional, max 2000), `amountCents` (int, 0..10_000_000), `currency` (`/^[A-Za-z]{3}$/`, uppercased, default USD), `includedDeliverables` (20..4000), `exclusions` (10..4000), `durationLabel` (optional, max 60), `deliveryDays` (optional int 1..365), `expiresInDays` (int 1..60, default 14).
4. Confirm the coach is a participant in `conversationId`, and resolve the OTHER participant as the buyer. A thread she is not in is **404**.
5. `isBlockedEither` -> refuse before any write, matching whatever the chat route does for a block.
6. Screen `title` + `description` + `includedDeliverables` through `moderatePromotionRequest`. **Advisory only** -- record the flag and reason for an admin; never refuse the send on it. Private 1:1 message bodies are still NOT screened; only offer text is.
7. `createOffer(...)`, then write a `Message` with `kind: 'OFFER'` into the same conversation in the SAME transaction, so an offer can never exist without appearing in the thread.
8. Best-effort `notify` to the buyer. 201 with the offer id.

`MessageKind.OFFER` and `Message.offerId` already exist -- Task 1 added them -- so write the real offer message here, with `kind: 'OFFER'` and `offerId` set. There is no placeholder step and no second migration. **Do not invent any other linkage between a message and an offer.**

- [ ] **Step 4: Run test to verify it passes, then verify gates**

Run the suite, then `npx tsc --noEmit` and `npm run lint` -- all green.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/coach/offers __tests__/coach-offers-routes.integration.test.ts
git commit -m "feat(coach): compose and send an in-chat offer

Payability is checked at COMPOSE time, not at acceptance: a coach with no
counselor row, unapproved, or without payouts enabled is refused, so a buyer
never sees an offer that cannot be charged. PRODUCT_LINK is refused until the
product checkout exists -- a coach must not be able to send an offer a buyer
cannot accept.

Offer text is screened advisorily and never blocked on; private message bodies
remain unscreened, because a counselling conversation is not forum content."
```

---

### Task 4: Accept and decline

**Files:**
- Create: `src/app/api/coach/offers/[quoteId]/accept/route.ts`
- Create: `src/app/api/coach/offers/[quoteId]/decline/route.ts`
- Modify: `__tests__/coach-offers-routes.integration.test.ts`

**Interfaces:**
- Consumes: `offerForBuyer`, `declineOffer`, `effectiveStatus` (Task 2); `requireClinicalGates` from `@/lib/consent`; `createBooking` from `@/lib/escrow/ledger`; `stripeGateway`.
- Produces: the two routes.

**Read `src/app/api/counseling/quotes/[quoteId]/accept/route.ts` first and follow it closely.** It is the same operation and it already handles the hard parts.

- [ ] **Step 1: Write the failing tests**

Append to the routes suite:

```ts
it('REGRESSION: the clinical gate runs BEFORE any escrow exists', async () => {
  // Accepting a bespoke price from a clinical therapist starts the same
  // covered-entity relationship a booking does: it owes the notice under
  // 45 CFR 164.520(c)(2)(i) and a signed BAA. Seed a CLINICAL_THERAPIST
  // counselor WITHOUT the gates satisfied; assert the response is the gate's
  // own refusal and that NO EscrowTransaction row was created.
})
it('a pastoral coach passes straight through to a checkout url', async () => { /* 201, escrowId + checkoutUrl, quote ACCEPTED with acceptedEscrowId */ })
it('REGRESSION: someone other than the named buyer gets 404 and the status is untouched', async () => { /* ... */ })
it('REGRESSION: an expired offer cannot be accepted', async () => { /* 409, no escrow */ })
it('REGRESSION: a declined or withdrawn offer cannot be accepted', async () => { /* 409 each */ })
it('REGRESSION: accepting twice does not create a second escrow', async () => {
  // The status move and the escrow must not race a double-click.
  /* second call 409; exactly one EscrowTransaction for this quote */
})
it('declining moves it to DECLINED and the coach is notified', async () => { /* ... */ })
it('REGRESSION: the coach cannot accept her own offer', async () => { /* 404 -- she is not the buyer */ })
```

- [ ] **Step 2: Run to verify RED**, then implement.

- [ ] **Step 3: Write the accept route**

Order matters and is the whole point of this task:

1. `requireActor()`, `limitWrites`.
2. Load the quote scoped to the caller's `subjectId` (`offerForBuyer`). Not theirs -> **404**.
3. `effectiveStatus(quote)` -- anything but `SENT` -> **409** with a message naming the reason (expired / declined / withdrawn / already accepted).
4. **`requireClinicalGates({ counselorId, subjectId })`** -- before anything else happens. Use the same refusal handling the existing quote route uses (`clinicalGateRefusal`), so a missing notice or BAA surfaces the right response rather than a 500. **This must come before `createBooking`.**
5. **Claim the quote atomically BEFORE creating the escrow**: `updateMany({ where: { id, subjectId, status: 'SENT' }, data: { status: 'ACCEPTED' } })`. If the count is 0, someone else won the race -> 409. Only the winner proceeds. This is what makes a double-click safe.
6. `createBooking({ subjectId, counselorId, serviceId: null, grossCents: amountCents, discountCents: 0, discountCodeId: null, currency, clientEmail, successUrl, cancelUrl, gateway: stripeGateway })`.
7. Write `acceptedEscrowId` back.
8. **If `createBooking` throws after the claim, roll the status back to `SENT`** so a failed charge does not leave an un-acceptable offer, and log it. Say so in a comment.
9. Return `{ escrowId, checkoutUrl }`, 201.

The decline route is the mirror: `declineOffer` -> false is **404 or 409** per the repository's semantics (be explicit about which and why), notify the coach best-effort, 200.

**Note on `serviceId: null`:** the spec's 4.5 originally said acceptance creates an unlisted `CoachService`. Follow `createBooking`'s own documented bespoke path instead -- `serviceId: null`, "a bespoke quote carries its own agreed deliverables" -- because the offer already has a hashed scope, which is what a service row would have been for. **Report this as a deviation so the controller can rule on it.**

- [ ] **Step 4: Verify and commit**

Run the suite plus `npx tsc --noEmit` and `npm run lint`.

```bash
git add src/app/api/coach/offers __tests__/coach-offers-routes.integration.test.ts
git commit -m "feat(coach): accept and decline an in-chat offer

The clinical gate runs before any escrow exists: accepting a bespoke price
from a clinical therapist starts the same covered-entity relationship a
booking does, and owes the same notice and BAA.

The quote is claimed atomically with an updateMany scoped by id, buyer and
SENT, so a double-click cannot create two escrows; the loser gets a 409. A
failed charge rolls the claim back rather than stranding an offer nobody can
accept."
```

---

### Task 5: Carry the offer through the thread read path

**Files:**
- Modify: `src/lib/coach-chat/threads.ts` (`listThreadMessages` selects `offerId` and the offer it points at)
- Modify: `__tests__/coach-chat-routes.integration.test.ts`

The schema landed in Task 1 and the send route writes the real `OFFER` message in Task 3. What remains is the read path: the chatbox cannot render an offer it is never told about.

- [ ] **Step 1: Write the failing test**

In the chat routes suite: a thread containing an `OFFER` message returns that message with its `offerId` AND the offer's display fields (title, amountCents, currency, status, expiresAt), while an ordinary `TEXT` message returns `offerId: null` and no offer payload. Assert a non-participant still gets nothing.

- [ ] **Step 2:** Extend `listThreadMessages`'s `select` to include `offerId` and an `offer` include with ONLY the fields the card renders -- not the whole row. `includedDeliverables` and `exclusions` are part of the card, so include them; do NOT include `contentHash`, `subjectId` or `counselorId`, which the client has no use for.

Keep the existing `desc` + `take` + reverse behaviour from slice 22b-1 exactly as it is, and keep the return ascending.

- [ ] **Step 3: Verify and commit.** Run the offers and chat suites, `tsc`, `lint`.

---

### Task 6: The offer UI

**Files:**
- Create: `src/components/coach/storefront/OfferCard.tsx`
- Create: `src/components/coach/offers/OfferComposer.tsx`
- Modify: `src/components/coach/storefront/StorefrontChat.tsx`
- Modify: the coach's messages page to mount the composer

- [ ] **Step 1: The offer card** (`'use client'`). Given an offer, render title, price (integer cents formatted, reusing the repo's money formatting rather than a new one), duration label, what is included and excluded, and the expiry. For the **buyer**, when `effectiveStatus` is `SENT`, show Accept and Decline; Accept navigates to the returned `checkoutUrl`. For a terminal status show the state plainly ("Declined", "Expired", "Accepted"). For the **coach**, show status and a Withdraw action while `SENT`.

Surface the response body's `error` in a visible `role="alert"` region on any failure -- this is money, and a silent failure is the worst outcome.

- [ ] **Step 2: Render offers in the thread.** In `StorefrontChat.tsx`, a message with `kind === 'OFFER'` renders an `OfferCard` instead of a text bubble. **Keep the existing merge-by-id behaviour** -- do not replace the array.

- [ ] **Step 3: The composer** (`'use client'`), mounted on the coach's messages page for a selected thread: title, amount (decimal, converted with `Math.round(Number(amount) * 100)`), duration label, delivery days, included, exclusions, expiry days. Offer only `CUSTOM_SESSION` and `BUNDLE`; do not show `PRODUCT_LINK` at all.

If the coach cannot be paid (no counselor, unapproved, or payouts disabled), show a short line saying payout onboarding must be finished first, and do not render the form -- the API refuses it anyway, and a form that always fails is worse than none.

- [ ] **Step 4: Verify and commit.** `tsc`, `lint`, and the existing suites.

---

### Task 7: Verification and handoff

- [ ] **Step 1:** Run every suite this plan touched, in isolation:

```bash
npx jest --runInBand --testPathIgnorePatterns "/node_modules/" "\.claude" --testPathPattern "coach-offers|coach-chat|coach-messages|presence|response-time|coach-storefront|coach-directory|residency"
```

- [ ] **Step 2:** `npm run lint` (exit 0 -- starts from zero, so any failure is this plan's), `npx tsc --noEmit`, `npm run db:check`.

- [ ] **Step 3:** Confirm the two things this slice must NOT have done: `PRODUCT_LINK` is unreachable through the API, and no code path creates an escrow without `requireClinicalGates` having run first. State in your report that you checked both, and how.

- [ ] **Step 4: Report.** Which tasks landed, suite counts, gate results, anything skipped and why. Do not describe the work as complete if lint is non-zero.
