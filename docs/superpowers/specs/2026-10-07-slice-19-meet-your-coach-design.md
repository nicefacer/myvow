# Slice 19 — Meet your coach (in-dashboard marketplace + per-coach student dashboard)

**Date:** 2026-10-07
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 19) + global rules. No new infra.

## Goal
On the CLIENT dashboard: a "Meet your coach" page that embeds the coach marketplace (browse / review /
choose / pay) without leaving the dashboard; and, once the client has engaged a coach, a "Login to your
coaching dashboard" link to a per-coach **student dashboard** that hubs their relationship with that coach.

## Owner decisions
- The coaching (student) dashboard for a coach unlocks from **any paid booking/purchase from that coach** —
  a paid coaching-product booking, an active counseling session, OR an enrolment in that coach's course.
- The student dashboard is a **hub linking existing surfaces** (sessions/bookings, that coach's enrolled
  courses, that coach's forum, messaging with the coach). Minimal new build; extend later.

## What ships

### 1. `myCoaches` relationship resolver
`src/lib/coach/my-coaches.ts`:
- `myCoaches(userId): Promise<CoachRef[]>` where `CoachRef = { coachProfileId, handle, displayName, avatar? }`.
  A coach qualifies if the client has ANY of: a PAID coach-product booking/purchase from that coach (resolve
  via the escrow/payment + CoachProduct ownership chain — the implementer reads the concrete tables:
  CoachProduct -> CoachProfile, and the paid-purchase record the checkout/escrow writes), an ACTIVE/closed
  `CounselingSession` whose counselor maps to that coach, or a `CoachCourseEnrollment` in a course owned by
  that coach. De-duplicated by coachProfileId.
- `assertHasCoach(userId, coachProfileId|handle)`: resolves to the coach or throws `.status=404` if the client
  has no qualifying engagement (gate for the student dashboard; no id-probing).
Read-only aggregation over existing records; no new model. PHI-safe (coach public displayName via identity,
never the client's sealed data here).

### 2. Client-dashboard "Meet your coach" (embedded marketplace)
`/client/dashboard/meet-your-coach` (+ a sidebar nav link): mount the EXISTING meet-your-coach storefront
(the components/loaders behind `src/app/coach/(main)/meet-your-coach/**`) inside the client dashboard chrome
with a dashboard `basePath`, so browse -> coach profile -> product -> review -> pay all happen without leaving
the dashboard. Reuse the existing purchase/checkout + review flows unchanged (do not rebuild them). If the
storefront components aren't cleanly reusable with a basePath, extract the minimal shared piece (follow the
Community/Groups "panel with basePath" pattern already in the repo).

### 3. Per-coach student dashboard (hub)
`/client/dashboard/my-coaches` -> lists the client's coaches (`myCoaches`); `/client/dashboard/my-coaches/[handle]`
-> the per-coach hub, gated by `assertHasCoach` (404 otherwise). The hub LINKS, for that coach:
- the client's sessions/bookings with the coach (link to the existing sessions/messages surface);
- that coach's courses the client is enrolled in (link to the existing student course player);
- that coach's forum (the existing client participation UI / `/client/dashboard/coach-forums/[forumId]`);
- messaging with the coach (the existing conversation/coach-messaging).
It renders only links/summaries to existing features — no new per-coach data model.

### 4. Dashboard entry points
- Sidebar: "Meet your coach" (always). "My coaching dashboard" shown when `myCoaches` is non-empty.
- Client overview: when the client has >=1 coach, a "Login to your coaching dashboard" card linking to
  `/client/dashboard/my-coaches` (or straight to the single coach's hub when there is exactly one).

## No hard-coding / privacy
No hard-coded coach ids. The student-dashboard gate fails closed (404 for a coach the client hasn't engaged).
Only the coach's PUBLIC identity (displayName/handle/avatar) is shown; the client's own PHI is not surfaced
here beyond what the linked surfaces already gate. Reuse existing paid/checkout logic (no new money path).
Plain ASCII.

## Tests
- Unit/integration: `myCoaches` returns a coach for each qualifying path (paid product booking, counseling
  session, course enrolment) and nothing for an un-engaged coach; de-dupes a coach reached by two paths;
  `assertHasCoach` 404s for a non-engaged coach and resolves for an engaged one.
- Component: the client meet-your-coach page renders the embedded marketplace; the my-coaches list renders the
  client's coaches; the overview shows the coaching-dashboard card only when they have a coach; the per-coach
  hub renders the four links; a non-engaged coach handle -> notFound.

## Not in scope
New coach-relationship data model, new messaging/booking/course mechanics (all reused), coach-side changes
(Slice 20 is the coach's schedule). The storefront/checkout itself is unchanged.
