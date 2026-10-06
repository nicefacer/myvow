# Slice 16a — Prayer Circles live sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Checkbox steps.

**Goal:** Scheduled live audio/video + chat prayer sessions via self-hostable LiveKit, a 100-member cap, a "100 Circle" leader badge, friend invites, and a 30-day activity feed — recording deferred to 16b.

**Architecture:** `src/lib/livekit/livekit.ts` (isLiveKitConfigured, createAccessToken); `PrayerCircleSession` model + session routes; cap + reward in the join path; `src/lib/prayer/*` helpers; client LiveKit room in the prayer-circle UI. Emits via 15c-1 `notify()`.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest, `livekit-server-sdk`, `@livekit/components-react` + `livekit-client`, existing `notify()` + `UserBadge`/`Badge`.

## Global Constraints
- LiveKit keys from env, lazy; API secret NEVER to the client (only a minted JWT + LIVEKIT_URL). Unset env -> live disabled (token route 503), everything else works.
- Session token route: circle-member + LIVE-session only, else 404 (no oracle).
- 100-member cap server-enforced (101st -> 409). Leader badge awarded once (idempotent), best-effort, never blocks join.
- Notifications carry notice content only. Migration additive (migrate-diff shape, strip pgvector drop), residency-classify PrayerCircleSession, both DBs; never `prisma migrate dev`. Plain ASCII.

---

## Task 1: Deps, LiveKit lib, schema + migration, badge seed
**Files:** `package.json`(+lock), Create `src/lib/livekit/livekit.ts`; Modify `prisma/schema.prisma`, `src/lib/residency/classification.ts`, the seed (`prisma/seed.ts` or a `src/lib/prayer/seed-badge.ts` wired in); migration `20261006180000_prayer_sessions`; Test `__tests__/livekit-lib.test.ts`, `__tests__/prayer-sessions-schema.integration.test.ts`.
**Produces:** `isLiveKitConfigured()`, `createAccessToken({room,identity,name,canPublish})`; `PrayerCircleSession` + `PrayerSessionStatus`; seeded `Badge` key `circle-100`.
- [ ] Step 1: `npm install livekit-server-sdk @livekit/components-react livekit-client` (if the registry is unreachable, STOP/BLOCKED). Commit lockfile.
- [ ] Step 2: Schema — `PrayerCircleSession` (per spec) + enum + `PrayerCircle.sessions` back-relation. Migrate-diff -> migration.sql (shadow DB on Docker pg 5433; strip pgvector DROP INDEX). Residency-classify `PrayerCircleSession` (match other prayer models / REGIONAL). Seed an idempotent `circle-100` Badge (read the Badge model for required fields; upsert by a stable unique field). Apply test + dev DBs; `db:check` no drift.
- [ ] Step 3: `livekit.ts` — `isLiveKitConfigured()` (3 env vars present); `createAccessToken` builds an `AccessToken` (from livekit-server-sdk) with a VideoGrant `{ roomJoin:true, room, canPublish, canSubscribe:true, canPublishData:true }` and returns `.toJwt()`. Lazy; no throw when unconfigured.
- [ ] Step 4: `livekit-lib.test.ts` — isLiveKitConfigured false when unset / true when all set; createAccessToken returns a JWT whose decoded payload (decode only, no signature assert) has the room + roomJoin grant + the identity. `prayer-sessions-schema.integration.test.ts` — create a session (status default SCHEDULED), transition fields; cascade on circle delete; the `circle-100` Badge exists after seeding.
- [ ] Step 5: Commit `feat(prayer): livekit lib + session schema + 100-circle badge`.

---

## Task 2: Session lifecycle + cap + reward + invite (backend)
**Files:** Create `src/lib/prayer/sessions.ts`, `src/lib/prayer/rewards.ts`; routes `src/app/api/prayer-circles/[id]/sessions/route.ts`, `.../sessions/[sessionId]/start/route.ts`, `.../end/route.ts`, `.../token/route.ts`, `src/app/api/prayer-circles/[id]/invite/route.ts`; Modify the join route (cap + reward); Test `__tests__/prayer-sessions.integration.test.ts`.
**Consumes:** T1, `notify`/`notifyMany`. **Produces:** schedule/start/end helpers; `awardCircleLeaderBadge(circleId)` (idempotent, at 100); token route.
- [ ] Step 1 (RED): tests — schedule leader-only (non-leader 404); start->LIVE, end->ENDED; token returns {url,token} for a member of a LIVE session, 503 unconfigured, 404 non-member / non-LIVE; join cap 100 ok / 101 -> 409; the 100th join awards the leader the circle-100 UserBadge once (2nd time no dup) + notifyMany admins; invite notifies the friend.
- [ ] Step 2: Implement. Session routes (leader gate for schedule/start/end; member gate for token; `isLiveKitConfigured()` -> 503 else mint for room `prayer-<sessionId>`). Join: count members in a transaction, reject the 101st (409); after a successful join that reaches 100, call `awardCircleLeaderBadge` (UserBadge upsert on [leaderId, circle-100 badge id] + notifyMany admins), best-effort. Invite: member-gated, notify the target.
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(prayer): session lifecycle, 100 cap, leader badge, invite`.

---

## Task 3: UI — schedule, join-live (LiveKit room), invite, 30-day feed
**Files:** Modify `src/components/prayer-circles/PrayerCirclesHub.tsx`; Create `src/components/prayer-circles/LiveRoom.tsx` (LiveKit room), `src/components/prayer-circles/ScheduleSession.tsx`; Test `__tests__/prayer-live-ui.test.tsx`.
- [ ] Step 1 (RED): component tests (mock fetch + the token route) — the circle view shows a "Join live" control ONLY when a session is LIVE, disabled with a hint when the token route returns 503 (not configured); the leader sees a schedule form that POSTs scheduledAt; the 30-day activity list renders; the member count / "full" state shows at cap. Do NOT instantiate the real LiveKit client in jsdom — stub `@livekit/components-react` (e.g. render a placeholder when a token is present).
- [ ] Step 2: Implement. `LiveRoom` uses `@livekit/components-react` (`LiveKitRoom`, `VideoConference` or audio+chat) fed by the token route; lazy/dynamic import so it doesn't load unless joining. `ScheduleSession` (leader). Wire into PrayerCirclesHub: schedule, start/end (leader), Join-live (members), invite, 30-day feed, member-count/cap display.
- [ ] Step 3: Run `npx jest prayer-live-ui` + `tsc`. Commit `feat(prayer): schedule + join-live room + invite + feed UI`.

---

## Final verification
- [ ] `npx jest prayer livekit --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` green; `tsc --noEmit` clean; `db:check` no drift; migration on dev DB.
- [ ] Document the one-time LIVEKIT_URL/API_KEY/API_SECRET env (self-host or LiveKit Cloud).
- [ ] Do NOT push; controller merges to main.

## Spec coverage
LiveKit lib + token (T1/T2), sessions/scheduling + lifecycle (T2/T3), 100 cap (T2), leader badge at 100 (T1 seed + T2 award), invite (T2/T3), join-live room + 30-day feed UI (T3), unconfigured-graceful (T2 503 + T3 disabled), migration both DBs (T1). 16b recording out of scope.
