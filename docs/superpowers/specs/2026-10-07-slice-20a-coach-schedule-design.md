# Slice 20a — Coach My Schedule (availability + appointments + calendar)

**Date:** 2026-10-07
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 20), Slice 19 (coach<->client link), 15c-1 (notifier).
First half of Slice 20 (20b = client self-booking from the coach store).

## Goal
Replace the coach schedule page (today just lists generic Events) with a real scheduling system: the coach
sets weekly availability + time-off, creates appointments (with an engaged client or a private/coach-only
label), and sees a month/week/day calendar + a per-day "who I have and at what time" list. Engaged-client
appointments appear on that client's Slice-19 student dashboard and notify them.

## Owner decisions
- Full scheduling (availability + appointments + calendar + per-day view). Client self-booking is **20b**.
- Appointments are either with an **engaged client** (shown to them + notified) or **coach-only/private**
  (free-text label, nothing shown to any client).
- **Booking never charges.** Payment is out-of-band: the coach sends a custom payment link via their message
  inbox (that payment-link feature + client self-booking are 20b). 20a creates/holds appointments only.

## What ships

### 1. Models
- `CoachAvailability`: `id, coachUserId (FK User), dayOfWeek (0-6), startMinutes (int, minutes from midnight),
  endMinutes (int), timezone (IANA string), createdAt`. Multiple rows per coach = weekly recurring windows.
  CHECK `endMinutes > startMinutes`, 0..1440.
- `CoachTimeOff`: `id, coachUserId, startAt (DateTime), endAt (DateTime), reason?`. One-off blocks.
- `CoachAppointment`: `id, coachUserId (FK User), clientUserId (FK User, nullable), clientLabel (String?,
  for coach-only/off-platform), title, startAt (DateTime, UTC), endAt (DateTime), notes?, meetingLink?,
  location?, status (enum AppointmentStatus SCHEDULED|CANCELLED|COMPLETED default SCHEDULED), createdByUserId,
  createdAt, updatedAt`. Index `(coachUserId, startAt)`. Either clientUserId or clientLabel (not both required).

### 2. `coachClients` resolver (inverse of Slice 19 myCoaches)
`src/lib/coach/clients.ts` -> `coachClients(coachUserId): Promise<ClientRef[]>` ({userId, displayName}) = the
users who have a qualifying paid engagement with this coach (reuse the same escrow/package/session/enrolment
mapping as `myCoaches`, inverted). Used to populate the appointment client picker and to authorize that an
appointment's `clientUserId` is actually this coach's client.

### 3. Coach APIs (all gated to the authenticated COACH, 404/403 fail-closed)
- Availability: `GET/PUT /api/coach/schedule/availability` (replace the coach's weekly windows set),
  `POST/DELETE /api/coach/schedule/time-off`.
- Appointments: `GET /api/coach/schedule/appointments?from=&to=` (the coach's appointments in a range),
  `POST` (create: validate clientUserId is in `coachClients` if given, else require clientLabel; reject an
  overlap with another SCHEDULED appointment of the coach), `PATCH /[id]` (edit/reschedule/cancel/complete),
  all coach-owned only.
- On create/reschedule/cancel of an appointment with a `clientUserId`: `notify(clientUserId, { category:'group'
  or a 'coaching' note, title, message, link to their student dashboard })`. Best-effort.

### 4. Student-dashboard surface (Slice 19 hub)
The per-coach student hub (`coachStudentHub`, Slice 19) gains the client's upcoming appointments with that
coach (read-only list: date/time, title, meeting link). Read-only; the client cannot edit here (self-booking
is 20b).

### 5. Coach schedule page (replace the Event shell)
`src/app/coach/provider-dashboard/schedule/page.tsx`: a month/week/day calendar of the coach's appointments
(+ availability/time-off shading) and a per-day list ("Today: 3 sessions" with client names + times). An
availability editor (weekly windows + time-off) and an appointment create/edit/cancel dialog. Timezone-aware
(store UTC + the coach's timezone; render in the coach's tz).

## No hard-coding / privacy
No hard-coded times. Appointment client must be a real engaged client of this coach (server-validated) or a
free-text label; the coach cannot attach an arbitrary user. Only the client's public displayName is shown.
Coach routes fail closed (a coach can only touch their own availability/appointments). Notifications carry
notice content only. Plain ASCII; migration additive, residency-classified, both DBs.

## Tests
- Unit/integration: `coachClients` (engaged clients only; excludes non-engaged); availability PUT replaces the
  set; time-off CRUD; appointment create validates the client is the coach's client (else 400), rejects an
  overlapping SCHEDULED appointment (conflict 409), edit/cancel owner-only (another coach -> 404); an
  engaged-client appointment notifies the client; the student hub lists the client's upcoming appointments.
- Component: the calendar renders appointments for a week; the per-day list shows client + time; the
  availability editor saves; the appointment dialog validates required fields; a coach-only appointment hides
  no client identity (label only).

## Not in scope (20b)
Client self-booking of open slots from the coach store (requires a registered client account; a visitor is
routed to register then continues inside); the coach's custom payment-link-in-inbox feature; any charge on
booking. Slot generation (availability minus booked) is introduced in 20b for the client picker; 20a only
needs conflict detection among the coach's own appointments.
