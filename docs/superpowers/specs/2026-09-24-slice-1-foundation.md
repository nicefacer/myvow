# Slice 1 - Foundation (plan-gating + sidebar + upgrade + basic support + testimonials)

Status: PLANNED (build FIRST). Read `2026-09-24-roadmap-and-handoff.md` first (global rules + matrix).
Everything else in the roadmap depends on this slice.

## Goal
Give the app a single source of truth for plan-gating, restructure the dashboard sidebars, and ship
the small self-contained pieces (Upgrade page, basic Support tickets, Testimonials wall).

## A. Plan-gating engine - `src/lib/plans.ts`
- `export type Plan = 'FREE' | 'STANDER' | 'MIRACLE'`.
- `export type Feature = ...` a union covering every gated capability from the matrix (e.g.
  `'chat.unlimited'`, `'learning_path'`, `'prayer_circles'`, `'prayer_fasting_ai'`, `'couples_link'`,
  `'retreats'`, `'support.livechat'`). Safety features (SOS/coach handoff, triage) are NOT in the union
  (never gated). Commerce/blog/events/friends/groups/testimonials are all-plans so they need no gate,
  but include them as always-allowed for a single consistent API.
- `PLAN_RANK: Record<Plan, number>` FREE<STANDER<MIRACLE for "min plan" checks.
- `FEATURE_MIN_PLAN: Record<Feature, Plan>` derived from the matrix.
- `getUserPlan(userId): Promise<Plan>` - read `covenantSubscription` (tier + status); ACTIVE or
  PAST_DUE (grace) keeps the paid tier, CANCELED/none -> FREE; GUEST -> FREE.
- `canAccess(plan: Plan, feature: Feature): boolean` via PLAN_RANK.
- `requireFeature(userId, feature)` server guard returning a 402/403-style helper for API routes
  (mirror `src/lib/contact-details-guard.ts` shape: returns a NextResponse or null).
- Unit test `__tests__/plans.test.ts`: matrix mapping, grace on PAST_DUE, GUEST->FREE.

## B. `<FeatureLock>` component - `src/components/plans/FeatureLock.tsx`
- Client component: given `allowed: boolean` (or `plan`+`feature`), renders children when allowed,
  else a blurred/disabled panel with a short reason + an "Upgrade" button linking to the Upgrade page.
- A `<PlanBadge plan=... />` helper for headers.

## C. Sidebar restructure - `src/components/layout/PortalShell.tsx` + the 3 layouts
- Add nav items (icons from lucide): Friends, Support, Testimonials, and "Start Your Restoration"
  (rendered with a small "Soon" pill, links to a coming-soon page). Keep existing Explore items.
- Pin an "Upgrade" item at the BOTTOM of the sidebar (near Settings/Sign out), visually distinct
  (e.g. rose accent). Already removed: "Back to site".
- Apply identically to client, ambassador, staff layouts (they pass their own section arrays).
- New nav targets must resolve to real pages (below) - no dead links.

## D. Upgrade page - `src/app/*/dashboard/upgrade/page.tsx` (shared `src/components/plans/UpgradePanel.tsx`)
- Show FREE / STANDER / MIRACLE with the matrix features and current-plan highlight (`getUserPlan`).
- "Choose plan" -> existing `POST /api/stripe/checkout` `{tier}` (Stripe). FREE is the downgrade/no-op.
- Requires contact details before checkout is already enforced by `requireContactDetails` in
  `api/stripe/checkout` (Slice 0 work) - keep that.

## E. Basic Support (tickets) - reachable at `src/app/*/dashboard/support/page.tsx`
- Migration: `model SupportTicket { id, userId, subject, body, category?, status (OPEN|PENDING|ANSWERED|CLOSED),
  priority (NORMAL|PRIORITY), createdAt, updatedAt }` + `model SupportMessage { id, ticketId, authorUserId,
  body, isStaff, createdAt }`. Residency: REGIONAL. Priority defaults from plan (STANDER/MIRACLE -> PRIORITY).
- API: `POST /api/support/tickets` (create), `GET /api/support/tickets` (mine), `POST /api/support/tickets/[id]/messages`.
- UI: submit a ticket + list my tickets + thread view. Show plan-based SLA copy (free: delayed;
  paid: faster/priority). Live chat + instant AI agent are Slice 6 - show them as "coming soon" here,
  gated by `support.livechat` for paid.
- Admin side (staff): a simple queue reusing the staff dashboard pattern (or defer full admin to Slice 6;
  at minimum staff can list + reply).

## F. Testimonials wall - reachable at `src/app/*/dashboard/testimonials/page.tsx`
Owner ask: a page where users post their testimonies gotten from MyVow's work; others read them.
- Migration: `model Testimonial { id, userId, authorDisplayName String, title?, body, imageUrl?,
  status (PENDING|APPROVED|REJECTED), createdAt, approvedAt? }`. Residency: REGIONAL. Use the
  non-PHI `User.displayName` for the byline (never sealed name); allow an optional "post anonymously"
  flag that stores byline as "A MyVow member".
- API: `POST /api/testimonials` (create -> PENDING; content passes the moderation agent
  `src/lib/ai/agents.ts moderateTestimonial()` which flags off-policy/unsafe content for admin),
  `GET /api/testimonials` (APPROVED only, paginated), admin approve/reject route.
- UI: public read wall (approved) + "Share your testimony" form + "my submissions" with status.
- Available to all plans (post + read).

## Acceptance criteria
- `canAccess` + `<FeatureLock>` used by at least one real gated surface (e.g. an Upgrade CTA where a
  Miracle-only feature is shown to a Free user).
- Sidebars on all three dashboards show Friends, Support, Testimonials, Start Your Restoration (Soon),
  and a bottom Upgrade item; no dead links.
- A user can: open Upgrade and start a Stripe checkout; submit a Support ticket and see it; submit a
  Testimonial (goes PENDING, appears on the wall only after approval).
- `npx tsc --noEmit` clean for touched files; suite green.

## Open questions (implement recommended, flag in PR)
- Numeric ChatRestore message caps for VERY LIMITED / LIMITED (owner to confirm; wire structure now).
- Whether Support admin lives here or fully in Slice 6 (recommend: minimal staff list+reply here).
