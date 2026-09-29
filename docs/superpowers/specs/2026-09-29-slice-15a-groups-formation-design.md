# Slice 15a — Groups formation & 50-state directory (strengthen v1)

**Date:** 2026-09-29
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 15) + inherited global rules (plans.ts gating,
AI via agents.ts, identity via getIdentity, Stripe for money, shared components, hand-written
migrations, tests, no weakening other work). Part of Slice 15, split into 15a/15b/15c.

## Principle: strengthen Groups v1
v1 ships and stays: `Group` (private by default, `inviteCode` join, `isListed`/`boostedUntil` via a
paid PromotionRequest, discovery via `GET /api/groups?listed=1`), `GroupMembership` (OWNER/MEMBER),
`GroupPost`/`GroupComment`, join/leave/posts/comments, `GroupsHub`. 15a changes the *formation* path
and adds a real directory; it removes none of the membership/post/leave behavior.

## Owner decisions (2026-09-29)
- **All group creation goes through a paid leader application + admin approval.** The v1 instant
  "create a private group" path is removed (its endpoint now directs the caller to apply).
- **Paid gate = STANDER** (Stander + Miracle). Flip `community_groups` from `FREE` to `STANDER` in
  `src/lib/plans.ts`; gate the application endpoint with `requireFeature('community_groups')`.
- **ZIP-5 rule = attestation + count.** The form collects the venue ZIP and an attested member count
  (>= 5) plus an attestation checkbox; no per-member PII is collected. Admin approves on trust (the
  ".very close zipcode" exception is a human judgment, never code-enforced).
- **50-state directory is public and linked from the footer nav.**

## What ships

### 1. Paid gate
`plans.ts`: `community_groups: 'STANDER'`. The application submit endpoint calls
`requireFeature`/the existing plan-gate helper; FREE users get the upgrade path, not the form.

### 2. Leader application (replaces instant create)
New model `GroupApplication`:
- `id`, `applicantUserId` (FK User), `groupName`, `description`
- venue: `addressLine` (nullable for ONLINE), `zip` (VarChar), `state` (ISO-ish 2-letter US code or
  the literal `ONLINE`), `mode` enum `GroupMode { ONLINE OFFLINE BOTH }`
- `meetingSchedule` (free text, e.g. "Tuesdays 7pm"), `meetingTimezone` (nullable)
- `attestedMemberCount` (int, CHECK >= 5), `attestationAccepted` (bool, must be true to submit)
- `programActivities` (string[] from a fixed set: BIBLE_STUDY, PRAISE, PRAYER, COUNSELLING,
  SHOW_OF_LOVE — validated against the set)
- `status` enum `GroupApplicationStatus { PENDING APPROVED REJECTED }` default PENDING
- `reviewedByUserId` (nullable), `reviewNote` (nullable text), `createdGroupId` (nullable, set on
  approve), timestamps.
API: `POST /api/groups/applications` (paid, zod-validated: attestation true, count >= 5, >=1 activity,
valid US state or ONLINE, mode/address consistency) creates a PENDING application; `GET` lists the
caller's own applications + status. The v1 `POST /api/groups` (instant create) is replaced: it now
returns 409/redirect guidance ("apply via /api/groups/applications"). Join/leave/posts stay.

### 3. Admin approval
`GET /api/admin/group-applications` (list, ADMIN/SUPER_ADMIN via existing `requireAdmin`), and
`PATCH /api/admin/group-applications/[id]` to APPROVE or REJECT (with a note). On APPROVE, in one
transaction: create the `Group` (owner = applicant, `isListed = true`) with the new directory fields
copied from the application, add the applicant as an OWNER `GroupMembership`, set the application's
`createdGroupId` + status. On REJECT: set status + note. Admin page `src/app/admin/group-applications`
reusing the admin table/console pattern; add to admin nav.

### 4. Group directory fields + public 50-state directory
`Group` gains: `state` (VarChar 2 or 'ONLINE', nullable until listed), `zip` (nullable),
`contactInfo` (nullable), `meetingSchedule` (nullable), `mode` (`GroupMode?`), `programActivities`
(string[]). `GET /api/groups/directory?state=XX` returns listed+approved groups grouped/filterable by
state (plus an `ONLINE` bucket), each with name, description, member count, contact, meeting time,
mode, activities — discovery only (no member content). Public page `/groups/directory` (server
component, no auth) with a state selector; **add a "Group Directory" link to the footer nav**
(find the shared footer, e.g. `src/components/**/Footer*.tsx`, and add it). Joining a group is still
the invite-code flow; the directory just aids discovery + offline contact.

## Migration
`20260929120000_group_formation` — new `GroupApplication` table + `GroupMode`,
`GroupApplicationStatus` enums; add the directory columns to `groups`; CHECK `attestedMemberCount >= 5`.
Hand-written (migrate diff shape, strip pgvector DROP INDEX), residency-classify the new model, then
apply to BOTH the test DB and the dev DB (`prisma migrate deploy`).

## No hard-coding / privacy
No hard-coded plan tiers in feature code (use `requireFeature`/plans matrix); US state list is a
constant module (the 50 states + DC + ONLINE), not scattered literals; no member PII collected
(attestation only); admin routes fail closed (403 for non-admin), application routes 401 for
signed-out. Plain ASCII only.

## Tests
- Unit: application zod validation (attestation must be true; count >= 5; >=1 valid activity; valid
  state/ONLINE; mode/address consistency); US-states constant; the plan-gate mapping
  (`community_groups` -> STANDER; FREE denied, STANDER allowed) via the existing plan helper.
- Integration (real Postgres): submit application (paid) -> PENDING; FREE user denied; admin APPROVE
  -> Group created (owner membership, isListed, directory fields copied) + application linked; admin
  REJECT -> status+note, no group; directory query returns approved groups by state incl. ONLINE;
  the replaced instant-create endpoint no longer creates a group.
- Component: admin applications table (approve/reject POSTs correct payload); directory page renders
  groups for a selected state; footer shows the directory link.

## Not in scope
Group chat/voice/media + member context menu (15b); tag-group-on-posts, share-to-group, friends-in-
group count, notifications, ambassador/coach oversight (15c). No change to invite-code join/leave or
posts/comments.
