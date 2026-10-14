# Slice 18c -- LiveKit egress recording Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Checkbox steps.

**Goal:** When a host opts in, record their live testimonial session (LiveKit egress -> MP4 in the object-store bucket) and, on completion, auto-create a PENDING testimonial with the recording as its video. Graceful-disabled without LiveKit + object-store env.

**Architecture:** egress writes to the SAME S3 bucket the media service uses, at a `testimonial-video` media key, so the recording is a normal gated object served by `/api/media/objects/[id]` and reusing 18a's approval-gated read. `src/lib/testimonials/egress.ts` starts/stops egress and finalizes (mark READY + auto-create the testimonial); a signature-verified `POST /api/webhooks/livekit` calls finalize on `egress_ended`; the start/end routes wire it; a go-live checkbox opts in.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest, `livekit-server-sdk@2.19.1` (`EgressClient`, `EncodedFileOutput`, `EncodedFileType`, `S3Upload`, `WebhookReceiver`, `EgressStatus`), the `src/lib/storage` object store, 18a `createCoachTestimonial` + `testimonial-video` purpose, 18b `live-sessions.ts` + routes.

## Global Constraints
- Graceful-disabled: `isEgressConfigured() = isLiveKitConfigured() && objectStoreConfigured()`. False -> nothing records, 18b unchanged.
- Recording is OPT-IN (host `recordRequested`) and host-only. The recording is a `testimonial-video` object (owner = host, scopeId = host userId) -> private until the auto-created testimonial is APPROVED (platform) / published (coach), reusing 18a's `canReadMedia` gate. The LiveKit + S3 secrets never leave the server. The webhook is signature-verified (bad/absent signature -> 401). `finalizeRecording` is idempotent against duplicate webhooks.
- A recording failure must NEVER stop a session going live (best-effort, caught in the route).
- Migration additive (strip pgvector drop); model already REGIONAL; both DBs; never `migrate dev`. Plain ASCII.
- Postgres Docker `myvow-pg` on 5433; shadow `myvow_shadow`. Integration tests: node env, repoint DATABASE_URL to myvow_test before importing `@/lib/prisma`, `export {}`; `--runInBand --testPathIgnorePatterns '\.claude/'`.
- Tests MUST mock `EgressClient` and the object store (never hit a real LiveKit/S3). `livekit-server-sdk` is ESM; mock it with `jest.mock('livekit-server-sdk', ...)` the way other suites mock ESM deps (check an existing mock first).

---

## Task 1: Schema + egress config
**Files:** Modify `prisma/schema.prisma` (TestimonialLiveSession), `src/lib/testimonials/live-sessions.ts` (scheduleSession accepts recordRequested) + the POST schedule route; Create migration `prisma/migrations/20261008160000_testimonial_recording/migration.sql`, `src/lib/testimonials/egress.ts` (config only this task); Test `__tests__/testimonial-egress-config.test.ts` + extend a live-sessions/route test for recordRequested persistence.

- [ ] **Step 1:** Add to `TestimonialLiveSession`: `recordRequested Boolean @default(false)`, `egressId String?`, `recordingMediaId String?`. Migrate-diff -> migration.sql (strip pgvector drop); `migrate deploy` both DBs; `prisma generate`.
- [ ] **Step 2:** `scheduleSession(hostUserId, input)` input gains `recordRequested?: boolean` -> persisted on create (default false). The `POST /api/testimonials/live` route passes it through from the body (`recordRequested: z.boolean().optional()`).
- [ ] **Step 3:** Create `src/lib/testimonials/egress.ts` with ONLY the config helpers this task:
  - `export function isEgressConfigured(): boolean { return isLiveKitConfigured() && objectStoreConfigured() }`
  - `export function egressS3Upload(): S3Upload` -> `new S3Upload({ accessKey: cfg.accessKeyId, secret: cfg.secretAccessKey, bucket: cfg.bucket, region: cfg.region, endpoint: cfg.endpoint, forcePathStyle: cfg.forcePathStyle })` from `objectStoreConfigFromEnv()` (READ the installed `S3Upload` field names in `node_modules/@livekit/protocol` d.ts and match them exactly -- they may be `accessKey`/`secret` or `accessKeyId`/`secretAccessKey`).
- [ ] **Step 4 (RED->GREEN):** `__tests__/testimonial-egress-config.test.ts`: `isEgressConfigured()` true only when BOTH LiveKit env and object-store env are set (toggle env in the test, restore after); `egressS3Upload()` returns an S3Upload carrying the bucket/region/endpoint from env. Plus a recordRequested-persists assertion (schedule with recordRequested:true -> the row has it).
- [ ] **Step 5:** Run scoped + `tsc` + `migrate diff --exit-code` (only pgvector). Commit `feat(testimonials): recording columns + egress config (graceful-disabled)`.

---

## Task 2: Egress lib + route wiring
**Files:** Modify `src/lib/testimonials/egress.ts` (+ startSessionRecording/stopSessionRecording/finalizeRecording), the START + END routes; Test `__tests__/testimonial-egress.integration.test.ts`.
**Consumes:** T1 config; 18a `createCoachTestimonial` + `mediaKey`/`MEDIA_PURPOSES`; the object store (`objectStore()`), `EgressClient`.

- [ ] **Step 1 (RED):** `__tests__/testimonial-egress.integration.test.ts` (mock `EgressClient` via `jest.mock('livekit-server-sdk', ...)` returning a fake with `startRoomCompositeEgress`/`stopEgress` spies; use the real prisma against myvow_test; a fake/stub object store for `head`):
  - `startSessionRecording(session)`: creates a PENDING `testimonial-video` MediaObject (owner=host, scopeId=host id, key = `mediaKey({purpose:'testimonial-video', scopeId: hostUserId, objectId, extension:'mp4'})`); calls `startRoomCompositeEgress` with roomName `'testimonial-'+session.id` and an `EncodedFileOutput` whose `filepath` equals that key; persists `egressId` (from the fake EgressInfo) + `recordingMediaId` on the session.
  - `finalizeRecording(egressInfo)` with a completed status: finds the session by `egressId`, flips the MediaObject to READY, and creates a PENDING `Testimonial` (platform session, coachProfileId null: userId=host, body '', videoMediaId set, status PENDING) OR an unpublished `CoachTestimonial` (coach session: via `createCoachTestimonial({ profileId, body:'', authorLabel: host displayName, videoMediaId, isPublished:false })`). A SECOND `finalizeRecording` for the same session creates NO second testimonial (idempotent -- guard on recordingMediaId already READY + an existing testimonial referencing it).
  - a non-completed status -> no finalize.
- [ ] **Step 2: Implement** the three functions in `egress.ts`. `egressClient()` = `new EgressClient(process.env.LIVEKIT_URL!, process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!)`. Build `EncodedFileOutput` per the installed SDK shape (`new EncodedFileOutput({ fileType: EncodedFileType.MP4, filepath: key, output: { case: 's3', value: egressS3Upload() } })` -- VERIFY the `output` oneof shape against the d.ts; if it is an array/`StorageConfig`, match that). `finalizeRecording` idempotency: re-read the session + MediaObject; if the MediaObject is already READY and a testimonial already references it, return. For the host displayName use the public `User.displayName` only.
- [ ] **Step 3: Wire routes.** In the START route (`/api/testimonials/live/[id]/start`): after `startSession` ok, reload the session; if `session.recordRequested && isEgressConfigured()`, `try { await startSessionRecording(session) } catch (e) { console.warn('[egress] start failed') }` -- never fail the start. In the END route: after `endSession` ok, if `session.egressId`, `try { await stopSessionRecording(session) } catch {}`.
- [ ] **Step 4:** Run scoped + `tsc`. Commit `feat(testimonials): egress start/stop/finalize + auto-create pending testimonial`.

---

## Task 3: LiveKit egress webhook
**Files:** Create `src/app/api/webhooks/livekit/route.ts`; Test `__tests__/livekit-webhook.integration.test.ts`.
**Consumes:** T2 `finalizeRecording`; `WebhookReceiver`.

- [ ] **Step 1 (RED):** test: a request with a bad/absent `Authorization` signature -> 401 and `finalizeRecording` NOT called; a valid `egress_ended` event (sign the body with `WebhookReceiver`'s counterpart, or mock `WebhookReceiver.receive` to return a crafted event) -> `finalizeRecording` called with the egressInfo and 200; an unhandled event type -> 200 no finalize; when LiveKit is unconfigured -> 200 no-op (no throw). Mock `finalizeRecording` (spy) to assert routing.
- [ ] **Step 2: Implement.** Read the RAW body (`await req.text()`), get the `Authorization` header, `const receiver = new WebhookReceiver(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!)`, `const event = await receiver.receive(rawBody, authHeader)` (throws on bad signature -> catch -> 401). If `!isLiveKitConfigured()` return 200 immediately. On `event.event === 'egress_ended'` (and/or `egress_updated` with `event.egressInfo.status === EgressStatus.EGRESS_COMPLETE`) call `finalizeRecording(event.egressInfo)`. Always 200 for a verified event. `export const dynamic = 'force-dynamic'`; ensure the body is read raw (no prior JSON parse).
- [ ] **Step 3:** Run scoped + `tsc`. Commit `feat(testimonials): LiveKit egress webhook finalizes recordings`.

---

## Task 4: Go-live opt-in UI
**Files:** Modify `src/components/testimonials/GoLiveTestimonial.tsx`; Test extend `__tests__/testimonial-live-room.test.tsx`.
- [ ] **Step 1 (RED):** test: checking "Record this testimony" and starting sends `recordRequested: true` in the `POST /api/testimonials/live` body; unchecked sends false/omitted.
- [ ] **Step 2: Implement.** Add a labeled checkbox (default off) + the note "Your recording becomes a testimonial after review."; include `recordRequested` in the schedule POST body.
- [ ] **Step 3:** Run scoped + `tsc`. Commit `feat(testimonials): go-live record-this-testimony opt-in`.

---

## Final verification
- [ ] `npx jest testimonial-egress livekit-webhook testimonial-live --runInBand --testPathIgnorePatterns '\.claude/'` green; `npx tsc --noEmit` clean; `migrate diff --exit-code` only pgvector; migration both DBs.
- [ ] Do NOT push. Controller merges to local main.

## Spec coverage
- recording columns + config (T1); start/stop/finalize + auto-create PENDING testimonial + route wiring (T2); signature-verified webhook (T3); opt-in UI (T4). Reuses 18a gate; 16b (prayer recording) will reuse this egress.
