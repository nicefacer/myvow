# Slice 18b -- Live testimonial sessions (LiveKit) + invite-friends-to-watch

**Date:** 2026-10-08
**Read first:** Slice 16a prayer-circle live sessions (`src/lib/prayer/sessions.ts`, the
`/api/prayer-circles/[id]/sessions/*` routes incl. `token` + `invite`, `src/components/prayer-circles/LiveRoom.tsx`),
`src/lib/livekit/livekit.ts` (`isLiveKitConfigured`, `createAccessToken`), Slice 18a (the testimonial models +
media), the 15c notifier, the Slice-14/15 friends graph + `isBlockedEither`.

Second of three sub-slices of Slice 18. 18a added video upload + link-stripping. This 18b adds a LIVE
testimonial session (a LiveKit room the host records their testimony in, with invited friends watching).
18c will add egress to persist the recording. 18b sessions are EPHEMERAL -- nothing is saved here.

## Owner decisions (carried)
- Live testimonial sessions for BOTH the platform wall AND coach testimonials (a session is marked platform or
  coach-storefront via an optional coach profile link).
- Invite FRIENDS to watch (the host's friends, not the public).
- Graceful-disabled: when `LIVEKIT_*` is unset, sessions still schedule but the live room returns 503 (mirrors 16a).

## What ships (18b)

### 1. Models
- `enum TestimonialSessionStatus { SCHEDULED LIVE ENDED }`.
- `TestimonialLiveSession`: `id, hostUserId (FK User), coachProfileId (FK CoachProfile?, null = platform wall
  session; set = a coach-storefront session, and the host MUST own that profile), title (String?),
  status (default SCHEDULED), scheduledAt (DateTime?), startedAt (DateTime?), endedAt (DateTime?),
  createdAt, updatedAt`. Index `(hostUserId, status)`. The LiveKit room name is derived as
  `testimonial-<id>` (never stored secret). (18c adds recording columns.)
- `TestimonialSessionInvite`: `id, sessionId (FK TestimonialLiveSession, cascade), userId (FK User, the invited
  watcher), createdAt`. `@@unique([sessionId, userId])`. Index `(userId)`.
- Both new models residency-classified REGIONAL. Migration additive; both DBs.

### 2. Lifecycle lib -- `src/lib/testimonials/live-sessions.ts` (mirror `prayer/sessions.ts`)
Host-gated, fail-closed (`not_found` indistinguishable from "no such thing" so ids can't be probed),
conditional `updateMany` so two concurrent transitions cannot both win:
- `scheduleSession(hostUserId, { coachProfileId?, title?, scheduledAt? })`: if `coachProfileId` given, the
  host must own that `CoachProfile` (else not_found). Creates a SCHEDULED session.
- `startSession(sessionId, hostUserId)`: SCHEDULED -> LIVE (startedAt now), host-only.
- `endSession(sessionId, hostUserId)`: LIVE -> ENDED (endedAt now), host-only.
- `inviteFriend(sessionId, hostUserId, targetUserId)`: host-only; the target MUST be the host's FRIEND (reuse
  the existing friends-graph predicate -- the implementer greps for the mutual-friend/friendship helper used by
  FriendsHub; there is one from Slice 14/15) and NOT blocked either way (`isBlockedEither`). Upserts a
  `TestimonialSessionInvite` and best-effort `notify(target, category 'group', ... link to watch)`. A
  non-friend / blocked / self target -> a fail-closed no-op result (no oracle).
- `canWatch(sessionId, userId): boolean` resolver: true for the host, or a user with a
  `TestimonialSessionInvite` row. Used by the token route.

### 3. Routes (mirror 16a; `src/app/api/testimonials/live/...`)
- `POST /api/testimonials/live` -> schedule (body `{ coachProfileId?, title?, scheduledAt? }`). Auth required.
- `POST /api/testimonials/live/[id]/start`, `.../end` -> host-only lifecycle (404 for non-host).
- `POST /api/testimonials/live/[id]/invite` -> body `{ userId }`; host invites a friend (rate-limited; never
  reveals whether the target exists / is a friend -- always `{ ok: true }`, matching 16a's invite).
- `GET /api/testimonials/live/[id]/token` -> a short-lived LiveKit JWT. The HOST gets `canPublish: true`; an
  invited watcher gets `canPublish: false` (watch-only). Only when the session is LIVE and the caller
  `canWatch`; otherwise 404. `503` when `!isLiveKitConfigured()`. Returns `{ url: LIVEKIT_URL, token }`. Uses
  only the public `displayName` for the participant name (never legal name/email) -- mirror 16a's name resolution.
- `GET /api/testimonials/live` -> the caller's sessions (hosted) + sessions they're invited to.
No plan-feature gate (testimonials are open to all signed-in members, unlike prayer_circles).

### 4. UI
- A `TestimonialLiveRoom` client component (reuse/mirror `prayer-circles/LiveRoom.tsx` with `@livekit/components-react`):
  fetches the token, renders the room; a 503 shows a graceful "live video isn't available right now" message.
- A "Record a live testimonial" entry in the client testimonials surface (schedule / go-live + an invite-friends
  picker drawn from the caller's friends) and, for a coach, the same from their storefront context
  (coachProfileId set). An invited watcher sees a "Watch" entry that opens the room read-only.
- Keep it minimal: reuse the prayer-circle LiveRoom shell; do not build a bespoke A/V UI.

## No hard-coding / privacy / safety
Host-gated writes; the LiveKit API secret never leaves the server (only the signed JWT); watchers are
publish:false. Invites are friend-gated + block-checked and reveal nothing about the target (always ok:true).
Token issued only for a LIVE session to the host or an invitee; everything else 404. 503 (not a crash) when
LiveKit is unconfigured. Only public `displayName` is used as the participant name. Plain ASCII only.

## Tests
- Lifecycle: schedule (coachProfileId ownership enforced), start SCHEDULED->LIVE (host-only; non-host
  not_found; double-start can't both win), end LIVE->ENDED; `canWatch` true for host + invitee, false otherwise;
  `inviteFriend` rejects a non-friend / blocked / self (no-op) and upserts for a real friend.
- Routes: token returns canPublish true for host, false for an invited watcher, 404 for an uninvited user,
  404 when not LIVE, 503 when LiveKit unconfigured (unset env in the test); invite always returns ok:true and
  only notifies a real friend; start/end are host-only (404 otherwise).
- Component: the live room renders the token flow (mock fetch) and shows the 503 graceful message when the
  token endpoint returns 503.

## Not in scope (18c)
Recording/egress (no bytes are saved in 18b -- the session is ephemeral); turning a recording into a
Testimonial/CoachTestimonial with a watch link; 7-day/30-day retention. A bespoke A/V UI. Public (non-friend)
watching.
