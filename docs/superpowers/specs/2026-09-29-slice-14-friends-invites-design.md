# Slice 14 — Friends invites & referrals (strengthen v1)

**Date:** 2026-09-29
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 14 line) + its inherited global rules
(plans.ts gating, AI via agents.ts, identity via getIdentity, Stripe for money, shared components,
hand-written migrations, tests, no weakening other work).

## Principle: strengthen Friends v1

Friends v1 already ships and stays: the Invite tab with working WhatsApp/Facebook/X/LinkedIn share
links (each carrying the caller's referral link), the browser Contact Picker ("From contacts"),
the referral link + tracking (`ReferralLink`, `ReferralAttribution`, `recordReferralConversion`
already called from `src/app/api/auth/register/route.ts:101`), follow/feed/chat, and referral
rewards. Slice 14 fills three gaps; it removes nothing.

## Owner decisions (2026-09-29)
- **Contacts invite = device `sms:` link.** Sender's own carrier plan pays; contact phone numbers
  never reach our servers (no Twilio, no server SMS). Desktop/unsupported falls back to the existing
  Web Share / copy. (Server-side Twilio explicitly out of scope.)
- **Referral signup = auto mutual-friend + in-app AND email notify**, plus "Invited by <name>".

## What ships

### 1. Contacts -> SMS invite (device `sms:`)
In `src/components/friends/FriendsHub.tsx` `pickContacts()`, after the Contact Picker returns
selections, open an `sms:` URL prefilled with the invite text + the caller's referral link. A pure
helper `buildSmsInviteHref(numbers: string[], body: string): string` builds it, handling the
platform separator quirk: iOS uses `sms:&body=` / comma-joined recipients, Android uses
`sms:?body=`. Use a form that works on both (recipients joined by `,`, `?&body=` with the body
URL-encoded). Numbers stay client-side; nothing is POSTed. If the picker is unsupported or the user
is on desktop, fall back to the existing "More..." Web-Share / copy-link path already in the tab.

### 2. Referral signup -> auto mutual-friend + inviter notification
New `src/lib/friends/referral-onboarding.ts`:
- `linkReferredFriend(newUserId: string, referralCode: string | null | undefined): Promise<void>` —
  resolves the inviter from the referral code (via `ReferralAttribution`/`ReferralLink`); if there is
  a valid inviter that is not the new user, it:
  1. creates a **mutual friendship** — two `Follow` rows (inviter->new, new->inviter), each
     idempotent via the `@@unique([followerId, followingId])` (use `upsert`/`createMany
     skipDuplicates`);
  2. creates an in-app `Notification` for the inviter ("<Name> joined through your invite");
  3. sends the inviter a **referral-joined email** via a new `sendReferralJoinedEmail({ to, inviterName, joinerName })` in `src/lib/email.ts` (mirrors the existing helpers).
  It is **best-effort and never throws**: wrapped so any failure (no inviter, notify/email error) is
  swallowed and logged, so registration never breaks. No-op when `referralCode` is falsy or resolves
  to no/self inviter.
- Called from `register/route.ts` immediately after the existing
  `recordReferralConversion(referralCode, user.id)` (which already runs), in the same best-effort
  spirit as other post-registration side effects.

The joiner's display name for the notification/email uses the public `displayName` (fallback
"Member"), never PHI (getIdentity rules).

### 3. "Invited by <name>"
`invitedBy(userId: string): Promise<{ id: string; name: string } | null>` in
`referral-onboarding.ts` reads `ReferralAttribution` for the user and returns the inviter's id +
public `displayName` (fallback "Member"), or null. Surfaced on the Friends page (small "Invited by
<name>" line in the Invite tab). Never exposes email/PHI.

## Architecture / units
- `src/lib/friends/referral-onboarding.ts` — `linkReferredFriend`, `invitedBy` (pure-ish domain,
  composes Follow + Notification + email + ReferralAttribution). One responsibility: post-signup
  referral linking + lookup.
- `src/lib/friends/sms-invite.ts` — `buildSmsInviteHref` (pure, unit-tested).
- `src/lib/email.ts` — add `sendReferralJoinedEmail`.
- `src/app/api/auth/register/route.ts` — one added best-effort call.
- `src/components/friends/FriendsHub.tsx` — wire `pickContacts` to `buildSmsInviteHref`; render
  "Invited by".
- `src/app/api/friends/invited-by/route.ts` (or extend the existing referral route) — serves
  `invitedBy` to the client tab.

## Data model
No schema change. Reuses `Follow`, `Notification`, `ReferralAttribution`, `ReferralLink`.

## No hard-coding / privacy
- No secrets/URLs hard-coded; the app origin for the invite link comes from the existing referral
  link builder / env, not a literal.
- Contact phone numbers never leave the device; not logged, not stored.
- Registration must succeed even if notify/email/friendship fails (best-effort, swallowed + logged).
- 404-never-403 not applicable here (no id-probing surface); auth via existing register/session.
- Plain ASCII only.

## Tests
- Unit: `buildSmsInviteHref` (recipients joined, body encoded, separator form, empty-numbers guard);
  `linkReferredFriend` (creates mutual Follow both ways; idempotent on re-run; creates Notification;
  invokes email; no-op when referralCode missing/invalid/self; NEVER throws even if a step errors —
  test by making a dependency throw); `invitedBy` (returns inviter public name; null when none;
  never PHI).
- Integration (real Postgres, email mocked): register with a valid referralCode creates the two
  Follow rows + a Notification for the inviter; register with no code creates neither and still
  succeeds; a second identical link call does not duplicate follows.

## Not in scope
Server-side Twilio SMS (device `sms:` chosen); group invites and the groups directory (Slice 15);
changes to the existing share links or referral-rewards.
