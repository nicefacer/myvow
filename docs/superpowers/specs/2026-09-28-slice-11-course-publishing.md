# Slice 11 — Publishing, enrolment, the student player, and course sales

Read `2026-09-28-phase-2-roadmap.md`, then Slices 9 and 10. Branch `slice-11-course-publishing`
(stacked on `slice-10-course-ai`).

## Pipeline (Draft → Review → AI validation → Preview → Publish → Marketplace)

| Actor | Action | From → To | Notes |
|---|---|---|---|
| Coach | Submit | DRAFT / CHANGES_REQUESTED → IN_REVIEW | readiness must be clean; a paid course needs a payout-ready coach; queues the AI Reviewer |
| Coach | Withdraw | IN_REVIEW → DRAFT | |
| Admin | Approve | IN_REVIEW → PUBLISHED | creates an immutable **release**, makes it live, moves every active student onto it |
| Admin | Request changes | IN_REVIEW → CHANGES_REQUESTED | note shown to the coach |
| Coach | Make changes | PUBLISHED → DRAFT | the live release stays live until the next approval |
| Coach | Unpublish / Archive / Restore | | off the marketplace; enrolled students keep their release |

Transitions are compare-and-set in a transaction. Admin queue: **Admin → Course Reviews** (with a
full interactive preview and the AI findings; high findings need an explicit acknowledgement).

## Releases

Students study `coach_course_releases.snapshot`, never the live editing tables. Activity ids are
stable across releases, so progress carries over. The **student view** removes every quiz and
checkpoint answer key and all facilitator notes before anything reaches the browser; scoring is
server-side (`learning.ts`), and solutions are returned only with a result.

## Learning

- Public directory `/learn` and course pages `/learn/[slug]` (live release only; UNLISTED = link
  only; PRIVATE is flagged by readiness). Coach profiles list their courses.
- Member **My Courses** (`/client/dashboard/courses`, sidebar link) and the player
  (`/client/dashboard/courses/[id]`): resume, progress, server-scored quizzes (best attempt kept),
  checkpoints, autosaved drafts for reflections/journals/worksheets/assignments, completion
  (every activity done and every quiz passed).
- Written answers are sealed with the PHI data key. Coaches see names, progress and **assignment**
  submissions only (the player says which activities are shared).
- Coach **Students** page per course: progress, assignment submissions, sales and payouts.

## Sales (money path)

Separate charge and transfer, like the escrow ledger:
1. Checkout charges the **platform**; the take rate (coach override → platform setting → 17%
   default) is fixed on `coach_course_sales` at purchase.
2. Webhook (`checkout.session.completed`, `async_payment_succeeded`) — amount- and
   session-checked, idempotent — activates the enrolment and starts a hold
   (`COURSE_PAYOUT_HOLD_DAYS`, default 7). `checkout.session.expired` expires the sale.
3. `POST /api/cron/course-payouts` (hourly, systemd unit shipped) reads Stripe's **actual** fee
   and transfers gross − take − fee with an idempotency key; the sale is claimed before money
   moves; failures are put back for retry. Fees larger than the coach share → zero payout.
4. **Admin → Course Sales**: refund; after payout the coach transfer is reversed first.

Nothing a coach wrote reaches Stripe: label/receipt/statement say "MyVow learning"; return URLs
carry ids only. New payment kind `coach_course` (settlement COUNSELOR).

## Migration

`20260928150000_coach_course_publishing` — releases, enrolments, progress, sealed responses, sales;
live-release pointer and review note on courses; visibility now defaults to PUBLIC; CHECKs on money
arithmetic, currency, transfer consistency, score range and release numbering.

## Tests

Unit: releases/student view, sales (checkout privacy, fixed take, webhook idempotency and checks,
payouts incl. fee pending/currency/zero/claim/retry, refunds), media access, payment kinds,
publishing UI, enrol button, player (server-backed quiz, resume, drafts). Integration (real
Postgres, fake Stripe): full free-course pipeline incl. release upgrade and progress carry-over;
paid purchase → hold → payout (4900 − 833 − 320 = 3747) → refund with reversal; submission guards;
ledger CHECKs.

## Later

Certificates of completion and SCORM export read the same releases.
