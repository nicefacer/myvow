# Slice 22c: Buying a Coach Product (Model B)

**Spec:** `docs/superpowers/specs/2026-10-10-slice-22-coach-storefront-and-gigs-design.md` sections 5.1-5.3, build-order steps 3 and 4.

**Goal:** a buyer can pay for a CoachProduct package, the coach delivers, the buyer accepts (or the window lapses), and the coach is paid gross - platform take - actual processor fee after a hold. Closes the dead end where ProductView's "Book now" pointed at the membership checkout.

**Architecture:** mirrors Slice 11's `coach_course` rail (`src/lib/course-builder/sales.ts`) rather than escrow, per owner decision A1. Separate charge and transfer; the platform take is frozen on the order at checkout; the processor fee is read from Stripe, never estimated; payouts are claimed with an updateMany before money moves.

## What already exists -- reuse, do not rebuild

- `PAYMENT_KINDS` (`src/lib/escrow/payment-kinds.ts`) and the webhook's exhaustive `switch` in `src/lib/stripe-checkout.ts`.
- `CourseSalesStripe` / `liveStripe()` in `src/lib/course-builder/sales.ts`: the Stripe surface (session, settled fee, transfer, refund, reversal). Reused as-is.
- `activePlatformFeeBps`, `splitFee`, `settleProcessorFee` (escrow money helpers).
- `requireContactDetails`, `requireClinicalGates` + `clinicalGateRefusal`.
- `getPublishedProductByHandleSlug` -- the published-product read.

## Decisions taken in this plan

1. **The clinical gate applies to product checkout.** A product sold by a clinical therapist is paid counselling time; paying for it is first service delivery, the same reasoning the quote-acceptance route records. Pastoral coaches pass through. Courses (Slice 11) do not gate and are untouched.
2. **Tax (spec 5.3, Reading A)** is added by Stripe Tax ONLY when `STRIPE_TAX_ENABLED=true`, because `automatic_tax` fails on an account without Stripe Tax set up. The order records `taxCents`; the paid-amount check compares the SUBTOTAL to `grossCents`; the payout is computed from `grossCents` alone, so tax never reduces the coach's share.
3. **"Send back once"** is a `sentBackAt` column: DELIVERED -> DELIVERING is legal in the pure table, and the repository allows it only while `sentBackAt` is null.
4. **Refund after transfer** follows spec 5.2 (refund plus transfer reversal), as `refundSale` does for courses. The state table's ACCEPTED -> REFUNDED edge is admin-only.
5. **No new admin UI.** Refund is an admin API route, as course refunds are.

## Tasks

1. Schema: `CoachProductOrder`, `CoachProductOrderStatus`, residency classification, migration.
2. `src/lib/coach-products/order-state.ts` -- pure transition table + unit tests (every legal and illegal edge).
3. `coach_product` payment kind; `src/lib/coach-products/orders.ts`: `startProductCheckout`, `markOrderPaid`, `markOrderExpired`, coach/buyer transitions, `runProductOrderSweep` (acceptance lapse + payouts), `refundOrder`. Integration tests.
4. Routes: `POST /api/coach/products/[productId]/checkout`, `POST /api/coach/product-orders/[orderId]` (start / deliver / accept / send-back), `POST /api/admin/coach-product-orders/[orderId]/refund`, `POST /api/cron/coach-product-payouts`. Webhook wiring for completed / async-succeeded / expired.
5. UI: ProductView "Book now" becomes a checkout button; a buyer page `/client/dashboard/service-orders` to accept or send back; orders appear in the member transaction log.
6. Verification: touched suites, lint, tsc, db:check.

My Bookings (the coach's lanes over these orders) is the next sub-slice.
