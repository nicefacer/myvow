# Slice 20a — Coach My Schedule Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Checkbox steps.

**Goal:** Coach-side scheduling: weekly availability + time-off, appointments (engaged client or coach-only), a month/week/day calendar + per-day view; engaged-client appointments show on the client's student dashboard + notify. No charge on booking (payment is 20b).

**Architecture:** models `CoachAvailability`/`CoachTimeOff`/`CoachAppointment` (+ AppointmentStatus enum); `src/lib/coach/clients.ts` (`coachClients`, inverse of Slice-19 myCoaches) + `src/lib/coach/schedule.ts` (availability/appointment logic incl. overlap check); coach-gated `/api/coach/schedule/*` routes; calendar UI replacing the schedule page; student-hub gains the client's upcoming appointments.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest, date-fns, the 15c-1 notifier, the Slice-19 coach<->client mapping.

## Global Constraints
- Coach routes fail closed: a coach only reads/writes their OWN availability/appointments (else 404).
- An appointment's `clientUserId` must be a real engaged client of this coach (server-validated via `coachClients`), else require a free-text `clientLabel`.
- No charge on booking. Notifications carry notice content only. Timezone-aware (store UTC + coach tz).
- Migration additive (migrate-diff shape, strip pgvector drop), residency-classify new models, both DBs; never `prisma migrate dev`. Plain ASCII.

---

## Task 1: Schema + migration + coachClients resolver
**Files:** Modify `prisma/schema.prisma`, `src/lib/residency/classification.ts`; Create `src/lib/coach/clients.ts`, migration `20261007120000_coach_schedule`; Test `__tests__/coach-clients.integration.test.ts`, `__tests__/coach-schedule-schema.integration.test.ts`.
**Produces:** `CoachAvailability`, `CoachTimeOff`, `CoachAppointment` (+ `AppointmentStatus`); `coachClients(coachUserId): Promise<ClientRef[]>`.
- [ ] Step 1: Schema per spec (CHECKs on availability minutes; index (coachUserId,startAt); clientUserId nullable FK, clientLabel nullable). User back-relations. Migrate-diff -> migration.sql (shadow DB on Docker pg 5433; strip pgvector drop). Residency-classify the 3 new models (REGIONAL). Apply test + dev DBs; `db:check` no drift.
- [ ] Step 2: `coachClients` — INVERT the Slice-19 `myCoaches` mapping (read `src/lib/coach/my-coaches.ts` + its report for the exact escrow/package/session/enrolment tables): given a coachUserId -> the client users with a qualifying paid engagement. Dedupe, public displayName only.
- [ ] Step 3 (RED->GREEN): `coach-clients.integration` (a client engaged via each path appears; non-engaged excluded; dedupe); `coach-schedule-schema.integration` (create availability/time-off/appointment rows; CHECK rejects endMinutes<=startMinutes; appointment with clientUserId and with clientLabel both persist).
- [ ] Step 4: Run scoped + `tsc`. Commit `feat(coach-schedule): schema + coachClients resolver`.

---

## Task 2: Availability + appointment backend
**Files:** Create `src/lib/coach/schedule.ts`, routes `src/app/api/coach/schedule/availability/route.ts`, `.../time-off/route.ts`, `.../appointments/route.ts`, `.../appointments/[id]/route.ts`; Modify `src/lib/coach/student-hub.ts` (add upcoming appointments); Test `__tests__/coach-schedule.integration.test.ts`.
**Consumes:** T1 + notifier. **Produces:** availability GET/PUT, time-off POST/DELETE, appointments GET(range)/POST/PATCH; overlap detection; notify on client appointments; `coachStudentHub` upcoming-appointments.
- [ ] Step 1 (RED): availability PUT replaces the coach's windows (GET returns them); time-off add/remove; appointment POST validates clientUserId in coachClients (else 400) OR requires clientLabel; a POST overlapping an existing SCHEDULED appointment -> 409; PATCH edit/cancel/complete owner-only (other coach -> 404); an engaged-client appointment calls notify with the client id; GET?from=&to= returns only the coach's appointments in range; student hub lists the client's upcoming appointments for that coach.
- [ ] Step 2: Implement `schedule.ts` (resolve coach identity; overlap = any SCHEDULED appt of the coach intersecting [startAt,endAt); client validation via coachClients) + the routes (coach-gated; read the existing coach route auth pattern) + wire `notify` (best-effort) + extend `coachStudentHub` with `upcomingAppointments` (clientUserId = me, coach = that coach, startAt >= now, status SCHEDULED).
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(coach-schedule): availability, time-off, appointments API + student-hub appts`.

---

## Task 3: Calendar UI (replace the Event shell)
**Files:** Rewrite `src/app/coach/provider-dashboard/schedule/page.tsx` + create `src/components/coach/schedule/{ScheduleCalendar,AvailabilityEditor,AppointmentDialog,DayAgenda}.tsx`; Test `__tests__/coach-schedule-ui.test.tsx`.
- [ ] Step 1 (RED): component tests (mock fetch) — the calendar renders the coach's appointments for a week from a mocked range fetch; the per-day agenda lists client name + time; the availability editor PUTs the weekly windows; the appointment dialog requires a title + time and lets the coach pick an engaged client OR enter a coach-only label; cancelling an appointment PATCHes status CANCELLED.
- [ ] Step 2: Implement the calendar (month/week/day views with date-fns; availability/time-off shading), the per-day agenda ("who I have today + times"), the availability editor, and the appointment create/edit/cancel dialog (client picker from `GET coachClients`-backed endpoint or the appointments route's client list). Timezone: render in the coach's tz. Replace the Event-based page body entirely.
- [ ] Step 3: Run `npx jest coach-schedule-ui` + `tsc`. Commit `feat(coach-schedule): month/week/day calendar + per-day agenda + editors`.

---

## Final verification
- [ ] `npx jest coach-schedule coach-clients coach --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` green; `tsc --noEmit` clean; `db:check` no drift; migration on dev DB.
- [ ] Do NOT push; controller merges to main.

## Spec coverage
availability + time-off (T1/T2/T3), appointments engaged-client|coach-only + overlap guard (T1/T2/T3), coachClients validation (T1/T2), calendar + per-day view (T3), student-hub appointments + notify (T2), migration both DBs (T1). 20b (self-booking, payment link) out of scope.
