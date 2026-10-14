# Slice 20b -- Client self-booking from the coach store + coach payment-link inbox

**Date:** 2026-10-07
**Read first:** `2026-10-07-slice-20a-coach-schedule-design.md` (availability, CoachAppointment,
overlap/advisory-lock, student-hub), Slice 19 (`myCoaches`/student hub), 15c-1 (notifier),
15b (`/api/conversations/direct` + ChatPanel + Block).
Second half of Slice 20 (20a = the coach's own schedule; this is the client-facing booking side).

## Goal
A registered client can self-book an open slot from a coach's public store, choosing a specific
coach service. Booking NEVER charges. The request lands with the coach as a pending booking; the
coach confirms (which creates a real appointment) or declines, and sends a custom payment link
through their existing message inbox to collect payment out-of-band. A signed-out visitor who tries
to book is routed to register a client account, then returns to finish the booking.

## Owner decisions
- Booking is stored in a **separate `BookingRequest` model** (not by extending `CoachAppointment`).
  A confirmed request CONVERTS into a `CoachAppointment`.
- The client books against a **specific coach service** (`CoachService.durationMinutes` sizes the
  slot; title/price are shown).
- **Booking never triggers payment.** The coach sends a custom payment link via the message inbox;
  payment happens out of band. The coach confirms the appointment once payment is arranged.
- A visitor must **register a client account** and continue the booking from inside the dashboard.

## What ships

### 1. Models
- `enum BookingRequestStatus { PENDING CONFIRMED DECLINED WITHDRAWN }`.
- `BookingRequest`: `id, coachUserId (FK User), clientUserId (FK User), serviceId (FK CoachService),
  startAt (DateTime UTC), endAt (DateTime UTC), note (String?), clientTimezone (String),
  status (BookingRequestStatus default PENDING), appointmentId (String? FK CoachAppointment, set on
  confirm), createdAt, updatedAt`. Indexes `(coachUserId, status, startAt)`, `(clientUserId, startAt)`.
  `endAt > startAt` (CHECK in migration). On confirm, `appointmentId` points at the created appointment.
  Migration additive; residency-classify `BookingRequest` REGIONAL; apply to both DBs.

### 2. Slot generation -- `src/lib/coach/slots.ts`
`openSlots(coachUserId, serviceId, from, to): Promise<Slot[]>` where `Slot = { startAt, endAt }`:
expand the coach's `CoachAvailability` weekly windows across `[from,to)` into back-to-back slots of
the service's `durationMinutes` (in the window's IANA timezone, DST-correct), then DROP any slot that
(a) falls inside a `CoachTimeOff` block, (b) overlaps a `CoachAppointment` with status `SCHEDULED`, or
(c) overlaps a `BookingRequest` with status `PENDING`. A pending request therefore HOLDS its slot so
two clients cannot request the same time. Only future slots (startAt > now) are returned. The service
must belong to the coach's published profile, else `[]`.

### 3. Booking logic -- `src/lib/coach/booking.ts`
- `createBookingRequest(clientUserId, handle, serviceId, startAt, note?, clientTimezone?)`:
  resolve the published coach by handle and the service (must belong to that coach); compute
  `endAt = startAt + durationMinutes`; under the coach advisory lock (`coach-schedule:<coachUserId>`,
  the same key 20a uses, so booking and the coach's own writes serialize), RE-VERIFY the slot is
  genuinely open (inside availability, not in time-off, not overlapping a SCHEDULED appointment or a
  PENDING request) and create the `PENDING` request. The booker need NOT be an existing client.
  Reject (409) if the slot is no longer open; (400) for an invalid service/slot; (404) for an unknown
  or unpublished coach. Best-effort notify the coach ("New booking request").
- `confirmBookingRequest(coachUserId, id)`: coach-gated (another coach's id -> 404). In a txn under the
  lock: load the PENDING request; overlap-check `[startAt,endAt)` against the coach's SCHEDULED
  appointments; create a `CoachAppointment { status: SCHEDULED, coachUserId, clientUserId: booker,
  serviceId, title: service.title, startAt, endAt, createdByUserId: coachUserId }` -- BYPASSING the
  `coachClients` gate (confirmation itself establishes the engagement); set the request to CONFIRMED
  and `appointmentId`. Best-effort notify the client ("Booking confirmed"). A non-PENDING request -> 409.
- `declineBookingRequest(coachUserId, id)`: coach-gated; PENDING -> DECLINED; notify client.
- `withdrawBookingRequest(clientUserId, id)`: booker-gated (not-owner -> 404); PENDING -> WITHDRAWN.
- `listCoachBookingRequests(coachUserId, status?)` and `listClientBookingRequests(clientUserId)`:
  return public displayName only for the other party (never sealed PHI; reuse the identity rules the
  schedule/clients code already follows).

### 4. APIs
- `GET /api/coach/[handle]/slots?serviceId=&from=&to=`: PUBLIC (the storefront is public). Returns open
  slots only -- times, never any client identity or existing-appointment detail. Caps the range
  (e.g. <= 60 days) to bound work.
- `POST /api/coach/[handle]/book`: AUTH required. Body `{ serviceId, startAt, note?, clientTimezone? }`.
  401 when signed out (the client UI turns that into a register redirect). Calls `createBookingRequest`.
- `GET /api/coach/schedule/booking-requests?status=`: coach-gated list (reuse 20a `requireCoach`).
- `POST /api/coach/schedule/booking-requests/[id]/confirm` and `.../decline`: coach-gated.
- `POST /api/coach/schedule/booking-requests/[id]/payment-link`: coach-gated. Body `{ url }`. Validate
  http(s)-only (reuse 20a `optionalHttpUrl`/`safeHttpUrl`); get-or-create the 1:1 conversation with the
  booker (reuse `/api/conversations/direct` logic / helper) and post the link as a normal TEXT message.
  No new MessageKind, no charge, no payment verification.
- Client withdraw: `POST /api/client/booking-requests/[id]/withdraw` (booker-gated).

### 5. UI
- Storefront (`CoachProfileView` / `ProductStoreSection` area): the "Request a session" control becomes
  a booking flow -- pick a service, pick an open slot (from `GET slots`), add an optional note, submit.
  Signed-out: route to `/register?next=<booking url>` (and `/auth/c/login?callbackUrl=`), returning to
  the booking step after the client account is created. Works embedded (client dashboard meet-your-coach)
  and on the public coach store.
- Coach schedule page (20a): add a **"Booking requests"** panel listing PENDING requests (service, client
  displayName, requested time in the coach's tz, note) with **Confirm**, **Decline**, and
  **Send payment link** actions. Confirmed requests then appear as normal appointments on the calendar.
- Student hub (Slice 19): list the client's PENDING requests as "Pending confirmation" and their CONFIRMED
  bookings alongside the upcoming appointments 20a already renders.

### 6. Register return (`next`)
`/register` already reads `searchParams`; add a validated `next` (same-origin, path-only -- reject
absolute/external URLs) carried to post-signup so the user lands back on the booking step. Mirror on
`/auth/c/login` via `callbackUrl`. Never redirect to an off-site URL.

## No hard-coding / privacy / safety
No hard-coded coaches, services, times, or durations -- all from the DB. Coach routes fail closed
(another coach's request id -> 404, never 403). The public slots endpoint exposes only open times, never
client identities or why a slot is taken. Payment link is http(s)-only and carries no money movement.
Only the other party's public `displayName` is shown; no sealed PHI. The `next`/`callbackUrl` redirect is
same-origin path-only. Plain ASCII only (non-ASCII is transliterated in this repo).

## Tests
- `slots`: availability expands into service-duration slots in the window tz (incl. a DST boundary);
  time-off, a SCHEDULED appointment, and a PENDING request each remove the overlapping slot; only future
  slots returned; a service not owned by the coach -> [].
- `booking`: `createBookingRequest` creates PENDING for a genuinely open slot and 409s a slot held by a
  SCHEDULED appt or a PENDING request (race: two concurrent requests for one slot -> exactly one wins);
  a non-engaged booker is allowed; unknown/unpublished coach -> 404. `confirmBookingRequest` creates a
  SCHEDULED CoachAppointment linked via appointmentId, bypasses the coachClients gate, 409s on overlap,
  and is owner-only (other coach -> 404). decline/withdraw transition PENDING only and are owner/booker
  gated. Client + coach appointment notifications fire (best-effort).
- API: `POST /book` 401 signed-out; payment-link endpoint rejects a non-http(s) URL and posts a TEXT
  message to the booker's conversation on success; coach request routes are coach-gated.
- Component: service+slot picker renders open slots from a mocked fetch and submits a booking; signed-out
  click yields the register redirect; the coach "Booking requests" panel confirms/declines/sends a link;
  the student hub shows a pending request.

## Not in scope
In-platform payment/charging (payment stays out-of-band via the coach's link), slot reminders/ICS,
recurring bookings, coach-configurable booking policies (lead time, buffers, max/day) -- a later slice.
Slice 21 (coach-forum settings) is separate.
