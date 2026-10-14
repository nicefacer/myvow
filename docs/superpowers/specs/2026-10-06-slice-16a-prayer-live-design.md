# Slice 16a — Prayer Circles live sessions (LiveKit, self-hostable)

**Date:** 2026-10-06
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 16), 15c-1 (notifier). First half of Slice 16; 16b adds
recording/egress + the 7-day watch link / 30-day archive.

## Principle: strengthen Prayer Circle v1
v1 stays: `PrayerCircle` (leader, isPublished, memberships, posts), `/api/prayer-circles` (list/join/posts/detail),
`PrayerCirclesHub` (plan-gated). 16a adds live sessions, a member cap, a leader reward, invites, and a feed.

## Owner decisions
- Build on **LiveKit, self-hostable** (open-source), env-keyed; unset env -> live disabled gracefully.
- Recording/replay (7-day watch link, 30-day archive) is **deferred to 16b**.
- Leader reward at 100 members = a **"100 Circle" recognition badge** (existing badge system) + admin
  notification. No money.

## What ships

### 1. LiveKit integration (server token mint + client room)
- Deps: `livekit-server-sdk` (server token/room) and `@livekit/components-react` + `livekit-client` (client room UI).
- `src/lib/livekit/livekit.ts`: `isLiveKitConfigured()` (all of `LIVEKIT_URL`, `LIVEKIT_API_KEY`,
  `LIVEKIT_API_SECRET` present); `createAccessToken({ room, identity, name, canPublish }): Promise<string>`
  (AccessToken with a VideoGrant: roomJoin, room, canPublish, canSubscribe, canPublishData for chat). Lazy; never
  throws when unconfigured (callers check `isLiveKitConfigured()` first and return a "not configured" response).
- No LiveKit secret ever reaches the client; only the minted JWT + `LIVEKIT_URL` (served by the join route).
- Keys documented (one-time): self-host LiveKit or a LiveKit Cloud project -> the three env vars. Not committed.

### 2. Sessions + scheduling
- `PrayerCircleSession` model: `id, circleId (FK, cascade), scheduledAt, status (enum PrayerSessionStatus
  SCHEDULED|LIVE|ENDED default SCHEDULED), startedAt?, endedAt?, createdAt, updatedAt`. Index `(circleId, scheduledAt)`.
- Routes (all circle-membership gated; non-member/non-leader -> 404):
  - `POST /api/prayer-circles/[id]/sessions` (LEADER only) schedule `{ scheduledAt }`.
  - `POST /api/prayer-circles/[id]/sessions/[sessionId]/start` (leader) -> status LIVE, startedAt=now.
  - `POST .../[sessionId]/end` (leader) -> status ENDED, endedAt=now.
  - `GET /api/prayer-circles/[id]/sessions/[sessionId]/token` (member of the circle, session must be LIVE):
    if `!isLiveKitConfigured()` -> 503 `{ error: 'Live video is not configured' }`; else return
    `{ url: LIVEKIT_URL, token: createAccessToken({...}) }` for room `prayer-<sessionId>`. Leader + members may
    publish audio/video + data (chat). 404 for a non-member or a non-LIVE session.

### 3. Max 100 cap
Join (`/api/prayer-circles/[id]/join`) enforces: a circle may have at most 100 members; the 101st gets a clear
"This prayer circle is full (100 members)" message (409). Leaders/existing members unaffected.

### 4. Leader reward at 100
On the join that makes the circle reach exactly 100 members: award the circle's leader the **"100 Circle"**
badge (seeded `Badge` row, stable key e.g. `circle-100`; award a `UserBadge`, idempotent on the
`[userId,badgeId]` unique) and `notifyMany(adminIds, { category: 'announcements'|'group', title: '100 Circle
reached', ... })`. Best-effort; never blocks the join. No-op if there is no leader.

### 5. Invite friends
`POST /api/prayer-circles/[id]/invite { userId }` (member-only): notify that friend (category `group` or a new
`prayer` category? reuse `group`) with a link to the circle. No PII beyond the notice content.

### 6. 30-day activity feed + join page
The circle detail surfaces recent activity (posts + sessions) within 30 days and, when a session is LIVE, a
"Join live" control that opens the LiveKit room (client component using the token route). When live is
unconfigured, the control is disabled with a hint.

## Migration
`20261006180000_prayer_sessions` — `PrayerCircleSession` + `PrayerSessionStatus` enum; seed the `circle-100`
`Badge` row (idempotent, via the seed, not the migration). Hand-written (migrate-diff shape, strip pgvector
drop); residency-classify `PrayerCircleSession`; apply both DBs.

## No hard-coding / privacy
LiveKit keys from env, read lazily; the API secret NEVER sent to the client (only a minted JWT). Session token
route gated to circle members + a LIVE session (404 otherwise). Cap + reward are server-enforced. Notifications
carry notice content only. Plain ASCII.

## Tests
- Unit: `isLiveKitConfigured` gating; `createAccessToken` produces a JWT whose decoded grant has roomJoin + the
  room name (mock/verify with the sdk; do not assert the signature beyond decode).
- Integration (real Postgres, notifier mocked): schedule (leader only; non-leader 404) -> start -> LIVE -> end;
  token route returns url+token for a member of a LIVE session, 503 when unconfigured, 404 for a non-member or a
  non-LIVE session; join cap (100 ok, 101 -> 409); the 100th join awards the leader the badge once (idempotent)
  + admin notify; invite notifies the friend; the 30-day feed window.
- Component: the circle view shows "Join live" only when a session is LIVE and enabled only when configured
  (mock the token fetch); scheduling UI for the leader.

## Not in scope
Recording/egress + the 7-day replay / 30-day archive (16b); testimonials live (18). No change to posts/join
beyond the cap.
