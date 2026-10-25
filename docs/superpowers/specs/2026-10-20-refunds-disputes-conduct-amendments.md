# Refunds, disputes and conduct: the owner's amendments

Date: 2026-10-20
Status: owner-decided; amends `2026-10-18-money-custody-refunds-disputes-design.md`
Supersedes within that design: D8, D9, D13, A2, R5
Confirms within that design: D1, D4, D5, D6, D7, D10, D11, D12

The money safety core (phase 1 of the design above) is built and merged into
`money-safety-core`: custody on the Stripe platform balance, clearing, the
Thursday-to-Friday withdrawal window, the verified-and-authorised payout gate,
the Friday run that settles refunds before payouts, chargebacks on every
surface, and -- as of this date -- the chargeback freeze on a held counseling
escrow. This document records the decisions the owner took on 2026-10-20, which
change what phases 2 to 6 must build, and says plainly which of them are not
built yet.

Nothing here is a new programme. It is the same design with five rulings
applied and one feature (the dispute system) grown from one surface to four.

## M1. The band is seller 20-70%, so the refund is 30-80%

Supersedes D8 (seller keeps 40-80%, refund 20-60%) and R5 (a counter-offer
validated against 20-60%).

The owner's words, and the clarification they gave when asked which way the
figure read: "it is: Seller keeps 20-70%, so the refund is 30-80%."

Where a seller attended the work and has evidence they followed the buyer's
instructions, or solved the problem by a different method the buyer then
rejected, the band is:

| Situation | Refund to buyer | Seller keeps | Claim type |
|---|---|---|---|
| Not attended at all | 100% | nothing | `SCOPE_FAILURE` |
| Attended, instructions followed, buyer rejected | 30-80% | 70-20% | `QUALITY_SHORTFALL` |
| Instructions ignored, or under 40% complete | 100% | nothing | `SCOPE_FAILURE` |
| Completed as agreed, buyer changed their mind | none | everything | claim denied |

The two ends of the band are hard bounds on every route that can set a figure:
a buyer's requested percentage, a seller's counter-offer, a mutual agreement,
and an administrator's resolution. A figure outside the band is refused, not
clamped.

Consequences for code that exists today:

- `QUALITY_SHORTFALL_MAX_BPS` in `src/lib/escrow/claims.ts` is 7000 and has no
  floor. It becomes a floor of 3000 and a ceiling of 8000, both env-backed
  accessors with validated ranges, because no money constant lives at a call
  site.
- The design's claim that "the 20-60% band sits inside the existing 7000 bps
  cap, so the cap survives" no longer holds. 8000 is above the old cap, so the
  cap is being raised, deliberately, by the owner's decision.
- 0% and 100% remain reachable, but only through the two outcomes that mean
  them: a denied claim and a forfeiture. They are not points in the band.

Why a band at all, kept from D9 because the owner did not object: a seller
pressured with "100% or I leave a bad review" would otherwise lose exactly the
protection the floor exists to provide.

## M2. A chargeback debits the seller the exact amount MyVow was debited

Supersedes A2's proportional share.

The owner's words: "if Myvow got chargeback because of any seller, the seller
must be debit the exact amount myvow was debited."

Today the seller is debited their proportional share of the dispute. Under this
ruling they are debited what MyVow lost, which is more than their share:

- the **full charge** the card network pulled back, including MyVow's 17%
  commission and the processor fee -- money the seller never received; and
- the **processor's dispute fee** on top (Stripe: about $15 in the US).

The owner was told the consequence before deciding and decided anyway, so it is
intended: **a seller can owe more on a chargeback than they ever earned on that
sale.** The ledger already expects negative available balances and repays them
out of later earnings, so nothing new is needed to hold the debt. What is new
is a dispute-fee constant (env-backed, documented default, US) and the removal
of the proportioning for the chargeback path only -- refunds are unaffected and
stay proportional.

One limit the owner was told about: this recovers MyVow's loss from the
seller's future earnings, not from their bank. A seller who never earns again
on MyVow leaves the debt unpaid.

**M2a. Unrecoverable debts are written off, and MyVow bears them.** The owner's
answer, 2026-10-20: "we shall write off some debts when necessary and bear it."
So the debt is not chased and not sold on; a named administrator clears it with
a reason, the seller is told, and the ledger entry says in as many words that
MyVow bore it. Built as `src/lib/money/write-off.ts`: it refuses to write off a
wallet that is not in debt, and refuses to write off more than is owed, because
either of those is a payment and a payment should have to be typed as one.

## M3. Conduct and money are two tracks that never touch

Supersedes D13's "a buyer can lose a refund or their funds" as an outcome of
conduct, and withdraws the "abuse ladder" the design and the conversation both
reached for.

The reasoning the owner accepted: if abusive conduct can void a refund or
forfeit funds, an abuse accusation becomes a weapon in every dispute. A seller
losing a claim gains an incentive to report the buyer; a buyer who wants free
work gains an incentive to provoke a reply they can report. That manufactures
the tricks this system exists to block, and makes "he insulted me" a financial
argument.

So:

- **The money track** decides disputes on evidence of work, and only that. No
  conduct finding, flag, report or moderation action changes a refund figure,
  a payout, or who keeps what.
- **The conduct track** handles abusing, bullying, stalking, insulting,
  provoking, inciting, accusing, lying, name-calling, antisemitic and
  anti-tribal conduct and anything else unwholesome of partnership, with
  warnings, restrictions and removal from the platform -- applied by a named
  human, on the AI moderation surface the Covenant community already runs.
- No ladder of graduated money penalties exists, because no money penalty for
  conduct exists.

The terms and conditions carry the full conduct list and state both halves:
that conduct can cost someone their account, and that it cannot move their
money.

Kept from D13: no automated money penalty, ever. Lying and provoking cannot be
adjudicated objectively.

## M4. The dispute system is four surfaces, and structurally even

The owner's framing, which is the sharpest constraint in this document:
Fiverr's "who pays the drummer determines the rhythm" -- a buyer can bypass the
seller, complain to admin, and have the money moved back whether or not they
were wrong -- makes sellers do free work for buyers who learned to game it. For
counselling, which is emotionally draining, that drives the best coaches away.

The target: **neither side has a structural advantage.** Where a rule must
break a tie it breaks for the buyer by a hair (the owner's 50.5 / 49.5), small
enough that gaming it is not worth the effort. Every rule in the dispute system
is checked against that, in both directions: does it let a seller excuse
unfinished work, and does it let a buyer trick a seller into working for free?

Four surfaces, all four the owner's requirement:

1. **The dispute claim** -- the structured money path: a requested percentage,
   evidence, the seller's counter-offer, the buyer's acceptance or rejection,
   escalation to a named administrator. This is the only surface that moves
   money.
2. **A ticket** -- a complaint that is not yet a money claim, with a status an
   author can follow. Also the entry point for conduct reports (M3), which
   route to moderation and never to the money path.
3. **Chat** -- the parties talking inside the claim, so agreement is reached
   where the evidence is, and so an administrator reading an escalation sees
   what was said rather than a summary.
4. **Email** -- every state change notified to both sides, because a deadline
   that passes in silence decides the money (D10), and nobody should lose on a
   deadline they were not told about.

The step-by-step flow stays as D10 set it out, with the band from M1 binding
each figure.

**M4a. A human takes the final decision, without prejudice.** The owner's
instruction when the design was put to them: our own staff decide an
escalation, and they decide it on the evidence. Built that way: the AI brief
carries no figure and never has, the band binds the reviewer exactly as it
binds the parties, every resolution names the person who made it, the state
table gives staff no way into a claim the two parties are still settling, and
the conduct track cannot reach the decision at all (M3). What a reviewer may
weigh is the work; what they may not weigh is how either party behaved.

## M5. Refunds are worked Monday to Thursday and sent on Friday

Confirms D5, and adds the owner's framing: "Since, we payout on friday, refunds
will be attended to from monday - thursdays... Any refund that didnt come
before thursday 4pm, will be honoured from monday. So, refunds are sents on
fridays only."

- Requests are worked Monday through Thursday.
- Cutoff: **Thursday 16:00 America/New_York**, the instant the withdrawal
  window opens. `src/lib/money/window.ts` already computes exactly this.
- A request arriving after the cutoff is worked from the following Monday.
- Refunds are **sent on Friday only**, and before any payout in that run.

Not built. `settleRefunds` in `src/lib/money/refund-settlement.ts` is a
deliberate seam that returns 0: the ordering is wired and tested, but there is
no refund queue behind it yet. That queue is the first thing phase 2 builds.

## M6. The parties agree the figure before it reaches MyVow

Confirms D10. The owner's words: "before refund are send, buyer and seller must
have agreed on the percentage of refund and it will send to us. Buyer must
resolve refund issues with the seller and not with admin."

So the ordinary path has no administrator in it at all: the buyer claims, the
seller counter-offers, one of them accepts, and the agreed figure -- inside the
band (M1) -- queues for Friday. An administrator appears only when agreement
fails or a deadline passes.

## M7. Full refund, digital finality, and physical goods

Confirms D6 and D7, in the owner's words:

- A full refund applies only to work "that was not attended to at all", and
  returns the price **without** the transaction fee: pay $35 plus the fee, get
  $35 back.
- **No refund on digital products** except within **7 hours** of purchase.
  After 7 hours a digital product is final.
- Physical products stay refundable. Only MyVow sells physical goods.

Unchanged from D7, and still the right call: the live refund policy page
promises a 14-day cooling-off period, so the new rule is effective-dated and
binds purchases made on or after it. Purchases made under the published promise
keep it.

## M8. Add-ons

Confirms D12. "buyer must use add ons to add more of what they want be done on
a task that is already started. seller decide if they will do the add on free
or paid. (we must give them task / gig/session/ work/ add on feature)."

Add-ons are the preventive half of this design: without somewhere to put a
scope request, scope growth arrives as a refund claim, and M1 denies it.

## M9. Confirmed and already built

- **Custody** (D1): funds stay in the platform Stripe balance until payout.
  The owner's answer: "YES (but on stripe platform)."
- **A human gate before funds move** (D4): "YES, do." Built -- a payout is
  verified against Stripe, then authorised by a named administrator who can
  never authorise their own, then transferred by the Friday run.
- **The frozen escrow** (the only Important left open in the money safety
  core): the owner approved the design offered -- a marker column, guards
  inside `refundEscrow` and `releaseEscrow` rather than in the route, and
  deliberately no `DISPUTED -> CHARGED_BACK` edge on the freeze itself, since
  that state is terminal and a dispute MyVow later won would leave a delivered
  session permanently unpayable. Built and committed on 2026-10-20.

## What is built, and what is not

Built and committed (phase 1 plus the freeze):

- Custody, clearing, the withdrawal window, the $100 floor and its escape
  routes, the verified-and-authorised payout gate with no self-authorisation,
  the Friday run with refunds ordered before payouts, courses on the wallet,
  chargebacks on every surface, `CODEOWNERS` on the money paths, and the
  chargeback freeze with its two network-decided exits.

**Everything above is now built** (2026-10-20), in this order:

1. The refund band of M1, and the chargeback recovery of M2.
2. The refund policy page, the terms' conduct list, and the money settings
   table in the pre-launch checklist.
3. The refund queue behind the Friday run, and the self-service 7-hour digital
   refund (M5, M7).
4. The dispute system: the counter-offer stage, the claim thread, the ticket
   link, the step emails, and claims on every surface with a freeze on each
   (M4, M6, D11).
5. Add-ons (M8), the conduct track (M3), the refund-rate ranking link (D14),
   and the write-off of M2a.

The plan it was built from, task by task, is
`../plans/2026-10-20-refunds-disputes-and-add-ons.md`.

The buyer-facing and seller-facing SCREENS, which this document named as the
one thing still missing, were built on 2026-10-21. A client raises a claim from
a service order and follows it on their own claim pages; a coach answers from
their bookings and sees every figure as money rather than a percentage; add-ons
sit beside the claim as the remedy section 5 points at; conduct is reported
under a line saying plainly that it cannot change the money (M3). The band's
floor and ceiling are shown to both sides, because each edge protects one of
them and is no use to somebody who does not know it is there.

## Still the owner's

- **Two-person control on money release.** One administrator can still both
  initiate a below-floor payout and authorise it. They can never authorise one
  paying themselves. Unchanged from the money safety core decisions.
- **Collections on an unrecoverable chargeback debt** (M2): what MyVow does
  about a seller who leaves owing money.
- **Legal review** of the policy rewrite, particularly the transaction-fee
  retention (M7) and the supersession of the 14-day promise.
- **Branch protection** on the remote, without which `CODEOWNERS` enforces
  nothing.
