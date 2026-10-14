# Slice 16b -- Prayer-circle recording (LiveKit egress) + 7-day member watch / 30-day delete

**Date:** 2026-10-08
**Read first:** Slice 16a (`PrayerCircle`/`PrayerCircleSession`, `src/lib/prayer/sessions.ts`, the
`/api/prayer-circles/[id]/sessions/*` routes incl. start/end/token), Slice 18c egress
(`src/lib/testimonials/egress.ts`, `POST /api/webhooks/livekit`), the object store
(`src/lib/storage/{media-policy,media-service,object-store}.ts`; `canReadMedia`, `mediaKey`,
`purgeStalePendingUploads` sweeper pattern), `src/lib/livekit/livekit.ts`.

Last slice of Phase 2. Reuses 18c's egress mechanism for prayer circles. 16a made prayer sessions live
(ephemeral); 16b records an opted-in session and lets circle members watch it for 7 days.

## Owner decisions
- Record only when the circle LEADER opts in per session ("record this session").
- The recording is watchable by CIRCLE MEMBERS for 7 days after the session, then no longer watchable; the
  file is auto-deleted at 30 days. NO public/shareable link (prayer content is member-private).

## Reuse vs 18c
The generic egress plumbing is shared; the persistence target + read gate differ (a prayer recording stays a
member-gated media object -- it does NOT become a Testimonial).

## What ships

### 1. Shared egress helpers (extract, no behavior change)
Move `isEgressConfigured()`, `egressS3Upload()`, `egressClient()` from `src/lib/testimonials/egress.ts` into
`src/lib/livekit/egress.ts`; `testimonials/egress.ts` re-imports them (18c behavior + tests unchanged). Prayer
egress imports from `livekit/egress.ts`.

### 2. Models (columns on `PrayerCircleSession`; no new model)
`recordRequested Boolean @default(false)`, `egressId String?`, `recordingMediaId String?`,
`recordedAt DateTime?` (set when egress finalizes). One recording per session. Migration additive, both DBs.
(Model already REGIONAL.)

### 3. `prayer-recording` media purpose + read gate + retention
- Add `prayer-recording` to `MEDIA_PURPOSES` (`media-policy.ts`): prefix `prayer-recordings`, types
  `video/mp4|webm|quicktime`, ~1GB max, env `MEDIA_MAX_PRAYER_RECORDING_BYTES`, scope `author` (the MediaObject
  is created server-side by egress; scopeId = the circle id for convenience -- there is no browser upload path,
  so `assertCanUploadTo`'s author branch is never exercised for it).
- `canReadMedia` branch for `prayer-recording`: the recording is readable only when ALL hold: the referencing
  `PrayerCircleSession` (found by `recordingMediaId`) exists and has `recordedAt`, `now < recordedAt + 7 days`
  (watch window), and the viewer is a MEMBER of that session's circle (a `PrayerCircleMembership` row) OR the
  circle leader. A signed-out viewer, a non-member, or a recording past its 7-day window -> false. (The
  MediaObject owner is the leader, who is covered by the leader clause; the owner-always short-circuit means the
  leader is not window-limited -- an accepted minor leniency.)
- `purgePrayerRecordings(now)`: delete the object + null the session's `recordingMediaId` for every session whose
  `recordedAt < now - 30 days`. Mirror `purgeStalePendingUploads`; it is called by the same sweeper mechanism
  (document where that runs; wire it alongside the existing purge).

### 4. Prayer egress lib -- `src/lib/prayer/egress.ts` (mirror 18c, prayer target)
- `startPrayerRecording(session)`: create a PENDING `prayer-recording` MediaObject (ownerUserId = circle leader,
  scopeId = circleId, key = `mediaKey({ purpose:'prayer-recording', scopeId: circleId, objectId, extension:'mp4' })`),
  `RoomServiceClient.createRoom({ name: 'prayer-' + session.id })`, then
  `egressClient().startRoomCompositeEgress('prayer-'+session.id, EncodedFileOutput(MP4 -> egressS3Upload()))`,
  persist `egressId` + `recordingMediaId` on the session. Best-effort (caller catches; never blocks go-live).
- `stopPrayerRecording(session)`: `egressClient().stopEgress(session.egressId)`.
- `finalizePrayerRecording(info)`: find the session by `egressId`; only on `EGRESS_COMPLETE` and with a usable
  size (webhook `fileResults[0].size` preferred, else `head()`); in ONE `$transaction`, atomically claim via
  `updateMany({ where:{ id: recordingMediaId, status:'PENDING' }, data:{ status:'READY', sizeBytes } })` (count
  0 -> return, idempotent) and set `recordedAt = now` on the session. No testimonial is created.

### 5. Webhook routing
`POST /api/webhooks/livekit` currently calls the testimonial `finalizeRecording`. Route by the egress room name
(`info.roomName`): `testimonial-*` -> testimonial `finalizeRecording`; `prayer-*` -> `finalizePrayerRecording`;
anything else -> 200 no-op. Signature verification, 401, unconfigured-200, and 500-on-throw (for LiveKit retry)
all unchanged.

### 6. Lifecycle wiring + UI
- `scheduleSession` (prayer `sessions.ts`) + the schedule route accept `recordRequested?: boolean` and persist it.
- The prayer session START route: after `startSession` ok, if `session.recordRequested && isEgressConfigured()`,
  `startPrayerRecording` best-effort. The END route: if `session.egressId`, `stopPrayerRecording` best-effort.
- UI: the leader's go-live control gains a "Record this session" opt-in (default off). The circle page gains a
  "Recordings" section listing the circle's sessions that have a READY recording still inside its 7-day window,
  each a member-gated `<video src="/api/media/objects/<recordingMediaId>">`. Non-members / expired -> not shown
  (and the media route 404s via the gate).

## No hard-coding / privacy / safety
Leader-gated recording, opt-in, member-only playback within a 7-day window, 30-day auto-delete, no public link.
The LiveKit + S3 secrets never leave the server; the webhook is signature-verified; finalize is idempotent
(atomic claim). `canReadMedia` fail-closed (signed-out/non-member/expired -> false). Plain ASCII only.

## Tests
- shared extract: 18c egress + webhook suites still green after the move.
- schema + recordRequested persists; migration additive both DBs.
- `canReadMedia('prayer-recording')`: a member inside 7 days -> true; a non-member -> false; signed-out -> false;
  past 7 days -> false (member); a session with no recordedAt -> false. `purgePrayerRecordings` deletes + nulls
  only sessions older than 30 days.
- `startPrayerRecording` creates a PENDING prayer-recording object + calls createRoom('prayer-<id>') before
  egress + stores egressId/recordingMediaId; `finalizePrayerRecording` atomically flips READY + sets recordedAt,
  idempotent under concurrent webhooks; no testimonial created.
- webhook routes `prayer-*` roomName to `finalizePrayerRecording` and `testimonial-*` to the testimonial one;
  unknown prefix -> 200 no-op; signature + 500-on-throw unchanged.
- UI: the record opt-in sends recordRequested; the Recordings list shows a member a within-window recording and
  hides an expired one.

## Not in scope
Shareable/public watch links, transcoding/thumbnails, per-recording titles/descriptions, editing recordings,
live-streaming to external platforms. (Testimonial egress from 18c is unchanged except the helper extraction +
the webhook routing.)
