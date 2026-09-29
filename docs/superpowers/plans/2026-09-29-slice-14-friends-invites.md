# Slice 14 — Friends invites & referrals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox syntax.

**Goal:** Make contact invites actually send (device `sms:`), and make referral signups auto-create a mutual friendship + notify the inviter (in-app + email) + show the new user who invited them — strengthening Friends v1.

**Architecture:** New `src/lib/friends/referral-onboarding.ts` (linkReferredFriend, invitedBy) composed from existing `Follow` / `Notification` / `ReferralAttribution` + a new `sendReferralJoinedEmail` in `email.ts`, called best-effort from the register route; a pure `src/lib/friends/sms-invite.ts` builder wired into `FriendsHub`. No schema change.

**Tech Stack:** Next.js 15 route handlers + server components, Prisma/Postgres, Jest (node + jsdom), nodemailer via `src/lib/email.ts`.

## Global Constraints
- Device `sms:` only (no Twilio/server SMS); contact numbers never leave the device or get logged/stored.
- Registration MUST succeed even if friendship/notification/email fails — `linkReferredFriend` is best-effort and never throws.
- Inviter/joiner names use public `displayName` (fallback "Member"), never PHI.
- No hard-coded URLs/secrets; invite link comes from the existing referral-link builder.
- Plain ASCII only. Reuse the repo's existing patterns (email helpers, notification creation, inline session).

---

## Task 1: Referral onboarding backend

**Files:**
- Create: `src/lib/friends/referral-onboarding.ts`
- Modify: `src/lib/email.ts` (add `sendReferralJoinedEmail`), `src/app/api/auth/register/route.ts` (one call)
- Create: `src/app/api/friends/invited-by/route.ts`
- Test: `__tests__/friends-referral-onboarding.integration.test.ts`

**Interfaces produced:**
- `linkReferredFriend(newUserId: string, referralCode: string | null | undefined): Promise<void>` — resolves inviter from the code; if a valid non-self inviter exists: creates mutual `Follow` (both directions, idempotent via `@@unique([followerId, followingId])` — use `createMany({ skipDuplicates: true })` or two `upsert`s), creates a `Notification` for the inviter, sends `sendReferralJoinedEmail`. Best-effort: wrap the whole body in try/catch, swallow+`console.error`, never throw. No-op when code is falsy / unresolved / self.
- `invitedBy(userId: string): Promise<{ id: string; name: string } | null>` — reads `ReferralAttribution` for the referred user, returns inviter id + public `displayName` (fallback "Member"), else null.
- `sendReferralJoinedEmail({ to, inviterName, joinerName }): Promise<void>` in email.ts.

- [ ] **Step 1: Read the anchors.** Read `src/lib/referrals.ts` (how `recordReferralConversion` resolves a code -> inviter; reuse that resolution, don't reinvent), the `Notification` model + any existing notification-create helper (grep `prisma.notification.create`), `Follow` usage, `src/lib/email.ts` helper shape, and `register/route.ts` around line 101. Note the exact field names.

- [ ] **Step 2: Write the failing integration test** (`@jest-environment node`, `export {}`, repoint DATABASE_URL to myvow_test before requiring `@/lib/prisma`, mock `@/lib/email`). Cases: (a) inviter + referral code -> `linkReferredFriend` creates BOTH Follow rows, a Notification for the inviter, and calls the mocked email; (b) calling it twice does not duplicate follows; (c) `referralCode = null` -> no follows, no throw; (d) a made-up/invalid code -> no follows, no throw; (e) inviter == newUser -> no self-follow; (f) `invitedBy` returns the inviter's public name, null when none. Run: `npx jest friends-referral-onboarding.integration --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` -> FAIL (module missing).

- [ ] **Step 3: Implement** `referral-onboarding.ts` (reusing referrals.ts resolution), `sendReferralJoinedEmail`, the `GET /api/friends/invited-by` route (inline session -> `invitedBy(user.id)` -> `{ invitedBy: {id,name} | null }`), and add the best-effort `await linkReferredFriend(user.id, referralCode)` in register right after `recordReferralConversion`. Verify `linkReferredFriend` cannot throw into the register path (test case with a forced dependency error, e.g. email mock throwing, still resolves).

- [ ] **Step 4: Run the test -> PASS**, then `npx tsc --noEmit`.

- [ ] **Step 5: Commit** `feat(friends): auto mutual-friend + inviter notify/email on referral signup`.

---

## Task 2: SMS invite + "Invited by" UI

**Files:**
- Create: `src/lib/friends/sms-invite.ts`
- Modify: `src/components/friends/FriendsHub.tsx`
- Test: `__tests__/friends-sms-invite.test.ts` (unit) + a focused `FriendsHub` render assertion in `__tests__/friends-invite-ui.test.tsx`

**Interfaces consumed:** `GET /api/friends/invited-by` (Task 1). **Produced:** `buildSmsInviteHref(numbers: string[], body: string): string`.

- [ ] **Step 1: Write the failing unit test** for `buildSmsInviteHref`: joins recipients with `,`; produces `sms:<recips>?&body=<encoded>`; URL-encodes the body (spaces, the referral URL); returns `sms:?&body=<encoded>` (no recipients) when `numbers` is empty; strips/keeps `+` appropriately. Run: `npx jest friends-sms-invite` -> FAIL.

- [ ] **Step 2: Implement** `buildSmsInviteHref` (pure). Recipients joined by `,`; `?&body=` with `encodeURIComponent(body)` — a form both iOS and Android accept.

- [ ] **Step 3: Run -> PASS.**

- [ ] **Step 4: Wire `FriendsHub.tsx`:** in `pickContacts()`, after the Contact Picker returns, extract the `tel` values, build `buildSmsInviteHref(numbers, `${inviteText} ${referralLink}`)`, and set `window.location.href` to it (opens the Messaging app). Keep the existing unsupported/desktop fallback (Web Share "More..."/copy) untouched. Do NOT send numbers anywhere. Also add an "Invited by <name>" line in the Invite tab: fetch `/api/friends/invited-by` on mount and render the name when present.

- [ ] **Step 5: Write + run a focused jsdom test** (`friends-invite-ui.test.tsx`): mock `/api/friends/invited-by` to return an inviter and assert "Invited by <name>" renders; assert the invite text/link still shows. (Contact Picker itself is a browser API — do not test the `sms:` navigation in jsdom; the builder is unit-tested separately.) Run both suites + `npx tsc --noEmit`.

- [ ] **Step 6: Commit** `feat(friends): device sms: contact invites + 'invited by' display`.

---

## Final verification
- [ ] `npx jest friends --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` all green; `npx tsc --noEmit` clean.
- [ ] Do NOT push; controller merges to main.

## Spec coverage
Contacts->sms: (T2), referral auto-mutual-friend + notify + email (T1), invited-by display (T1 route + T2 UI), best-effort/never-break-register (T1), no schema change, privacy (numbers client-side, public names only) — all covered.
