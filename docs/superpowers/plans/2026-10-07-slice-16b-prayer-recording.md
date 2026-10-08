# Slice 16b -- Prayer-circle recording Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Checkbox steps.

**Goal:** When the circle leader opts in, record a live prayer session via LiveKit egress (reusing 18c's machinery) and let circle members watch it for 7 days; auto-delete at 30 days. Graceful-disabled without LiveKit + object-store env.

**Architecture:** extract 18c's generic egress helpers into `src/lib/livekit/egress.ts` (shared); a parallel `src/lib/prayer/egress.ts` records to a member-gated `prayer-recording` object (room `prayer-<id>`); `canReadMedia` gates by circle membership + a 7-day window; `purgePrayerRecordings` deletes at 30 days; the single `/api/webhooks/livekit` routes finalize by room-name prefix. No prayer recording becomes a Testimonial.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest, `livekit-server-sdk@2.19.1`, the `src/lib/storage` object store, 16a prayer sessions, 18c egress.

## Global Constraints
- Strengthen, don't rebuild: 16a prayer sessions + 18c testimonial egress are unchanged except the helper EXTRACTION (behavior-identical; 18c tests must stay green) and the webhook room-prefix routing.
- Leader-gated, opt-in (`recordRequested`), best-effort (a recording failure NEVER blocks go-live).
- Playback is member-only within a 7-day window from `recordedAt`; 30-day auto-delete; NO public link. `canReadMedia` fail-closed (signed-out/non-member/expired -> false).
- Finalize is idempotent (atomic PENDING->READY `updateMany` claim in a `$transaction`). Secrets never leave the server; webhook signature-verified; 500-on-finalize-throw (LiveKit retry).
- Migration additive (strip pgvector drop); `PrayerCircleSession` already REGIONAL; both DBs; never `migrate dev`. Plain ASCII.
- Postgres Docker `myvow-pg` on 5433; shadow `myvow_shadow`. Integration tests: node env, repoint DATABASE_URL to myvow_test before importing `@/lib/prisma`, `export {}`; `--runInBand --testPathIgnorePatterns '\.claude/'`. Mock `livekit-server-sdk` (ESM) + object store; never hit real LiveKit/S3.

---

## Task 1: Extract shared egress helpers + schema + recordRequested
**Files:** Create `src/lib/livekit/egress.ts`; Modify `src/lib/testimonials/egress.ts` (re-import the 3 helpers), `prisma/schema.prisma` (PrayerCircleSession), `src/lib/prayer/sessions.ts` (scheduleSession + the schedule route `src/app/api/prayer-circles/[id]/sessions/route.ts`); Create migration `prisma/migrations/20261008170000_prayer_recording/migration.sql`; Test extend an existing prayer-sessions test for recordRequested.

- [ ] **Step 1: Extract.** Move `isEgressConfigured()`, `egressS3Upload()`, `egressClient()` verbatim from `src/lib/testimonials/egress.ts` into `src/lib/livekit/egress.ts` (exported). In `testimonials/egress.ts`, delete the local copies and `import { isEgressConfigured, egressS3Upload, egressClient } from '@/lib/livekit/egress'` (keep re-exporting `isEgressConfigured` if other files import it from testimonials/egress -- grep first; preserve all existing import paths by re-exporting what was public). Behavior identical.
- [ ] **Step 2: Verify 18c unaffected.** `npx jest testimonial-egress livekit-webhook --runInBand --testPathIgnorePatterns '\.claude/'` still green; `npx tsc --noEmit` clean.
- [ ] **Step 3: Schema.** Add to `PrayerCircleSession`: `recordRequested Boolean @default(false)`, `egressId String?`, `recordingMediaId String?`, `recordedAt DateTime?`. Migrate-diff -> migration.sql (strip pgvector drop); `migrate deploy` both DBs; `prisma generate`.
- [ ] **Step 4: recordRequested.** `scheduleSession` in `prayer/sessions.ts` accepts `recordRequested?: boolean` -> persisted (default false). READ it first (it is leader-gated; keep that). The schedule route body schema gains `recordRequested: z.boolean().optional()` passed through.
- [ ] **Step 5 (RED->GREEN):** extend a prayer-sessions integration test: `scheduleSession(circleId, leaderId, scheduledAt, { recordRequested:true })` (match the real signature) -> row has recordRequested true; default false.
- [ ] **Step 6:** run prayer-sessions + 18c suites + `tsc` + `migrate diff --exit-code` (only pgvector). Commit `feat(prayer-recording): extract shared egress helpers + recording columns + recordRequested`.

---

## Task 2: prayer-recording media purpose + read gate + retention
**Files:** Modify `src/lib/storage/media-policy.ts`, `src/lib/storage/media-service.ts` (`canReadMedia` + a `purgePrayerRecordings`), `src/app/api/cron/media-cleanup/route.ts` (call the purge); Test `__tests__/prayer-recording-media.integration.test.ts`.

- [ ] **Step 1: Purpose.** Add `'prayer-recording'` to the `MediaPurpose` union + a MEDIA_PURPOSES entry: prefix `prayer-recordings`, types mp4/webm/mov, `defaultMaxBytes 1024*1024*1024`, env `MEDIA_MAX_PRAYER_RECORDING_BYTES`, scope `author`.
- [ ] **Step 2: Read gate.** In `canReadMedia`, add a branch (after the status!=READY and owner checks, alongside the others):
```ts
  if (media.purpose === 'prayer-recording') {
    const session = await prisma.prayerCircleSession.findFirst({
      where: { recordingMediaId: media.id },
      select: { recordedAt: true, circleId: true, circle: { select: { leaderUserId: true } } },
    })
    if (!session?.recordedAt) return false
    if (Date.now() >= session.recordedAt.getTime() + 7 * 24 * 60 * 60 * 1000) return false // 7-day window
    if (!viewer) return false
    if (session.circle.leaderUserId === viewer.userId) return true
    const member = await prisma.prayerCircleMembership.findUnique({
      where: { circleId_userId: { circleId: session.circleId, userId: viewer.userId } },
      select: { id: true },
    })
    return Boolean(member)
  }
```
- [ ] **Step 3: Retention.** Add `purgePrayerRecordings(store = objectStore(), now = Date.now())` mirroring `purgeStalePendingUploads`: find sessions with `recordedAt < new Date(now - 30*24*60*60*1000)` and a non-null `recordingMediaId`; for each, `store.delete(media.key)` (best-effort), delete the MediaObject, and null the session's `recordingMediaId`. Call it from `src/app/api/cron/media-cleanup/route.ts` next to the existing purge (READ that route and match its style/auth).
- [ ] **Step 4 (RED->GREEN):** `__tests__/prayer-recording-media.integration.test.ts`: create a circle + leader + a member + a non-member; a READY prayer-recording MediaObject referenced by a session with `recordedAt = now`. Assert `canReadMedia`: member -> true; leader -> true; non-member -> false; signed-out (null) -> false; a session `recordedAt = now - 8 days` -> member false (window closed); no recordedAt -> false. `purgePrayerRecordings` with a session `recordedAt = now - 31 days` deletes the object + nulls recordingMediaId; a 10-day-old one is kept.
- [ ] **Step 5:** run + `tsc`. Commit `feat(prayer-recording): media purpose + member/7-day read gate + 30-day purge`.

---

## Task 3: prayer egress lib + route wiring + webhook routing
**Files:** Create `src/lib/prayer/egress.ts`; Modify the prayer session START route (`.../sessions/[sessionId]/start/route.ts`) + END route (`.../end/route.ts`), `src/app/api/webhooks/livekit/route.ts`; Test `__tests__/prayer-egress.integration.test.ts` + extend `__tests__/livekit-webhook.integration.test.ts`.
**Consumes:** T1 shared helpers; 18c pattern.

- [ ] **Step 1 (RED):** `prayer-egress.integration.test.ts` (mock `livekit-server-sdk` EgressClient+RoomServiceClient; real prisma): `startPrayerRecording(session)` creates a PENDING `prayer-recording` MediaObject (owner=leader, scopeId=circleId, key contains objectId), calls `createRoom({name:'prayer-<id>'})` before `startRoomCompositeEgress('prayer-<id>', EncodedFileOutput whose filepath===key)`, persists egressId+recordingMediaId; `finalizePrayerRecording(info)` on EGRESS_COMPLETE atomically flips the object READY + sets `recordedAt` in one `$transaction`, idempotent under two concurrent finalizes (exactly one READY+recordedAt, no throw), creates NO Testimonial; a non-complete status -> no finalize; missing size (no head, no webhook size) -> stays PENDING.
- [ ] **Step 2: Implement `prayer/egress.ts`** mirroring `testimonials/egress.ts` (import the shared helpers from `@/lib/livekit/egress`; `mediaKey({purpose:'prayer-recording', scopeId: circleId, objectId, extension:'mp4'})`; leader = `prayer.leaderUserId`). finalize sets `recordedAt: new Date()` on the session inside the claim txn. No testimonial.
- [ ] **Step 3: Wire routes.** START route: after `startSession` ok, reload the session (+circle for leader), if `recordRequested && isEgressConfigured()` -> `try { await startPrayerRecording(session) } catch { console.warn('[prayer-egress] start failed', ...) }`. END route: if `egressId` -> `try { await stopPrayerRecording(session) } catch {}`. READ the existing start/end routes (they use `startSession`/`endSession` from `prayer/sessions.ts` + a leader gate) and add the wiring after the ok path.
- [ ] **Step 4: Webhook routing.** In `/api/webhooks/livekit/route.ts`, route finalize by `info.roomName`: starts with `'testimonial-'` -> the testimonial `finalizeRecording(info)`; starts with `'prayer-'` -> `finalizePrayerRecording(info)` (import from `@/lib/prayer/egress`); else 200 no-op. Keep signature-verify/401/unconfigured-200/500-on-throw. Extend the webhook test: a `prayer-...` roomName routes to the prayer finalizer (spy); `testimonial-...` still routes to the testimonial one.
- [ ] **Step 5:** run prayer-egress + livekit-webhook + testimonial-egress + `tsc`. Commit `feat(prayer-recording): egress lib + start/end wiring + webhook room routing`.

---

## Task 4: Leader record opt-in + circle Recordings UI
**Files:** Modify the prayer go-live control (`src/components/prayer-circles/ScheduleSession.tsx` and/or `PrayerCirclesHub.tsx` / `LiveRoom.tsx` -- READ to find where a session is scheduled/started) + the circle page to add a Recordings list; Test `__tests__/prayer-recording-ui.test.tsx` (jsdom).
- [ ] **Step 1 (RED):** component test (mock fetch): the schedule/go-live control has a "Record this session" checkbox (default off) whose value posts as `recordRequested`; a "Recordings" list renders a `<video src="/api/media/objects/<id>">` for a session with a READY in-window recording and renders nothing for a session without one.
- [ ] **Step 2: Implement.** Add the opt-in checkbox (default off) to wherever the leader schedules/starts a session, sending `recordRequested`. Add a Recordings section to the circle view listing the circle's sessions that carry a `recordingMediaId` (the server-side data for the circle page should include recordingMediaId + recordedAt; filter to within 7 days when rendering). Member-gated by the existing circle-access gate; the media route enforces the real gate regardless.
- [ ] **Step 3:** run + `tsc`. Commit `feat(prayer-recording): leader record opt-in + circle recordings list`.

---

## Final verification
- [ ] `npx jest prayer-egress prayer-recording prayer-sessions testimonial-egress livekit-webhook --runInBand --testPathIgnorePatterns '\.claude/'` green; `npx tsc --noEmit` clean; `migrate diff --exit-code` only pgvector; migration both DBs.
- [ ] Do NOT push. Controller merges to local main.

## Spec coverage
- shared extract + columns + recordRequested (T1); prayer-recording purpose + member/7-day read gate + 30-day purge (T2); prayer egress + wiring + webhook routing (T3); opt-in + recordings UI (T4). Reuses 18c; 18c + 16a behavior preserved.
