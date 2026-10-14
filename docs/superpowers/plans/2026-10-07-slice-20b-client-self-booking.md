# Slice 20b -- Client Self-Booking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A registered client self-books an open slot (by coach service) from a coach's store as a `BookingRequest`; the coach confirms it into a real `CoachAppointment` or declines, and sends a custom payment link via the existing message inbox. Booking never charges.

**Architecture:** A new `BookingRequest` model (separate from 20a's `CoachAppointment`) that converts into a `CoachAppointment` on confirmation. `src/lib/coach/slots.ts` generates open slots (availability minus time-off minus SCHEDULED appointments minus PENDING requests). `src/lib/coach/booking.ts` holds create/confirm/decline/withdraw under the same coach advisory lock 20a uses. Public slots + authed book routes, coach-gated request routes (reusing 20a's `requireCoach`/`handle`), a storefront booking UI, a coach requests panel, and student-hub pending display.

**Tech Stack:** Next.js 15 (App Router, route handlers), Prisma/Postgres, Jest (node + jsdom), date-fns / `Intl` for tz, the 15c-1 `notify`, the 15b `/api/conversations/direct` conversation, the Slice-19 student hub.

## Global Constraints
- Coach routes fail closed: a coach only reads/writes their OWN requests; another coach's id -> **404**, never 403. The public slots endpoint exposes only open **times** -- never a client identity or why a slot is taken.
- The booker need NOT be an existing client (20b acquires new clients). Confirmation itself establishes the engagement, so `confirmBookingRequest` BYPASSES the `coachClients` gate.
- **No charge on booking.** The payment link is sent as a normal message; it is http(s)-only (reuse `optionalHttpUrl` from `src/lib/coach/schedule-http.ts`); no payment is processed or verified.
- Only the other party's public `User.displayName` is shown -- never sealed PHI. The register `next`/`callbackUrl` redirect is same-origin, path-only (reject absolute/external URLs).
- Store UTC; render in the coach's / window's IANA timezone (DST-correct). `endAt > startAt`.
- Migration additive (migrate-diff shape; strip the pgvector `DROP INDEX "sermon_chunks_embedding_idx"` the diff emits); residency-classify `BookingRequest` as `REGIONAL`; apply to BOTH `myvow_test` and the dev DB (`byhigm`); never `prisma migrate dev`. Plain ASCII only (non-ASCII is transliterated in this repo).
- The advisory-lock key is exactly `coach-schedule:<coachUserId>` (the same string 20a's `lockCoach` uses) so booking writes serialize against the coach's own schedule writes.

---

## Task 1: Schema + migration + residency classification

**Files:**
- Modify: `prisma/schema.prisma` (add enum + model + back-relations on `User` and `CoachAppointment`/`CoachService`)
- Modify: `src/lib/residency/classification.ts` (add `BookingRequest: 'REGIONAL'`)
- Create: migration `prisma/migrations/20261008120000_booking_request/migration.sql`
- Test: `__tests__/booking-request-schema.integration.test.ts`

**Interfaces:**
- Produces: `BookingRequest` model + `BookingRequestStatus` enum (`PENDING CONFIRMED DECLINED WITHDRAWN`) usable by Tasks 2-6.

- [ ] **Step 1: Add the enum + model to `prisma/schema.prisma`.**

```prisma
enum BookingRequestStatus {
  PENDING
  CONFIRMED
  DECLINED
  WITHDRAWN
}

/// Slice 20b: a client's self-booking of a coach service slot. Separate from
/// CoachAppointment; a CONFIRMED request converts into one (appointmentId).
/// The booker need not be an existing client -- confirmation establishes it.
model BookingRequest {
  id          String @id @default(cuid())
  coachUserId String
  coach       User   @relation("BookingRequestCoach", fields: [coachUserId], references: [id], onDelete: Cascade)

  clientUserId String
  client       User   @relation("BookingRequestClient", fields: [clientUserId], references: [id], onDelete: Cascade)

  serviceId String
  service   CoachService @relation(fields: [serviceId], references: [id], onDelete: Cascade)

  startAt        DateTime
  endAt          DateTime
  note           String?
  clientTimezone String

  status BookingRequestStatus @default(PENDING)

  appointmentId String?           @unique
  appointment   CoachAppointment? @relation("CoachAppointmentBooking", fields: [appointmentId], references: [id], onDelete: SetNull)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([coachUserId, status, startAt])
  @@index([clientUserId, startAt])
  @@map("booking_requests")
}
```

Add the matching back-relations:
- On `model User`: `bookingRequestsAsCoach BookingRequest[] @relation("BookingRequestCoach")` and `bookingRequestsAsClient BookingRequest[] @relation("BookingRequestClient")`.
- On `model CoachAppointment`: `booking BookingRequest? @relation("CoachAppointmentBooking")`.
- On `model CoachService`: `bookingRequests BookingRequest[]`.

- [ ] **Step 2: Classify the model.** In `src/lib/residency/classification.ts`, next to the `CoachAppointment: 'REGIONAL',` line, add:

```ts
  BookingRequest: 'REGIONAL',
```

- [ ] **Step 3: Generate the migration (do NOT use `migrate dev`).**

```bash
# shadow DB on the Docker pg (port 5433); see the prisma-migrate-workflow memory
npx prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "postgresql://postgres:postgres@localhost:5433/myvow_shadow" \
  --script > prisma/migrations/20261008120000_booking_request/migration.sql
```

Then EDIT `migration.sql`: delete any `DROP INDEX "sermon_chunks_embedding_idx";` line the diff emits, and append the CHECK constraint:

```sql
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_time_chk" CHECK ("endAt" > "startAt");
```

- [ ] **Step 4: Apply to both DBs with `migrate deploy`.**

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/myvow_test" npx prisma migrate deploy
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/byhigm"     npx prisma migrate deploy
npx prisma generate
```

- [ ] **Step 5: Write the schema integration test** `__tests__/booking-request-schema.integration.test.ts`:

```ts
/** @jest-environment node */
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5433/myvow_test'
import { prisma } from '@/lib/prisma'

// Helper: make a coach (User + CoachProfile + CoachService) and a client User.
// (Reuse the fixture helpers the coach-schedule tests already use; create rows
// directly with prisma here.)

it('persists a PENDING booking request and rejects endAt <= startAt', async () => {
  // ...create coachUser, clientUser, profile, service...
  const start = new Date(Date.now() + 86_400_000)
  const end = new Date(start.getTime() + 60 * 60_000)
  const req = await prisma.bookingRequest.create({
    data: { coachUserId, clientUserId, serviceId, startAt: start, endAt: end, clientTimezone: 'America/New_York' },
  })
  expect(req.status).toBe('PENDING')

  await expect(
    prisma.bookingRequest.create({
      data: { coachUserId, clientUserId, serviceId, startAt: end, endAt: start, clientTimezone: 'UTC' },
    })
  ).rejects.toThrow() // CHECK booking_requests_time_chk
})

export {}
```

- [ ] **Step 6: Run + typecheck + commit.**

```bash
npx jest booking-request-schema --runInBand
npx prisma validate && npx tsc --noEmit
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "postgresql://postgres:postgres@localhost:5433/myvow_shadow" --exit-code   # expect: no drift
git add prisma/ src/lib/residency/classification.ts __tests__/booking-request-schema.integration.test.ts
git commit -m "feat(booking): BookingRequest model + migration + residency classification"
```

Expected: schema test passes; `migrate diff --exit-code` reports no drift.

---

## Task 2: Open-slot generation (`src/lib/coach/slots.ts`)

**Files:**
- Create: `src/lib/coach/slots.ts`
- Test: `__tests__/coach-slots.integration.test.ts`

**Interfaces:**
- Consumes: `CoachAvailability`, `CoachTimeOff`, `CoachAppointment` (Task-1 unchanged), `BookingRequest` (Task 1), `CoachService.durationMinutes`.
- Produces: `openSlots(coachUserId: string, serviceId: string, from: Date, to: Date): Promise<Slot[]>` where `Slot = { startAt: Date; endAt: Date }`; `export class SlotError extends Error { constructor(readonly status: number, message: string) }`.

- [ ] **Step 1: Write failing tests** `__tests__/coach-slots.integration.test.ts` (`/** @jest-environment node */`, repoint `DATABASE_URL` to `myvow_test` before importing `@/lib/prisma`, `export {}` at the end). Cover:
  - an availability window Mon 09:00-11:00 `America/New_York` with a 60-min service yields slots 09:00 and 10:00 local on the next Monday in `[from,to)`;
  - a `CoachTimeOff` covering 09:00-10:00 removes the 09:00 slot;
  - a `CoachAppointment{status:'SCHEDULED'}` at 10:00 removes the 10:00 slot;
  - a `BookingRequest{status:'PENDING'}` at 09:00 removes the 09:00 slot (a `DECLINED`/`WITHDRAWN` one does NOT);
  - slots entirely before `now` are excluded;
  - a `serviceId` whose service is not owned by the coach (or not published) -> `[]`.

```ts
const slots = await openSlots(coachUserId, serviceId, from, to)
expect(slots.map(s => s.startAt.toISOString())).toEqual(expected)
```

- [ ] **Step 2: Run to verify they fail** (`openSlots` undefined).

```bash
npx jest coach-slots --runInBand
```

- [ ] **Step 3: Implement `src/lib/coach/slots.ts`.** Resolve the service (must belong to the coach's published `CoachProfile`; use `durationMinutes` with a sane default of 60 when null). For each `CoachAvailability` row, walk days in `[from,to)`; for a day whose `getDay()` in the window's `timezone` equals `dayOfWeek`, compute the window's UTC start/end for that local date using an `Intl.DateTimeFormat`-based local-to-UTC helper (DST-correct; mirror `src/lib/coach/schedule-tz.ts` -- import its helpers rather than re-deriving). Emit back-to-back `durationMinutes` slots that fit fully inside the window and start after `now`. Then load, for `[from,to)`, the coach's `CoachTimeOff`, `CoachAppointment` (`status:'SCHEDULED'`), and `BookingRequest` (`status:'PENDING'`) rows and drop any slot that overlaps any of them (`aStart < bEnd && aEnd > bStart`). Return sorted by `startAt`. Throw nothing for an unowned service -- return `[]`.

- [ ] **Step 4: Run to verify pass.**

```bash
npx jest coach-slots --runInBand
```

- [ ] **Step 5: Typecheck + commit.**

```bash
npx tsc --noEmit
git add src/lib/coach/slots.ts __tests__/coach-slots.integration.test.ts
git commit -m "feat(booking): open-slot generation (availability minus time-off/booked/pending)"
```

---

## Task 3: Booking logic (`src/lib/coach/booking.ts`)

**Files:**
- Create: `src/lib/coach/booking.ts`
- Test: `__tests__/coach-booking.integration.test.ts`

**Interfaces:**
- Consumes: Task 1 model; Task 2 is NOT imported (re-verify inline under the lock); `coachClients` is NOT used on confirm; `notify` from `@/lib/notifications/notify`; `getCoachByHandle` is NOT used (resolve the profile via prisma to get `userId`).
- Produces (all throw `BookingError` with `.status`):
  - `createBookingRequest(input: { clientUserId: string; handle: string; serviceId: string; startAt: Date; note?: string | null; clientTimezone?: string | null }): Promise<BookingRequest>`
  - `confirmBookingRequest(coachUserId: string, id: string): Promise<{ request: BookingRequest; appointment: CoachAppointment }>`
  - `declineBookingRequest(coachUserId: string, id: string): Promise<BookingRequest>`
  - `withdrawBookingRequest(clientUserId: string, id: string): Promise<BookingRequest>`
  - `listCoachBookingRequests(coachUserId: string, status?: BookingRequestStatus): Promise<CoachRequestRow[]>` and `listClientBookingRequests(clientUserId: string): Promise<ClientRequestRow[]>` (each row carries the other party's public `displayName` and the service title only).
- `export class BookingError extends Error { constructor(readonly status: number, message: string) {} }`.

- [ ] **Step 1: Write failing tests** (`/** @jest-environment node */`, repoint DB, `export {}`):
  - `createBookingRequest` creates `PENDING` for a genuinely open slot; booker is NOT in `coachClients` yet it still succeeds;
  - a slot already covered by a `SCHEDULED` appointment -> 409; a slot covered by a `PENDING` request -> 409;
  - two concurrent `createBookingRequest` for the SAME slot -> exactly one succeeds, the other 409s (await `Promise.allSettled`);
  - an unknown/unpublished `handle` -> 404; a `serviceId` not owned by that coach -> 400;
  - `confirmBookingRequest` creates a `CoachAppointment{status:'SCHEDULED', clientUserId: booker, serviceId, title: service.title}`, sets the request `CONFIRMED` with `appointmentId`, and does so even though the booker was never an engaged client; a time now overlapping another SCHEDULED appt -> 409; another coach's id -> 404; a non-PENDING request -> 409;
  - `declineBookingRequest` PENDING->DECLINED, other coach -> 404; `withdrawBookingRequest` PENDING->WITHDRAWN, non-booker -> 404;
  - `confirm` and `create` best-effort notify (spy on `notify`).

- [ ] **Step 2: Run to verify they fail.**

```bash
npx jest coach-booking --runInBand
```

- [ ] **Step 3: Implement `src/lib/coach/booking.ts`.** Use the SAME advisory lock as 20a: `await tx.$executeRaw\`SELECT pg_advisory_xact_lock(hashtext(${'coach-schedule:' + coachUserId}))\``.
  - `createBookingRequest`: resolve `CoachProfile{ handle, isPublished:true }` -> `userId` (coachUserId) and the `CoachService` (must have `profileId === profile.id`); 404 unknown coach, 400 bad service. Compute `endAt = startAt + (durationMinutes ?? 60) min`. In a `$transaction`: take the lock, then re-verify the slot: it must sit inside some `CoachAvailability` window (reuse the tz helper) and NOT overlap any `CoachTimeOff`, any `CoachAppointment{status:'SCHEDULED'}`, or any `BookingRequest{status:'PENDING'}` for this coach; else `throw new BookingError(409, 'That time is no longer available.')`. Create the `PENDING` row (`clientTimezone` defaulting to `'UTC'`). After commit, best-effort `notify(coachUserId, category:'group', title:'New booking request', message, link:'/coach/provider-dashboard/schedule')`.
  - `confirmBookingRequest`: in a `$transaction` under the lock, `findFirst({ where:{ id, coachUserId } })`; 404 if missing; 409 if `status !== 'PENDING'`; overlap-check `[startAt,endAt)` vs the coach's other `SCHEDULED` appointments (409); create the `CoachAppointment` (status SCHEDULED, `createdByUserId: coachUserId`); `update` the request to `CONFIRMED` + `appointmentId`. After commit, best-effort notify the booker (category 'group', link to their `my-coaches` hub as 20a's `tellClient` does).
  - `declineBookingRequest` / `withdrawBookingRequest`: `updateMany({ where:{ id, coachUserId|clientUserId, status:'PENDING' }, data:{ status } })`; `count===0` -> 404 (fail closed, no oracle); notify the other party best-effort.
  - list helpers: query with `include: { service: { select:{ title:true } }, client|coach: { select:{ displayName:true } } }`; map to rows with `displayName?.trim() || 'Member'`.

- [ ] **Step 4: Run to verify pass.**

```bash
npx jest coach-booking --runInBand
```

- [ ] **Step 5: Typecheck + commit.**

```bash
npx tsc --noEmit
git add src/lib/coach/booking.ts __tests__/coach-booking.integration.test.ts
git commit -m "feat(booking): create/confirm/decline/withdraw with slot re-verify + appointment conversion"
```

---

## Task 4: HTTP routes

**Files:**
- Create: `src/app/api/coach/[handle]/slots/route.ts` (GET, public)
- Create: `src/app/api/coach/[handle]/book/route.ts` (POST, auth)
- Create: `src/app/api/coach/schedule/booking-requests/route.ts` (GET, coach)
- Create: `src/app/api/coach/schedule/booking-requests/[id]/confirm/route.ts` (POST, coach)
- Create: `src/app/api/coach/schedule/booking-requests/[id]/decline/route.ts` (POST, coach)
- Create: `src/app/api/coach/schedule/booking-requests/[id]/payment-link/route.ts` (POST, coach)
- Create: `src/app/api/client/booking-requests/[id]/withdraw/route.ts` (POST, booker)
- Create: `src/lib/coach/booking-http.ts` (map `BookingError` -> status, mirror `schedule-http.ts`'s `handle`)
- Test: `__tests__/coach-booking-routes.integration.test.ts`

**Interfaces:**
- Consumes: Task 2 `openSlots`, Task 3 booking fns + `BookingError`; `requireCoach`, `handle`, `parseBody`, `optionalHttpUrl` from `src/lib/coach/schedule-http.ts`; `requireActor` for the authed client; the get-or-create-conversation logic from `src/app/api/conversations/direct/route.ts` (extract a `getOrCreateDirectConversation(aUserId, bUserId)` helper into `src/lib/chat/direct.ts` and have BOTH the route and the payment-link route call it -- DRY; keep the Block check).

- [ ] **Step 1: Write failing route tests** (`/** @jest-environment node */`): `GET /slots` returns slot times for a published coach and never any client field; `POST /book` returns 401 with no session and 201 with a session for an open slot; the payment-link route 400s a `javascript:`/`data:` URL and, for a valid https URL, creates/opens the booker conversation and inserts a `Message{kind:'TEXT'}` containing the URL; `confirm`/`decline` are coach-gated (other coach -> 404) and `withdraw` is booker-gated. Drive handlers by importing the route modules and calling `POST(new Request(...))` with a mocked session (mirror the existing coach-schedule route tests' session mock).

- [ ] **Step 2: Run to verify they fail.**

```bash
npx jest coach-booking-routes --runInBand
```

- [ ] **Step 3: Extract `src/lib/chat/direct.ts`.** Move the pair-locked get-or-create (with the `isBlockedEither` refusal -> throw a 404-style error) out of `conversations/direct/route.ts` into `getOrCreateDirectConversation(aUserId: string, bUserId: string): Promise<string>`; have the existing route call it (no behavior change -- its own test must still pass).

- [ ] **Step 4: Implement the routes + `booking-http.ts`.**
  - `slots` GET: parse `serviceId`, `from`, `to` from the query; clamp `to - from <= 60 days`; `const coach = await prisma.coachProfile.findFirst({ where:{ handle, isPublished:true }, select:{ userId:true } })`; 404 if none; return `{ slots: await openSlots(coach.userId, serviceId, from, to) }`. No auth.
  - `book` POST: `const actor = await requireActor()` (401 signed out via `handle`); `parseBody` `{ serviceId, startAt: ISO, note?, clientTimezone? }`; call `createBookingRequest({ clientUserId: actor.userId, handle, ... })`; 201 with the request id.
  - coach routes: wrap in `handle`, `const actor = await requireCoach()`, call the Task-3 fn with `actor.userId`.
  - `payment-link` POST: `requireCoach`; body `{ url }` validated by `optionalHttpUrl` (reject blank here -> 400); load the request (`coachUserId: actor.userId`, else 404) to get `clientUserId`; `const convId = await getOrCreateDirectConversation(actor.userId, clientUserId)`; create a `Message{ conversationId: convId, senderId: actor.userId, kind:'TEXT', body:\`Payment link: ${url}\` }` (match the existing message-create shape/fields); 200.
  - `withdraw` POST: `requireActor`; `withdrawBookingRequest(actor.userId, id)`.

- [ ] **Step 5: Run routes + the existing direct-conversation test to confirm no regression.**

```bash
npx jest coach-booking-routes conversations --runInBand
```

- [ ] **Step 6: Typecheck + commit.**

```bash
npx tsc --noEmit
git add src/app/api/coach/\[handle\]/slots src/app/api/coach/\[handle\]/book src/app/api/coach/schedule/booking-requests src/app/api/client/booking-requests src/lib/coach/booking-http.ts src/lib/chat/direct.ts src/app/api/conversations/direct/route.ts __tests__/coach-booking-routes.integration.test.ts
git commit -m "feat(booking): slots/book/confirm/decline/withdraw/payment-link routes + shared direct-conversation helper"
```

---

## Task 5: Storefront booking UI + register return

**Files:**
- Create: `src/components/coach/BookSessionDialog.tsx` (`'use client'`): service picker -> slot picker (fetch `GET /slots`) -> optional note -> submit (`POST /book`); on 401, `router.push('/register?next=' + encodeURIComponent(currentBookingPath))`.
- Modify: `src/components/coach/CoachProfileView.tsx` (replace the "Request a session" `Link` with a control that opens `BookSessionDialog`, passing `handle`, the `services` list, and `basePath`; keep the independent-practitioner disclaimer).
- Modify: `src/app/(main)/register/page.tsx` (read + validate a same-origin, path-only `next`; carry it to the post-signup redirect) and `src/app/auth/c/login/page.tsx` (honor `callbackUrl` when path-only).
- Test: `__tests__/book-session-ui.test.tsx` (`/** @jest-environment jsdom */`)

**Interfaces:**
- Consumes: Task 4 `GET /api/coach/[handle]/slots`, `POST /api/coach/[handle]/book`.

- [ ] **Step 1: Write failing component tests** (mock `fetch`): the dialog lists services; choosing one fetches and renders open slots; submitting posts `{ serviceId, startAt }` to `/api/coach/<handle>/book` and shows a "request sent" confirmation; a 401 response triggers a navigation to `/register?next=...` (assert via a mocked `useRouter().push`). Add a pure helper test for `safeNextPath(raw)`: returns the path for `/client/dashboard/meet-your-coach/x`, returns `null` for `https://evil.test` and `//evil.test`.

- [ ] **Step 2: Run to verify they fail.**

```bash
npx jest book-session-ui --runInBand
```

- [ ] **Step 3: Implement `BookSessionDialog.tsx`** (service list from props; `fetch('/api/coach/'+handle+'/slots?serviceId='+id+'&from='+iso+'&to='+iso)`; render slots grouped by day in the slot's local tz; submit; handle 401 -> register redirect) and a tiny exported `safeNextPath(raw: string | null): string | null` (accept only values starting with a single `/` and not `//`). Wire `CoachProfileView` to render the dialog opener where the old `Link` was. In `register/page.tsx`, read `searchParams.get('next')`, run it through `safeNextPath`, and use it as the post-signup destination (falling back to the existing role-based `landingDestination`). Mirror `callbackUrl` handling in `auth/c/login`.

- [ ] **Step 4: Run to verify pass.**

```bash
npx jest book-session-ui --runInBand
```

- [ ] **Step 5: Typecheck + commit.**

```bash
npx tsc --noEmit
git add src/components/coach/BookSessionDialog.tsx src/components/coach/CoachProfileView.tsx "src/app/(main)/register/page.tsx" src/app/auth/c/login/page.tsx __tests__/book-session-ui.test.tsx
git commit -m "feat(booking): storefront service+slot booking dialog + safe register next-return"
```

---

## Task 6: Coach booking-requests panel + student-hub pending

**Files:**
- Create: `src/components/coach/schedule/BookingRequestsPanel.tsx` (`'use client'`): lists PENDING requests (service, client displayName, time in the coach's tz, note) with Confirm / Decline / Send payment link (the link action prompts for a URL and POSTs to `payment-link`).
- Modify: `src/app/coach/provider-dashboard/schedule/page.tsx` (load `listCoachBookingRequests(coach, 'PENDING')` and render `BookingRequestsPanel` above/beside the calendar).
- Modify: `src/lib/coach/student-hub.ts` (add `pendingBookings: HubBooking[]` to `StudentHub`, populated from the client's `BookingRequest{status:'PENDING'}` with that coach) and `src/components/coach/CoachStudentHub.tsx` (render a "Pending confirmation" section).
- Test: `__tests__/booking-requests-panel.test.tsx` (`jsdom`) + extend `__tests__/coach-booking.integration.test.ts` (or a student-hub test) for `pendingBookings`.

**Interfaces:**
- Consumes: Task 3 `listCoachBookingRequests`; Task 4 confirm/decline/payment-link routes; Slice-19 `coachStudentHub`.
- Produces: `StudentHub.pendingBookings: { id: string; title: string; startAt: Date; endAt: Date }[]`.

- [ ] **Step 1: Write failing tests**: the panel renders a mocked PENDING request and, on Confirm, POSTs to `/api/coach/schedule/booking-requests/<id>/confirm` then removes the row; Send payment link with a URL POSTs to `payment-link`. For the hub: a client with a PENDING request to a coach gets it in `coachStudentHub(...).pendingBookings`; a CONFIRMED one does not appear there (it is an appointment).

- [ ] **Step 2: Run to verify they fail.**

```bash
npx jest booking-requests-panel coach-booking --runInBand
```

- [ ] **Step 3: Implement** the panel (fetch actions; optimistic row removal on success; a minimal URL prompt for payment-link), wire it into the schedule page, extend `coachStudentHub` to also query `prisma.bookingRequest.findMany({ where:{ clientUserId: userId, coachUserId: coach, status:'PENDING' }, ... })` -> `pendingBookings` sorted by `startAt`, and render the "Pending confirmation" section in `CoachStudentHub.tsx`.

- [ ] **Step 4: Run to verify pass.**

```bash
npx jest booking-requests-panel coach-booking --runInBand
```

- [ ] **Step 5: Typecheck + commit.**

```bash
npx tsc --noEmit
git add src/components/coach/schedule/BookingRequestsPanel.tsx src/app/coach/provider-dashboard/schedule/page.tsx src/lib/coach/student-hub.ts src/components/coach/CoachStudentHub.tsx __tests__/booking-requests-panel.test.tsx __tests__/coach-booking.integration.test.ts
git commit -m "feat(booking): coach booking-requests panel + student-hub pending confirmations"
```

---

## Final verification
- [ ] `npx jest booking coach-slots coach-booking coach-schedule coach-clients --runInBand` green; `npx tsc --noEmit` clean.
- [ ] `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "postgresql://postgres:postgres@localhost:5433/myvow_shadow" --exit-code` -> no drift; migration applied to `byhigm` + `myvow_test`.
- [ ] Do NOT push. Controller merges to local main (owner pushes).

## Spec coverage
- Models (BookingRequest + enum + appointment link): Task 1.
- Slot generation (availability minus time-off/SCHEDULED/PENDING, service-sized, future-only): Task 2.
- create/confirm(->appointment, bypass coachClients)/decline/withdraw + list, lock + race: Task 3.
- public slots / authed book(401) / coach confirm-decline / payment-link(http-only, TEXT message) / client withdraw + shared direct-conversation helper: Task 4.
- storefront service+slot booking UI + signed-out register next-return (same-origin path-only): Task 5.
- coach booking-requests panel (confirm/decline/send-link) + student-hub PENDING display: Task 6.
- Not in scope (in-platform charging, reminders/ICS, recurring, booking policies): deferred per spec.
