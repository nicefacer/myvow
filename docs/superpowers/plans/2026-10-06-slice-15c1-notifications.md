# Slice 15c-1 — Notification system Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Checkbox steps.

**Goal:** A reusable in-app + email + web-push notifier with per-user preferences and an admin broadcast; self-hosted (open-source `web-push`, env VAPID), free.

**Architecture:** `src/lib/notifications/{notify.ts,webpush.ts,categories.ts}`; models `NotificationPreference`, `PushSubscription`, `Notification.category`; APIs under `/api/notifications/*` + `/api/admin/broadcast`; preferences UI in shared AccountSettings; `public/sw.js`.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest, `web-push`, existing `email.ts` + `Notification` model + `getIdentity`.

## Global Constraints
- Channels best-effort; a channel failure never throws into the caller; in-app write always happens first.
- Push unconfigured (no VAPID env) or SMTP unconfigured -> that channel is a silent no-op.
- Email recipient via `getIdentity` (NO direct User email/name read).
- In-app is always-on (not user-disable-able) so critical notices land; email/push are per-category user choices.
- VAPID keys + SMTP from env, read lazily; never commit keys.
- Migration hand-written (migrate-diff shape, strip pgvector drop), residency-classify new models, apply to BOTH DBs; never `prisma migrate dev`. Plain ASCII.

---

## Task 1: Schema, migration, web-push dependency + VAPID config
**Files:** Modify `prisma/schema.prisma`, `src/lib/residency/classification.ts`, `package.json`(+lock); Create `src/lib/notifications/categories.ts`, `src/lib/notifications/webpush.ts`, migration `20261006120000_notifications`; Test `__tests__/notifications-webpush.test.ts`, `__tests__/notifications-schema.integration.test.ts`.
**Produces:** `Notification.category String @default('system')`; `NotificationPreference{ userId, category, email Boolean, push Boolean, @@unique([userId,category]) }`; `PushSubscription{ id, userId, endpoint @unique, p256dh, auth, userAgent?, createdAt }`; `CATEGORIES` + `DEFAULT_PREFS` in categories.ts; `isPushConfigured()`, `sendPush(sub,payload)` in webpush.ts (lazy VAPID init from env).

- [ ] Step 1: `npm install web-push` and `npm install -D @types/web-push` (commit the lockfile change). Confirm it resolves offline-safe (if the registry is unreachable, STOP and report BLOCKED).
- [ ] Step 2: Schema edits + User back-relations (`notificationPreferences`, `pushSubscriptions`). Migrate-diff -> migration.sql (shadow DB on Docker pg 5433; strip pgvector DROP INDEX). Residency-classify both new models (match `follows`). Apply test + dev DBs; `db:check` no drift.
- [ ] Step 3: `categories.ts` — `CATEGORIES` (group, community, friends, chat, courses, billing, announcements) + `DEFAULT_PREFS[category] = {email, push}` (email default true for billing/announcements/group; push default false everywhere until subscribed). Pure.
- [ ] Step 4: `webpush.ts` — lazy init `web-push.setVapidDetails(SUBJECT, PUB, PRIV)` from env; `isPushConfigured()` (all three present); `sendPush(sub, payload): Promise<{ ok: boolean; gone: boolean }>` (gone=true on 404/410 so the caller prunes). Unit test `notifications-webpush.test.ts`: isPushConfigured false when env unset; sendPush maps a mocked 410 to gone. (Mock the `web-push` module.)
- [ ] Step 5: Integration test `notifications-schema.integration.test.ts`: create a NotificationPreference (unique per user+category enforced), a PushSubscription (unique endpoint), a Notification with category. Run scoped + `tsc`.
- [ ] Step 6: Commit `feat(notifications): schema + web-push config + categories`.

---

## Task 2: Central notifier `notify()`
**Files:** Create `src/lib/notifications/notify.ts`; Modify `src/lib/email.ts` (+ `sendNotificationEmail`); Test `__tests__/notify.integration.test.ts`.
**Consumes:** T1. **Produces:** `notify({ userId, category, title, message, link? }): Promise<void>` — in-app row ALWAYS; then email + push per prefs (defaults when no row); best-effort per channel; prunes gone push subs. `notifyMany(userIds, payload)` for broadcast.

- [ ] Step 1: Integration test (RED): notify always creates a Notification row (even when email+push throw — mock them to throw, assert the row still exists and notify resolved); with a pref row disabling email, email is not sent; with email enabled, `sendNotificationEmail` called with the getIdentity email; with push enabled + a subscription, `sendPush` called; a `sendPush` returning gone prunes that PushSubscription; unconfigured push => no push attempt.
- [ ] Step 2: Implement `sendNotificationEmail({ to, title, message, link? })` in email.ts (mirror existing helpers). Implement `notify`/`notifyMany` (resolve prefs with DEFAULT_PREFS fallback; email via getIdentity; push via webpush.sendPush + prune; each channel in its own try/catch).
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(notifications): central multi-channel notify()`.

---

## Task 3: Push subscription plumbing (SW + client enable + API)
**Files:** Create `public/sw.js`, `src/app/api/notifications/push/subscribe/route.ts` (POST/DELETE), `src/app/api/notifications/push/key/route.ts` (GET public key), `src/components/notifications/EnablePushButton.tsx`; Test `__tests__/notifications-push-api.integration.test.ts`, `__tests__/enable-push-ui.test.tsx`.
**Consumes:** T1. **Produces:** `GET /api/notifications/push/key` -> `{ key: VAPID_PUBLIC_KEY | null }`; `POST /api/notifications/push/subscribe` (save {endpoint,p256dh,auth,userAgent}); `DELETE` (remove by endpoint); `EnablePushButton` (register sw.js, subscribe with the key, POST it; disabled/"not supported" when `!('serviceWorker' in navigator)` or `!('PushManager' in window)`).

- [ ] Step 1: Integration test (RED): POST subscribe saves a row (idempotent upsert on endpoint); DELETE removes it; both own-only (401 signed-out); `GET key` returns null when env unset, the key when set.
- [ ] Step 2: Implement the routes (session-gated) + `public/sw.js` (push -> showNotification(title,{body,data.link}); notificationclick -> focus/open link).
- [ ] Step 3: `EnablePushButton` ('use client'): feature-detect; on click register `/sw.js`, `pushManager.subscribe({userVisibleOnly:true, applicationServerKey: urlBase64ToUint8Array(key)})`, POST the subscription; show enabled/disabled/unsupported states. Component test mocks navigator.serviceWorker/PushManager (and asserts unsupported state when absent).
- [ ] Step 4: Run scoped + `tsc`. Commit `feat(notifications): web-push subscription API, service worker, enable control`.

---

## Task 4: Preferences model wiring + settings UI
**Files:** Create `src/app/api/notifications/preferences/route.ts` (GET/PUT), `src/components/notifications/NotificationPreferences.tsx`; Modify `src/components/account/AccountSettings.tsx` (mount the panel); Test `__tests__/notifications-preferences.integration.test.ts`, `__tests__/notification-preferences-ui.test.tsx`.
**Consumes:** T1. **Produces:** `GET /api/notifications/preferences` -> per-category {email,push} merged with DEFAULT_PREFS; `PUT` upserts the caller's rows; UI matrix (category rows x {Email, Push} toggles) + the EnablePushButton; in-app shown always-on (not toggleable).

- [ ] Step 1: Integration test (RED): GET returns defaults when no rows; PUT upserts and GET reflects it; own-only (401 signed-out); unknown category rejected.
- [ ] Step 2: Implement route + UI panel; mount in AccountSettings (so all roles at /settings get it). Component test: renders the matrix from a mocked GET, toggling Email PUTs the change.
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(notifications): per-user preferences + settings UI`.

---

## Task 5: Admin broadcast
**Files:** Create `src/app/api/admin/broadcast/route.ts`, `src/app/admin/broadcast/page.tsx` (+ client form); Modify admin nav; Test `__tests__/admin-broadcast.integration.test.ts`.
**Consumes:** T2 (`notifyMany`). **Produces:** `POST /api/admin/broadcast {title,message,link?}` (ADMIN/SUPER_ADMIN) -> `notifyMany(allUserIds, { category:'announcements', ...})` in chunks; rate-limited; returns the recipient count.

- [ ] Step 1: Integration test (RED): admin broadcast creates an in-app Notification (category announcements) for every user; a non-admin -> 403; a user who disabled announcements email still gets the in-app row (in-app always).
- [ ] Step 2: Implement route (chunk user ids, best-effort) + admin page/form + nav entry (reuse requireAdmin + admin console patterns).
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(notifications): admin broadcast to all users`.

---

## Final verification
- [ ] `npx jest notif notify enable-push admin-broadcast notification --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` green; `tsc --noEmit` clean; `db:check` no drift; migration on dev DB.
- [ ] Document the one-time `npx web-push generate-vapid-keys` + the three env vars in the spec/README.
- [ ] Do NOT push; controller merges to main.

## Spec coverage
notify() channels + best-effort (T2), web push lib+config+SW+subscribe (T1/T3), preferences model+API+UI all roles (T1/T4), admin broadcast (T5), in-app always-on + category defaults (T1/T2/T4), migration+residency+both-DBs (T1), getIdentity email / no PHI in push (T2). 15c-2 out of scope.
