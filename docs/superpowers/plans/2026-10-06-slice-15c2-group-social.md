# Slice 15c-2 — Group social integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Checkbox steps.

**Goal:** Tag a group on friend posts + blog articles with group-only visibility (notifying the group), enforce that visibility in feeds, show a friends-in-group count, and add an ambassador/coach oversight view.

**Architecture:** `groupId`+`groupOnly` on `FriendPost`/`BlogPost`; `src/lib/groups/social.ts` (`assertGroupMember`, `friendsInGroup`, tagging helpers); visibility filters in the friend feed + blog loaders; `GET /api/groups/[id]/posts-tagged`; oversight routes/page. Emits via 15c-1 `notify()`/`notifyMany`.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest.

## Global Constraints
- Tag only a group the author is a member of (else 404, no oracle). groupOnly requires groupId.
- groupOnly posts never reach non-members or signed-out viewers (feed + blog + public loaders).
- friends-in-group = count only (no names); excludes blocked users.
- Oversight: VOLUNTEER/COACH/ADMIN/SUPER_ADMIN only; counts only, no member PII/private content; flag -> admin notification (removal stays admin-only).
- Migration additive (migrate-diff shape, strip pgvector drop), both DBs; never `prisma migrate dev`. Plain ASCII.

---

## Task 1: Schema + migration
**Files:** `prisma/schema.prisma`, migration `20261006150000_group_social`; Test `__tests__/group-social-schema.integration.test.ts`.
**Produces:** `FriendPost.groupId String?`+`groupOnly Boolean @default(false)` (+ relation to Group, SetNull); same on `BlogPost`; Group back-relations (`taggedFriendPosts`, `taggedBlogPosts`).
- [ ] Step 1: Schema edits + Group back-relations. Migrate-diff -> migration.sql (shadow DB on Docker pg 5433; strip pgvector DROP INDEX). FriendPost/BlogPost already residency-classified; no new rows. Apply test + dev DBs; `db:check` no drift.
- [ ] Step 2: Integration test: create a FriendPost + BlogPost with groupId+groupOnly; relation resolves; default groupOnly=false. Run scoped + `tsc`.
- [ ] Step 3: Commit `feat(groups): schema for group-tagged posts + group-only visibility`.

---

## Task 2: Tagging, visibility, notify, friends-in-group (backend)
**Files:** Create `src/lib/groups/social.ts`, `src/app/api/groups/[id]/posts-tagged/route.ts`; Modify the friend-post create path, blog create path, `src/app/api/friends/feed/route.ts`, the blog list loader (`src/app/api/blog/route.ts` + any public blog loader); Test `__tests__/group-social.integration.test.ts`, `__tests__/friends-in-group.test.ts`.
**Produces:** `assertGroupMember(userId, groupId)` (throws .status=404 if not a member); `tagPostGroup`/validation helper; `friendsInGroup(groupId, viewerId)`; `GET /api/groups/[id]/posts-tagged` (member-only).
- [ ] Step 1 (RED): tests — tagging as member ok + notifies members (notifier mocked), as non-member 404; groupOnly friend post excluded from a non-member feed, included for a member; groupOnly blog hidden from public + non-member, shown to member; `friendsInGroup` counts mutual-follow members excluding blocked; posts-tagged member-only (404 non-member).
- [ ] Step 2: Implement `social.ts`; accept `groupId`/`groupOnly` on friend-post + blog create (validate via assertGroupMember; groupOnly requires groupId); on publish `notifyMany(otherMemberIds, {category:'group', title, message, link})`. Add the groupOnly exclusion to the friend feed + blog loaders (viewer-member-aware; signed-out never sees groupOnly). Add the posts-tagged route.
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(groups): group-tagged posts, group-only visibility, notify, friends-in-group`.

---

## Task 3: UI — composer group-select, group-only, count, tagged posts
**Files:** Modify the friend-post composer (`src/components/friends/*`) + blog editor (`src/components/blog/BlogHub.tsx`); add friends-in-group count to the group UI (`src/components/groups/GroupsHub.tsx` and/or the directory card); a tagged-posts list in the group view; Test `__tests__/group-social-ui.test.tsx`.
- [ ] Step 1 (RED): component tests — the friend-post composer shows a "Tag a group" select (only the user's groups) + a "Share with this group only" toggle, and includes them in the create POST; the group view renders the friends-in-group count and the tagged-posts list from mocked data.
- [ ] Step 2: Implement — fetch the user's groups for the selector; wire groupId/groupOnly into the create calls; render the count ("N of your friends are here") and tagged posts.
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(groups): compose group-tagged posts + friends-in-group count UI`.

---

## Task 4: Ambassador/coach oversight
**Files:** Create `src/app/api/oversight/groups/route.ts`, `.../[id]/flag/route.ts`, `src/app/oversight/groups/page.tsx` (+ client); nav for those roles; Test `__tests__/group-oversight.integration.test.ts`.
**Produces:** `GET /api/oversight/groups` (VOLUNTEER/COACH/ADMIN/SUPER_ADMIN) -> listed/active groups with counts (no PII/private content); `POST /api/oversight/groups/[id]/flag {reason}` -> `notifyMany(adminIds, {category:'group', ...})`.
- [ ] Step 1 (RED): oversight list gated to the four roles (others 404); returns counts only (no member names/posts); flag raises an admin notification; non-eligible role flag -> 404.
- [ ] Step 2: Implement routes (role gate helper), the page for those roles, nav entry. Reuse the role-resolution pattern.
- [ ] Step 3: Run scoped + `tsc`. Commit `feat(groups): ambassador/coach oversight view + flag`.

---

## Final verification
- [ ] `npx jest group-social friends-in-group group-oversight groups friends blog --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` green; `tsc --noEmit` clean; `db:check` no drift; migration on dev DB.
- [ ] Do NOT push; controller merges to main.

## Spec coverage
tag group + group-only (T1/T2/T3), visibility enforcement feed+blog+public (T2), notify group (T2), friends-in-group count (T2/T3), posts-tagged view (T2/T3), oversight + flag (T4), migration both DBs (T1). LiveKit (16/18) out of scope.
