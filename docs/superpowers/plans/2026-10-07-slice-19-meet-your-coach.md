# Slice 19 — Meet your coach Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Checkbox steps.

**Goal:** Client-dashboard embedded coach marketplace + a per-coach student dashboard that unlocks from any paid engagement and hubs existing surfaces.

**Architecture:** `src/lib/coach/my-coaches.ts` (`myCoaches`, `assertHasCoach`) aggregates existing paid-booking / counseling-session / course-enrolment records; client pages at `/client/dashboard/meet-your-coach`, `/client/dashboard/my-coaches` + `[handle]`; reuse the existing meet-your-coach storefront + sessions/courses/forum/messaging. No new model, no new money path.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest.

## Global Constraints
- Student-dashboard gate fails closed: a coach the client hasn't paid/engaged -> 404 (no id-probing).
- Reuse existing checkout/escrow, course player, coach forum, messaging — do NOT rebuild them.
- Only the coach's PUBLIC identity shown; no new exposure of the client's PHI. Plain ASCII; 'use client' only where needed.

---

## Task 1: `myCoaches` resolver + API + guard
**Files:** Create `src/lib/coach/my-coaches.ts`, `src/app/api/client/my-coaches/route.ts`; Test `__tests__/my-coaches.integration.test.ts`.
**Produces:** `myCoaches(userId): Promise<CoachRef[]>` ({coachProfileId, handle, displayName, avatar?}), `assertHasCoach(userId, handleOrId)`.
- [ ] Step 1: Read the concrete records first — grep how a paid coach-product purchase is recorded (escrow ledger / payment / a purchase row referencing a CoachProduct -> CoachProfile), how `CounselingSession.counselorId` maps to a coach/CoachProfile, and `CoachCourseEnrollment` -> course -> coach owner. Note the exact tables/fields.
- [ ] Step 2 (RED): `my-coaches.integration.test.ts` (@jest-environment node, export {}, repoint DATABASE_URL to myvow_test before requiring @/lib/prisma): a client with a paid product booking from coach A -> myCoaches includes A; a client with a course enrolment in coach B's course -> includes B; a client with an active counseling session mapped to coach C -> includes C; a coach reached by two paths appears once; a client with none -> []; `assertHasCoach` resolves an engaged coach and throws (.status 404) for a non-engaged one.
- [ ] Step 3: Implement `my-coaches.ts` (union the three sources, dedupe by coachProfileId, resolve public identity) + `GET /api/client/my-coaches` (session, returns the list) + `assertHasCoach`.
- [ ] Step 4: Run scoped + `tsc`. Commit `feat(coach): myCoaches resolver (paid booking/session/enrolment) + guard`.

---

## Task 2: Client meet-your-coach page + nav + overview entry
**Files:** Create `src/app/client/dashboard/meet-your-coach/page.tsx` (+ any `[handle]`/`[productSlug]` subroutes needed to keep browse->profile->product in-dashboard); Modify the client sidebar nav + the client overview; possibly extract a reusable storefront panel from `src/app/coach/(main)/meet-your-coach/**`; Test `__tests__/client-meet-your-coach-ui.test.tsx`.
- [ ] Step 1: Inspect the existing meet-your-coach storefront pages/components. Reuse them with a client-dashboard `basePath` (mirror the Community/Groups "panel + basePath" pattern). Keep purchase/review flows intact.
- [ ] Step 2: Build `/client/dashboard/meet-your-coach` rendering the embedded marketplace; add the per-coach profile + product subroutes under that base so the whole browse->pay journey stays in the dashboard. Add a "Meet your coach" sidebar link. On the client overview, render a "Login to your coaching dashboard" card when `myCoaches` is non-empty (links to `/client/dashboard/my-coaches`, or the single coach's hub).
- [ ] Step 3 (test): a component/page test that the page renders the marketplace listing (mock the loader) and that the overview card appears only when the client has a coach. Run + `tsc`.
- [ ] Step 4: Commit `feat(coach): in-dashboard meet-your-coach marketplace + coaching-dashboard entry`.

---

## Task 3: Per-coach student dashboard hub
**Files:** Create `src/app/client/dashboard/my-coaches/page.tsx` (list) + `src/app/client/dashboard/my-coaches/[handle]/page.tsx` (hub) + a hub client component; Test `__tests__/student-dashboard-ui.test.tsx` + a gate integration case.
- [ ] Step 1 (RED): the list page renders the client's coaches from `myCoaches`; the `[handle]` hub, for an engaged coach, renders the four link sections (sessions/messaging, that coach's enrolled courses, that coach's forum); a non-engaged `[handle]` -> `notFound()` (assertHasCoach). Assert the gate (a client with no engagement to that coach gets 404).
- [ ] Step 2: Implement the list + hub. The hub resolves, for the coach: the client's counseling sessions/messages with them (link), the client's `CoachCourseEnrollment`s in that coach's courses (link to the student player), that coach's forum (link to the existing client forum participation route), and a message-coach link. Links/summaries only — reuse existing routes; build no new per-coach data.
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(coach): per-coach student dashboard hub`.

---

## Final verification
- [ ] `npx jest my-coaches meet-your-coach student-dashboard coach --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` green; `tsc --noEmit` clean.
- [ ] Do NOT push; controller merges to main.

## Spec coverage
myCoaches (3 paid paths) + guard (T1), in-dashboard marketplace + nav + overview entry (T2), per-coach student hub gated + linking existing surfaces (T3). No new model/money path.
