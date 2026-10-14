# Slice 23: A multi-tenant shop -- sellers, Model A, and seller dashboards

Owner-confirmed 2026-10-13. Plain ASCII only: non-ASCII characters are transliterated in this repository.

Slice 22's spec (section 5.5) carved this out. This document records the owner's 2026-10-13 decisions, which REPLACE 5.5's Model A arithmetic where they differ (noted below).

## 1. What exists today (v1) -- extend, do not rebuild

- `/shop` and its copies inside the client, staff and ambassador dashboards browse `Product` rows through `GET /api/products`. Cart in `localStorage` (`src/hooks/use-cart.ts`).
- `Product` has NO seller. `proceedsTo` ("general" / "building" / "programs") routes every sale to the ministry. `digitalAsset` is an unused string; there is no download delivery.
- `POST /api/products` creates a product with **no sign-in check at all**; a non-admin product lands as `PENDING_APPROVAL` in the admin content-approval queue (`/admin/content-approval`).
- The coach dashboard's "Shop Products" page is a mockup: an AI text box whose submit only shows a toast.
- **Defect:** `POST /api/checkout` (type `shop`) charges whatever `price` the browser sends for each item. Anyone can pay one cent for anything. The ordinary checkout path creates no `Order`; only pay-for-a-friend does. The `shop_order` webhook marks an order PAID by `orderId` alone, with no amount check.
- `OrderItem` holds `quantity`, `unitPrice`, `totalPrice` -- no seller, no fees, no settlement.
- `Wallet` / `LedgerTransaction` is a spendable balance (boost payments). It has no pending/available state and no withdrawal.

## 2. Owner decisions (2026-10-13)

1. **Who sells:** coaches, staff, ambassadors and admins. Each gets a **My Shop** page on their own dashboard to list products and track their own sales. Sellers see only their own products, orders and earnings -- the shop is multi-tenant.
2. **No Stripe account is needed to sell.** MyVow collects every payment into its own account. The seller's share is credited to an in-platform **seller balance**, shown on their dashboard. A payout account is needed only to **withdraw**, which they can do whenever they choose.
3. **What sells:** admin (the ministry) may list **physical and digital** products; every other seller lists **digital only**. Admin fills in **shipping and logistics** for physical goods (shipping charge per product; carrier, tracking and fulfilment status per order).
4. **Model A, as the owner defined it** (replaces 5.5's two-sided commission):
   - `buyer pays   = product price + transaction fees (+ tax where applicable)`
   - `transaction fees = admin fee + payment processing fee`
   - `seller gets  = product price` -- nothing is deducted from the seller.
   - The admin fee is admin-set, a percentage OR a flat amount (per spec 6.3's third fee).
   - **The price shown on a product page is the product price plus transaction fees.** The cart and checkout show the breakdown.
   - At payment, Stripe keeps its processing fee and MyVow keeps the admin fee; the seller's product price is credited to their balance.
5. **Refunds:** the buyer gets back the **product price only**; transaction fees are not refunded. The refunded amount is taken back from the seller's balance.
6. **Timing:** a sale appears on the seller's dashboard as soon as payment settles. It becomes withdrawable after a refund hold (payout days), then the seller withdraws whenever they like.

## 3. Design decisions this spec takes (flagged for the owner)

- **Processing fee shown to the buyer is computed from Stripe's published rate**, grossed up so that after Stripe takes its fee MyVow still holds the product price plus the admin fee: `charge = (price + adminFee + fixed) / (1 - pct)`, with `pct` and `fixed` environment-set (default 2.9% + 30c). Stripe's actual fee is recorded per order once it settles; any difference of a few cents is MyVow's, never the seller's.
- **Tax** is Stripe Tax, added on top, only when `STRIPE_TAX_ENABLED=true`. The owner's rule "refund = product price only" is applied literally; whether collected tax must be returned on a refunded sale is a jurisdictional question flagged for the owner and accountant.
- **Earnings are per order line**, not per order: one cart can mix ministry goods (settle to MyVow) and several sellers' digital products. Each line records its seller, product price, admin fee and processing share.
- **Refund hold:** `SHOP_EARNING_HOLD_DAYS`, default 7 (matching course and product payouts).
- **Withdrawal:** a seller connects a Stripe Connect Express payout account (the counselor onboarding, generalised to any seller; a coach's existing counselor account is reused). A withdrawal transfers the available balance to it, idempotently. Without one, the seller can still sell; the balance waits.
- **A refund after the earning was withdrawn** leaves the seller's balance negative; future earnings repay it before anything new is withdrawable. Nothing is clawed back from the seller's bank.
- **Digital delivery:** the file is a `MediaObject` in MyVow storage; a paid buyer downloads it from their orders page through an entitlement check. Never a public URL.
- **Approved digital products also appear on a coach's storefront**, with the buy button handing off to /shop (5.5's original intent), once the coach side is built.

## 4. Build order

- **23a -- pricing and a safe checkout.** Admin fee setting (versioned, % or flat). `Product.sellerUserId`, `Product.shippingCents`, digital file. `OrderItem` gains seller and per-line money. A pure pricing module. Checkout rebuilt to price from the database (closes the one-cent defect), always create the `Order`, and the webhook verifies the amount. Product page and cart show price + transaction fees.
- **23b -- sellers.** Sign-in and role checks on listing; My Shop on the coach, staff, ambassador and admin dashboards (list a digital product with its file, submit for approval, see own sales). Seller earnings ledger (pending -> available -> withdrawn / reversed).
- **23c -- payouts.** Seller payout account onboarding and withdrawals.
- **23d -- admin.** Admin fee form; shipping and logistics for physical goods; order fulfilment; refunds (product price only, reversing the seller earning).
- **23e -- buyers.** Digital downloads on the buyer's orders page; approved coach digital products on her storefront.

## 5. Testing (each phase)

Pure: the fee and gross-up arithmetic, display price, refund amount. Integration: a tampered client price changes nothing; an order is always created and the webhook refuses a mismatched amount; per-line earnings across a mixed cart; a seller sees only their own products and sales (404 for others'); non-admins cannot list physical goods; refund returns product price only and reverses the earning; withdrawal never exceeds the available balance and is idempotent; a non-buyer cannot download a file.

## 6. Addendum 2026-10-14 -- tax, and the user wallet

### 6.1 Tax (owner asked: verify, then integrate if digital goods are taxed)

Verified: there is no federal rule, but many US states tax digital goods (downloaded books, audio, video and other digital products), each by its own category rules, and the list keeps growing (Louisiana from 2025; California and Colorado software/SaaS from 2027). So the shop uses Stripe Tax: every product carries a Stripe product tax code copied exactly from Stripe's published list (`src/lib/shop/tax-codes.ts`), defaulted from the uploaded file's type; shipping is sent as shipping; tax is added on top (exclusive). Turned on with `STRIPE_TAX_ENABLED=true` once Stripe Tax registrations are set up in the Stripe dashboard (MyVow must register in the states where it has nexus -- an accountant's call).

Refunds keep the owner's rule -- the buyer gets the PRODUCT PRICE back, transaction fees are kept -- plus the sales tax charged on that product line: states generally require tax on a reversed sale to be returned to the buyer, and the seller recovers it from the state. Tax charged on the kept fees stays. Open for the accountant: whether the transaction-fees line is taxable (it carries no product code, so the account's preset applies).

### 6.2 The user wallet (owner decision 2026-10-14)

Every user has a wallet; it is where money owed to them lands and where money they owe MyVow is taken from.

- **Fiat wallet (now).** It IS the append-only ledger built in 23b (`shop_seller_ledger`), widened beyond shop sales. It accepts payments (sales credited as soon as payment settles), pays for things inside MyVow (boost fees), and is withdrawn to the user's connected bank account from their dashboard whenever they choose. An ADMIN may debit it when the user owes MyVow -- the debit is recorded with a reason and the admin who made it; if it exceeds the available balance the wallet goes negative and the user's next earnings repay it automatically before anything is withdrawable. An admin may also credit it (a correction), with a reason.
- **Crypto wallet (later).** Same rules, a different rail. Every ledger entry carries a wallet kind (FIAT now; CRYPTO reserved), so crypto slots in without changing the fiat wallet. Not built and not shown until it is integrated.
- **The old `wallets` table** (a stored, spendable balance) is retired from use: nothing ever credited it, and a balance that can be edited cannot be explained. Boost fees paid "from wallet" now draw on the fiat wallet. The table and its RLS stay in place, untouched.
- Earnings from coaching (gigs, sessions, courses) still pay out directly to the coach's bank through their existing Stripe transfers; routing those through the wallet is a separate decision.
