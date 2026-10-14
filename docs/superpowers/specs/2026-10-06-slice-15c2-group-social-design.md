# Slice 15c-2 — Group social integration (tag group, share-to-group, friends-in-group, oversight)

**Date:** 2026-10-06
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 15), 15a/15b/15c-1 designs. Final piece of the Groups epic.
It consumes the 15c-1 notifier.

## Owner decisions
- Group-tagging applies to **friend posts AND blog articles**; `share with group only` hides the post from
  the public/friend feed, showing it only to that group's members.
- Build on 15c-1 `notify()` for group notifications (category `group`).

## What ships

### 1. Tag a group + group-only visibility
Add to `FriendPost` and `BlogPost`: `groupId String?` (FK `Group`, `onDelete: SetNull`) and
`groupOnly Boolean @default(false)`. Rules:
- An author may tag **only a group they are a member of** (owner or member) — enforced server-side on
  create/update; tagging a non-member group -> 404 (no oracle).
- `groupOnly = true` requires a `groupId`; a groupOnly post is visible only to current members of that group.
- On publish of a group-tagged post, `notify()` the group's other members (category `group`, link to the post).

### 2. Visibility enforcement (read paths)
- Friend feed (`/api/friends/feed`): exclude posts where `groupOnly = true` AND the viewer is not a member of
  `groupId`. Non-groupOnly posts are unaffected.
- Blog listing (`/api/blog` and the public site loader): exclude `groupOnly` blog posts unless the viewer is a
  member; public (signed-out) never sees groupOnly.
- Group view: a new `GET /api/groups/[id]/posts-tagged` (member-only) lists friend posts + blog articles tagged
  to the group. (Distinct from the existing group chat/feed.)

### 3. Friends-in-group count
`friendsInGroup(groupId, viewerId): Promise<number>` — count the viewer's friends (mutual follows: a Follow
both ways) who are members of the group. Surfaced on the group card/detail ("N of your friends are here").
Never lists names here (count only); respects that blocked users are excluded.

### 4. Ambassador / coach oversight
A read-only oversight surface for `VOLUNTEER` (ambassador), `COACH`, `ADMIN`, `SUPER_ADMIN`:
- `GET /api/oversight/groups` -> listed + active groups with membership/activity counts (no member PII, no
  private content) — discovery/monitoring only.
- `POST /api/oversight/groups/[id]/flag { reason }` -> raises an **admin notification** (via `notify()` /
  `notifyMany` to admins, category `announcements`/`group`) so admins can act (removal stays admin-only, 15a).
- A `/oversight/groups` page for those roles. Non-eligible roles -> 404/redirect.

## Migration
`20261006150000_group_social` — `friend_posts.groupId`+`groupOnly`, `blog_posts.groupId`+`groupOnly`
(nullable/defaulted, additive). Hand-written (migrate-diff shape, strip pgvector drop). No new models (so no
new residency rows; FriendPost/BlogPost already classified). Apply both DBs.

## No hard-coding / privacy
Membership checks fail closed (tag a non-member group -> 404). groupOnly never leaks to non-members or
signed-out. friends-in-group returns a count only (no names). Oversight exposes counts, never member PII or
private post/chat content. Notifications carry only notice content. Plain ASCII.

## Tests
- Unit: `friendsInGroup` (mutual-follow intersection, excludes blocked); tag authorization (member vs
  non-member).
- Integration (real Postgres, notifier mocked): tag a group as a member succeeds + notifies members; as a
  non-member -> 404, no tag; a groupOnly friend post is excluded from a non-member's feed and included for a
  member; a groupOnly blog post hidden from public + non-member, shown to member; `posts-tagged` member-only;
  oversight list gated to ambassador/coach/admin (others 404) and flag raises an admin notification.
- Component: composer group-select + group-only toggle (friend post + blog editor); friends-in-group count
  renders; group view lists tagged posts.

## Not in scope
Live video (16/18, LiveKit); changes to group chat (15b) or the directory (15a) beyond surfacing tagged posts
and the friends-in-group count.
