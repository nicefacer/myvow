# Slice 15c-1 — Platform notification system (in-app + email + web push)

**Date:** 2026-10-06
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 15c), inherited global rules. First half of 15c
(15c-2 group social integration consumes this).

## Goal
A reusable multi-channel notifier every feature calls, with per-user preferences and an admin broadcast.
Self-hosted and free (no paid push service).

## Owner decisions
- Channels: **in-app + email + web push**, all now. Web push via the **open-source `web-push`** library
  + a locally-generated VAPID keypair in env (no subscription/service).
- **Per-user preferences** (category x channel) in the shared settings page for client, ambassador, coach,
  staff.
- **Admin broadcast** to all users through the same system.
- Defaults: in-app always on; email on by default for important categories; push off until a device opts in;
  service worker is push-only (not a full offline PWA).

## What ships

### Central notifier `src/lib/notifications/notify.ts`
`notify({ userId, category, title, message, link? })`:
1. Always create an in-app `Notification` row (existing model; add a `category` column).
2. Read the user's `NotificationPreference` for that category (fall back to code defaults).
3. If email enabled for the category: send via `src/lib/email.ts` (new generic `sendNotificationEmail`),
   to the user's identity email (via `getIdentity`, never a direct User PII read).
4. If push enabled AND the user has push subscriptions: send via `web-push` to each; prune subscriptions
   that return 404/410.
Each channel is best-effort in its own try/catch; a channel failure never throws into the caller and never
blocks the in-app write. No-op channels when VAPID/SMTP unconfigured.
`CATEGORIES` constant: `group`, `community`, `friends`, `chat`, `courses`, `billing`, `announcements`.

### Web push
- Add `web-push` dependency. `src/lib/notifications/webpush.ts`: lazy-init with
  `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` from env; `isPushConfigured()`; `sendPush(sub, payload)`.
  Keys unset -> push disabled (isPushConfigured false), everything else works. A VAPID keypair is generated
  once with `npx web-push generate-vapid-keys` and documented in the spec/README; NOT committed.
- `PushSubscription` model: `id, userId, endpoint @unique, p256dh, auth, userAgent?, createdAt`.
- `public/sw.js`: a minimal service worker handling `push` (show notification) and `notificationclick`
  (focus/open the link). Registered by the client only when the user enables notifications.
- Client: a "Enable notifications on this device" control (in settings) that registers the SW, subscribes
  with the VAPID public key (served by `GET /api/notifications/push/key`), and POSTs the subscription.
- API: `POST /api/notifications/push/subscribe` (save), `DELETE` (remove this device's sub).

### Preferences
- `NotificationPreference` model: `userId + category @@unique`, booleans `inApp`(always true, not user-off for
  critical), `email`, `push`. Absent row => code default for that category.
- `GET/PUT /api/notifications/preferences` (own prefs). Preferences UI added to the shared
  `src/components/account/AccountSettings` (all roles reach it at /settings): a category x {email, push} matrix
  + the per-device enable-push control. In-app is always on (shown, not toggleable off) so nobody misses
  critical notices.

### Admin broadcast
- `POST /api/admin/broadcast` (ADMIN/SUPER_ADMIN): `{ title, message, link? }` -> fan out `notify()` with
  category `announcements` to ALL users (batched/chunked; best-effort; in-app always, email/push honoring each
  user's announcements prefs). Admin page `src/app/admin/broadcast` + nav entry. Rate-limited.

## Migration
`20261006120000_notifications` — `Notification.category` (String, default 'system'), `NotificationPreference`,
`PushSubscription`. Hand-written (migrate-diff shape, strip pgvector drop), residency-classify both new models,
apply to both DBs.

## No hard-coding / privacy
VAPID keys + SMTP from env, read lazily; nothing committed. Email recipient via `getIdentity` (no direct User
PII read). Push payloads carry only title/message/link (no PHI). Preferences/broadcast routes fail closed
(own-only / ADMIN). Plain ASCII.

## Tests
- Unit: `notify` channel fan-out honoring prefs + defaults (email/push mocked); never throws when a channel
  throws; no-op when unconfigured; dead-subscription pruning; category defaults. `webpush` isPushConfigured
  gating.
- Integration (real Postgres, email+web-push mocked): notify writes an in-app row always; respects a user's
  saved email/push prefs; prunes a 410 subscription; preferences GET/PUT round-trip; push subscribe/unsubscribe;
  admin broadcast creates an in-app notification for every user and is ADMIN-gated.
- Component: the settings preferences matrix renders + PUTs; the enable-push control degrades when the browser
  lacks push support.

## Not in scope
The group social features that emit notifications (15c-2); SMS/native-app push; full offline PWA.
