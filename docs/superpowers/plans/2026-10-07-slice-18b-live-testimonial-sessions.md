# Slice 18b -- Live testimonial sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A member hosts a LIVE testimonial session (a LiveKit room) and invites friends to watch; the host publishes A/V, invited friends watch. Ephemeral (no recording -- that is 18c). Graceful-disabled without `LIVEKIT_*`.

**Architecture:** mirror Slice 16a prayer-circle live sessions. New `TestimonialLiveSession` + `TestimonialSessionInvite` models; a host-gated lifecycle lib (`src/lib/testimonials/live-sessions.ts`) modeled on `src/lib/prayer/sessions.ts`; LiveKit token/invite/lifecycle routes modeled on `/api/prayer-circles/[id]/sessions/*`; a `TestimonialLiveRoom` component mirroring `prayer-circles/LiveRoom.tsx`.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest, `livekit-server-sdk` + `@livekit/components-react` (already deps from 16a), the 15c notifier, the `Follow` graph + `isBlockedEither`.

## Global Constraints
- Host-gated writes, fail-closed: a non-host / unknown id / wrong-state is `not_found` (no oracle), mirroring `prayer/sessions.ts`. Use conditional `updateMany` for start/end so two concurrent transitions can't both win.
- Friendship = MUTUAL `Follow` (A follows B AND B follows A). Invites require the target be the host's friend AND not `isBlockedEither(host, target)`. A non-friend/blocked/self invite is a fail-closed no-op; the route always returns `{ ok: true }` (no oracle), like 16a's invite.
- Token: host -> `canPublish: true`; invited watcher -> `canPublish: false`. Issued ONLY for a LIVE session to the host or an invitee (else 404). `503` when `!isLiveKitConfigured()`. The API secret never leaves the server (createAccessToken returns only the JWT). Participant name = public `displayName` only (never legal name/email).
- No plan-feature gate (testimonials are open to all signed-in members).
- Migration additive (strip the pgvector drop); residency-classify both new models REGIONAL; both DBs; never `migrate dev`. Plain ASCII.
- Postgres Docker `myvow-pg` on localhost:5433; shadow `myvow_shadow`. Integration tests: node env, repoint DATABASE_URL to myvow_test before importing `@/lib/prisma`, `export {}`; run with `--runInBand --testPathIgnorePatterns '\.claude/'`.

---

## Task 1: Schema + migration + residency
**Files:** Modify `prisma/schema.prisma`, `src/lib/residency/classification.ts`; Create migration `prisma/migrations/20261008150000_testimonial_live_session/migration.sql`; Test `__tests__/testimonial-live-schema.integration.test.ts`.

- [ ] **Step 1:** Add to `prisma/schema.prisma`:
```prisma
enum TestimonialSessionStatus { SCHEDULED LIVE ENDED }

model TestimonialLiveSession {
  id            String  @id @default(cuid())
  hostUserId    String
  host          User    @relation("TestimonialSessionHost", fields: [hostUserId], references: [id], onDelete: Cascade)
  coachProfileId String?
  coachProfile  CoachProfile? @relation(fields: [coachProfileId], references: [id], onDelete: SetNull)
  title         String?
  status        TestimonialSessionStatus @default(SCHEDULED)
  scheduledAt   DateTime?
  startedAt     DateTime?
  endedAt       DateTime?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  invites       TestimonialSessionInvite[]
  @@index([hostUserId, status])
  @@map("testimonial_live_sessions")
}

model TestimonialSessionInvite {
  id        String @id @default(cuid())
  sessionId String
  session   TestimonialLiveSession @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  userId    String
  user      User   @relation("TestimonialSessionInvitee", fields: [userId], references: [id], onDelete: Cascade)
  createdAt DateTime @default(now())
  @@unique([sessionId, userId])
  @@index([userId])
  @@map("testimonial_session_invites")
}
```
Add the User back-relations (`testimonialSessionsHosted`, `testimonialSessionInvites`) and the `CoachProfile` back-relation (`testimonialLiveSessions`). Classify both new models `'REGIONAL'` in `classification.ts`.

- [ ] **Step 2: Migration** (NOT `migrate dev`): `prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "postgresql://postgres:postgres@localhost:5433/myvow_shadow" --script > .../migration.sql`; delete any `sermon_chunks_embedding_idx` drop line.
- [ ] **Step 3: Apply** to myvow_test + byhigm via `migrate deploy`; `prisma generate`.
- [ ] **Step 4 (RED->GREEN):** schema integration test -- create a host User, a `TestimonialLiveSession`, a `TestimonialSessionInvite`; the `@@unique([sessionId,userId])` rejects a duplicate invite; an ENDED status persists.
- [ ] **Step 5:** `npx jest testimonial-live-schema --runInBand --testPathIgnorePatterns '\.claude/'`; `npx tsc --noEmit`; `migrate diff --exit-code` (only pgvector). Commit `feat(testimonials): live-session + invite models + migration`.

---

## Task 2: Lifecycle lib (`src/lib/testimonials/live-sessions.ts`)
**Files:** Create `src/lib/testimonials/live-sessions.ts`; Test `__tests__/testimonial-live-sessions.integration.test.ts`.
**Produces (mirror `src/lib/prayer/sessions.ts` shapes -- READ it first):**
- `type SessionResult = { ok: true; session } | { ok: false; reason: 'not_found' | 'bad_state' }`
- `scheduleSession(hostUserId, input: { coachProfileId?: string | null; title?: string | null; scheduledAt?: Date | null }): Promise<SessionResult>`
- `startSession(sessionId, hostUserId): Promise<SessionResult>`; `endSession(sessionId, hostUserId): Promise<SessionResult>`
- `inviteFriend(sessionId, hostUserId, targetUserId): Promise<{ ok: boolean }>`
- `canWatch(sessionId, userId): Promise<boolean>`

- [ ] **Step 1 (RED):** `__tests__/testimonial-live-sessions.integration.test.ts`:
  - schedule with a `coachProfileId` the host does NOT own -> not_found; with one they own -> ok; with null -> ok (platform session).
  - start: SCHEDULED->LIVE host-only; a non-host -> not_found; a second concurrent start -> one ok, one bad_state.
  - end: LIVE->ENDED host-only.
  - `inviteFriend`: a mutual-follow friend not blocked -> ok:true + a TestimonialSessionInvite row + notify called; a one-way follow (not mutual) -> ok:false, no row; a blocked pair -> ok:false; self -> ok:false.
  - `canWatch`: host true; invited user true; a stranger false.
- [ ] **Step 2: Implement.** Mirror `prayer/sessions.ts` host-gating + conditional updates. Friendship = mutual `Follow`: `const [a,b] = await Promise.all([prisma.follow.findFirst({where:{followerId:host, followingId:target}}), prisma.follow.findFirst({where:{followerId:target, followingId:host}})])` -> friends iff both exist (READ the `Follow` model at schema.prisma:5378 for the exact field names). Block check via `isBlockedEither` from `@/lib/social/block`. `inviteFriend` upserts the invite (unique sessionId+userId) and best-effort `notify(target, {category:'group', title:'You are invited to watch a testimony', message, link})`. coachProfileId ownership: `prisma.coachProfile.findFirst({ where:{ id: coachProfileId, userId: hostUserId }})` else not_found.
- [ ] **Step 3:** run + `tsc`. Commit `feat(testimonials): live-session lifecycle + friend-gated invite + canWatch`.

---

## Task 3: Routes (lifecycle + token + invite + list)
**Files:** Create `src/app/api/testimonials/live/route.ts` (POST schedule, GET list), `.../live/[id]/start/route.ts`, `.../[id]/end/route.ts`, `.../[id]/invite/route.ts`, `.../[id]/token/route.ts`; Test `__tests__/testimonial-live-routes.integration.test.ts`.
**Consumes:** Task 2 lib; `isLiveKitConfigured`/`createAccessToken`; `isBlockedEither`; `notify`.

- [ ] **Step 1 (RED):** route tests (mock the session like the existing testimonials/prayer route tests do):
  - `POST /api/testimonials/live` schedules (401 signed-out); `start`/`end` host-only (404 for non-host);
  - `GET /api/testimonials/live/[id]/token`: host -> `{url, token}` with a token encoding canPublish true; an invited watcher -> token with canPublish false; an uninvited user -> 404; not-LIVE -> 404; `503` when LiveKit env is unset (unset `LIVEKIT_*` in the test);
  - `POST .../invite` -> always `{ ok: true }`; notifies only a real friend.
- [ ] **Step 2: Implement.** Resolve the caller's userId the way the existing `/api/testimonials` route does (getServerSession + user lookup -- do NOT import the prayer-specific `currentUserId`; if a shared session helper exists, use it). Mirror 16a's token route: load the session, require LIVE + `canWatch`, 503 when unconfigured, issue `createAccessToken({ room: 'testimonial-' + sessionId, identity: userId, name: displayName, canPublish: isHost })`. Rate-limit invite (mirror 16a). Routes are thin wrappers over the Task-2 lib; map `not_found`->404, `bad_state`->409.
- [ ] **Step 3:** run + `tsc`. Commit `feat(testimonials): live-session routes (schedule/start/end/invite/token/list)`.

---

## Task 4: Live room + entry UI
**Files:** Create `src/components/testimonials/TestimonialLiveRoom.tsx` (`'use client'`, mirror `prayer-circles/LiveRoom.tsx`) + a `GoLiveTestimonial` entry (schedule/start + invite-friends picker) wired into the client testimonials surface (`src/app/client/dashboard/testimonials/page.tsx`); Test `__tests__/testimonial-live-room.test.tsx` (jsdom).
- [ ] **Step 1 (RED):** component test (mock fetch): the room fetches `GET .../token` and renders the LiveKit room on success; on a 503 it shows a graceful "live video isn't available right now" message; the go-live entry POSTs to schedule then start; the invite picker POSTs to invite.
- [ ] **Step 2: Implement.** Reuse the prayer `LiveRoom` shell (`@livekit/components-react` `LiveKitRoom` + `VideoConference` or the same primitives prayer uses -- READ prayer LiveRoom and copy its structure/props). The entry lists the caller's friends (mutual follow) for the invite picker. Keep it minimal.
- [ ] **Step 3:** run + `tsc`. Commit `feat(testimonials): live room + go-live/invite UI`.

---

## Final verification
- [ ] `npx jest testimonial-live --runInBand --testPathIgnorePatterns '\.claude/'` green; `npx tsc --noEmit` clean; `migrate diff --exit-code` only pgvector; migration on both DBs.
- [ ] Do NOT push. Controller merges to local main.

## Spec coverage
- models + migration (T1); host-gated lifecycle + friend-gated invite + canWatch (T2); routes incl. publish/subscribe token + 503 (T3); live room + entry UI (T4). 18c (egress/recording) out of scope.
