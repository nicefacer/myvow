# Affiliate Commissions (H)

**Date:** 2026-09-02
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem H. Revenue stream 5 of the original five.

## Problem

`ReferralLink` counts clicks and conversions and pays nobody. There is no
commission, no ledger, no payout. The affiliate programme exists as a metric.

MyVow wants to pay 5% for referrals.

## The constraint that shapes everything

**No commission is ever paid for referring a counseling client.**

Paying for patient referrals to licensed providers is a felony in Florida
(Patient Brokering Act §817.505), prohibited fee-splitting in California
(B&P §650) and New York (Education Law §6509-a), and a breach of ACA C.6.d and
APA ethics that can cost a counselor their licence. These statutes reach
cash-pay arrangements — being outside Medicare does not help.

So commission is earned on exactly two things, neither of which is a patient
referral:

| Lane | Why it is safe |
| --- | --- |
| **Chat assistant subscriptions** | A software subscription. Not healthcare, no provider involved. |
| **Counselor recruitment** | A business-development referral — bringing a *provider* to the platform, not a patient to a provider. |

Clinical sessions and pastoral engagements earn nothing, and the code must make
that impossible rather than merely undocumented.

## Design decisions

**1. The commission comes out of the platform's share. Always.**

The platform's 17% becomes 12% on referred business. The counselor's 83% is
untouched, and the client pays exactly the same.

This is the decision that keeps the arrangement defensible: if the counselor's
share moved, MyVow would be splitting a licensee's professional fee with a
non-licensee, which is the precise thing the statutes above prohibit.

The regression test is the point: **a referred booking pays the counselor the
same as an unreferred one.** If that test ever fails, the programme has become
fee-splitting.

**2. Commission accrues, it does not pay instantly.**

A commission is recorded as `PENDING` and becomes `APPROVED` only after a
clearance window, because a subscription can be refunded and a chargeback can
arrive weeks later. Paying immediately means clawing money back from an
affiliate who has already spent it.

**3. Refund reverses the commission.**

A refunded payment reverses its commission proportionally. A commission on
money the platform gave back is a loss, not a cost of sale.

**4. Self-referral is refused.**

A user cannot earn commission on their own subscription, and a counselor cannot
earn on their own recruitment. Checked in code — an honour system here is an
invitation.

**5. Counselor recruitment is time-boxed and capped.**

The referrer earns 5% of the *platform's fee* from that counselor's released
escrows, for 12 months from approval. Not 5% of the counselor's earnings, and
not perpetual.

A consideration to state plainly rather than bury: this does tie affiliate
income loosely to clinical volume, because the platform fee comes from
engagements. It is a share of MyVow's own SaaS revenue rather than a per-patient
fee, which is the ordinary marketplace structure. **A flat bounty on counselor
approval would sever that link entirely** and is the safer variant if counsel
prefers it. The 12-month cap and the platform-share-only rule are what keep the
revenue-share version defensible.

**6. Affiliates must disclose.**

FTC 16 CFR Part 255 requires disclosure of a material connection. The affiliate
terms state it, and the referral landing page carries it. That is a product
requirement, not a legal footnote.

## Architecture

```
referral click ──► ReferralLink.code (exists today)
        │
        ▼
   conversion, attributed to the referrer
        │
        ├── CHAT_SUBSCRIPTION ──► 5% of the payment
        │
        └── COUNSELOR_RECRUITMENT ──► 5% of the platform fee
                                      on that counselor's released
                                      escrows, 12 months from approval
        │
        ▼
ReferralCommission (PENDING)
        │  clearance window elapses
        ▼
     APPROVED ──► batched into a payout
        │
        └── source payment refunded ──► REVERSED
```

### Data

**`ReferralAttribution`** — binds a referred party to a referrer, once and
permanently. `referrerUserId`, `referredUserId` (or `counselorId`), `kind`,
`attributedAt`, `expiresAt`. First touch wins; a later link does not steal an
existing attribution.

**`ReferralCommission`** — `attributionId`, `kind`, `sourceType`, `sourceId`,
`baseAmountCents` (what the 5% was taken from), `commissionCents`, `status`
(`PENDING` | `APPROVED` | `REVERSED` | `PAID`), `clearsAt`, `reversedReason`.

**`ReferralPayout`** — a batch: `referrerUserId`, `totalCents`, `status`,
`gatewayTransferRef`, `paidAt`.

### Money

Integer minor units throughout, matching escrow. `COMMISSION_BPS = 500`.

`commissionFor(baseCents)` rounds **down**, so the platform never pays out more
than it took. The remainder stays with the platform, which is the only party
that can absorb it without someone being short-changed.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Referrer refers themselves | Refused at attribution. |
| Two links claim the same user | First attribution wins; the second is ignored. |
| Source payment refunded | Commission `REVERSED`, proportionally if partial. |
| Commission already PAID when refund lands | Recorded as a negative balance against the referrer's next payout, never as a demand for money back. |
| Counselor recruitment past 12 months | No commission accrues; the attribution stays for the record. |
| Commission on a clinical or pastoral engagement | **Impossible.** The only accrual paths are the two safe lanes, and a test asserts a released clinical escrow produces no commission. |
| Payout gateway fails | Batch stays `PENDING`, retried. Commissions are not marked `PAID` until the transfer succeeds. |

## Testing

- **Named regression test:** a referred booking pays the counselor exactly the
  same as an unreferred booking. This is what proves the programme is not
  fee-splitting.
- **Named regression test:** a released clinical escrow accrues no commission,
  even when the client arrived through a referral link.
- Self-referral is refused.
- A refund reverses the commission; a partial refund reverses proportionally.
- `commissionFor` rounds down and never exceeds the platform's own share.
- Attribution is first-touch and idempotent.
- Recruitment commission stops at the 12-month boundary.

## Migration sequence

One migration, `add_affiliate_commissions`: three models, two enums. The new
models must be added to `src/lib/residency/classification.ts` — all are
`REGIONAL`, since each names identifiable people and their earnings.

## Dependencies the implementer cannot create

- **Affiliate terms wording**, including the FTC disclosure requirement and the
  clearance window. Placeholder pending legal review, versioned and hashed the
  way sermon attestation and ROSCA consent already are.
- **A payout rail.** Stripe Connect transfers are the obvious route and remain
  unverified — the repo has no Stripe credentials.
- **US 1099-NEC reporting.** An affiliate paid $600 or more in a calendar year
  is reportable. The schema records what is needed to produce that; nobody has
  decided who files it.
