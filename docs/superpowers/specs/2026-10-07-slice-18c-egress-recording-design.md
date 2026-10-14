# Slice 18c -- LiveKit egress: persist a live testimonial recording

**Date:** 2026-10-08
**Read first:** Slice 18b (`TestimonialLiveSession`, `src/lib/testimonials/live-sessions.ts`, the
`/api/testimonials/live/*` routes), Slice 18a (`testimonial-video` media purpose + approval-gated read +
`createCoachTestimonial`), the object store (`src/lib/storage/object-store.ts` -- S3-based,
`objectStoreConfigFromEnv`/`objectStoreConfigured`, `mediaKey`), `src/lib/livekit/livekit.ts`,
`livekit-server-sdk` (`EgressClient`, `RoomCompositeEgressRequest`, `EncodedFileOutput`, `S3Upload`,
`EgressInfo`, `EgressStatus`, `WebhookReceiver`).

Third/last sub-slice of Slice 18. 18b made live sessions ephemeral; 18c records them. Once this ships, Slice
16b (prayer-circle recording) is "apply the same egress to prayer circles."

## Owner decisions
- Record only when the HOST opts in per session ("record this testimony").
- On completion, AUTO-CREATE a PENDING testimonial (platform `Testimonial`, or `CoachTestimonial` held
  unpublished when the session was a coach one) with the recording as its video -> the existing
  approval -> wall/profile + 18a approval-gated playback.
- Permanent subject to approval (no watch-window/retention clock -- that was prayer-specific).

## Graceful-disabled
`isEgressConfigured()` = `isLiveKitConfigured() && objectStoreConfigured()`. When false, nothing records and
18b behaves exactly as today. Egress output is written to the SAME S3 bucket the object store uses (built from
`objectStoreConfigFromEnv`), so the recorded file is a normal `testimonial-video` object served by
`/api/media/objects/[id]`. ACTION for the owner to actually record: run a LiveKit egress service and set
`LIVEKIT_*` + `OBJECT_STORE_*` (already the media env).

## What ships (18c)

### 1. Schema -- columns on `TestimonialLiveSession`
`recordRequested Boolean @default(false)`, `egressId String?`, `recordingMediaId String?`. Additive migration,
both DBs. (Model already REGIONAL.)

### 2. Egress config + lib -- `src/lib/testimonials/egress.ts`
- `isEgressConfigured(): boolean`.
- `egressS3Upload()`: build a LiveKit `S3Upload` from `objectStoreConfigFromEnv()` (bucket/region/endpoint/
  accessKey/secret/forcePathStyle). The server secret never leaves the server.
- `startSessionRecording(session): Promise<void>` (best-effort; throws are caught by the caller): create a
  `testimonial-video` `MediaObject` (ownerUserId = host, scopeId = host userId, status PENDING,
  key = `mediaKey({ purpose:'testimonial-video', scopeId: hostUserId, objectId, extension:'mp4' })`,
  contentType `video/mp4`), then `EgressClient.startRoomCompositeEgress('testimonial-'+session.id,
  { file: new EncodedFileOutput({ fileType: MP4, filepath: key, output: { case:'s3', value: egressS3Upload() }})})`;
  persist `egressId` + `recordingMediaId` on the session.
- `stopSessionRecording(session)`: `EgressClient.stopEgress(session.egressId)` (best-effort).
- `finalizeRecording(egressInfo): Promise<void>`: find the session by `egressId`; only when the egress is in a
  completed state. `head()` the object for the real size; set the `MediaObject` to READY (with size). Then
  AUTO-CREATE the testimonial: if `session.coachProfileId` -> `createCoachTestimonial({ profileId,
  body:'', authorLabel: host displayName, videoMediaId: recordingMediaId, isPublished: false })` (18a helper --
  it re-validates video owner/purpose/READY, so set READY first); else a platform `Testimonial`
  (userId = host, authorDisplayName = host displayName, body '', `videoMediaId`, status PENDING). Idempotent:
  if the session already has a testimonial for this recording, do nothing (guard on a second webhook).

### 3. Wire into the lifecycle (in the ROUTES, not the core lib)
- The START route: after `startSession` returns ok, if `session.recordRequested && isEgressConfigured()`,
  `await startSessionRecording(session)` wrapped best-effort (a recording failure must NOT stop the session
  going live -- log and continue).
- The END route: after `endSession` ok, if `session.egressId`, `stopSessionRecording(session)` best-effort
  (the webhook does the finalize; stop just ends it promptly).
- `scheduleSession` (live-sessions.ts) + the POST schedule route accept `recordRequested?: boolean` and persist it.

### 4. Webhook -- `POST /api/webhooks/livekit`
`WebhookReceiver(LIVEKIT_API_KEY, LIVEKIT_API_SECRET).receive(rawBody, authHeader)` verifies the LiveKit
signature (a bad/absent signature -> 401; never trust the body otherwise). On `egress_ended` (or
`egress_updated` with `EGRESS_COMPLETE`), call `finalizeRecording(event.egressInfo)`. Always 200 on a verified
event (even an unhandled type). When LiveKit is unconfigured, 200 no-op. The route reads the RAW body (not
parsed JSON) for signature verification.

### 5. UI
`GoLiveTestimonial` gains a "Record this testimony" checkbox; its value is sent as `recordRequested` to
`POST /api/testimonials/live`. A short note: "Your recording becomes a testimonial after review." Nothing else
changes in the live room.

## No hard-coding / privacy / safety
Recording is opt-in and host-only. The egress writes to the same gated `testimonial-video` object, so the
recording is private (owner-only) until the auto-created testimonial is APPROVED (platform) or published
(coach) -- reusing 18a's read gate exactly. The LiveKit API secret and the S3 secret never leave the server;
the webhook is signature-verified. The auto-created testimonial carries only the public `displayName`.
`finalizeRecording` is idempotent against duplicate webhooks. Plain ASCII only.

## Tests
- `isEgressConfigured` true only when both LiveKit + object store env are set; `egressS3Upload` maps the config
  fields correctly.
- `startSessionRecording` (mock `EgressClient` + a fake object store/prisma): creates a PENDING
  `testimonial-video` MediaObject, calls startRoomCompositeEgress with `room: 'testimonial-<id>'` and the
  `filepath` = the media key, and stores `egressId`/`recordingMediaId`; a throw is swallowed by the route wiring
  (the session still goes LIVE).
- `finalizeRecording`: on a completed egress, flips the MediaObject to READY and creates a PENDING `Testimonial`
  (platform session) / an unpublished `CoachTestimonial` (coach session) with `videoMediaId` set; a second call
  for the same session is a no-op (idempotent).
- Webhook: a bad signature -> 401 and no finalize; a valid `egress_ended` -> finalize called; unconfigured
  LiveKit -> 200 no-op.
- Route wiring: start triggers recording only when `recordRequested && isEgressConfigured()`; end stops it; a
  recording error does not fail the start.
- UI: the checkbox sends `recordRequested: true`.

## Not in scope
Re-encoding/transcoding, thumbnails, multiple output formats, a retention/expiry clock, live-streaming to
external platforms, prayer-circle recording (that is 16b, which reuses this egress). Server-side auto-end of an
abandoned LIVE session (separate).
