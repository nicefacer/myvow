# Coach "My Forum" — coach-scoped community (design)

Date: 2026-09-28
Status: Approved for implementation ("proceed to build my forum")
Scope: One slice. Second of the four-part coach-dashboard request
(My Services done; then My Forum; then My Trainings).

## Goal

Replace the hardcoded mock `/coach/provider-dashboard/community` page with a real
coach-owned forum: the coach moderates (ban / approve / delete / pin), creates
categories, and manages members; clients who are members post, comment, like,
repost from their own dashboard; search has autocomplete. Production-ready,
tested, nothing hardcoded that creates liability.

## Decisions

1. **New `CoachForum` family**, separate from the global `CovenantCommunity`
   (rooms/posts/comments/likes) which is untouched. Mirrors the CoachProduct
   decision: additive, no risk to the existing global community feature.
2. **Explicit membership** is the gate. `CoachForumMember` rows decide who may
   post; the coach adds members (by email) and bans them. Counseling
   relationships are deliberately anonymised (`CounselingSession.subjectId`, no
   user FK), so membership cannot be derived from them; explicit membership is
   the privacy-safe, requirement-matching mechanism ("give coach ability to add
   user to their forum"). Auto-join on a real coaching purchase is a flagged
   follow-up (checkout is still mock).
3. **One forum per coach profile**, created lazily on first use. Many
   categories within it.
4. Like/unlike, comment, repost follow the proven `covenant-community` shapes.

## Non-negotiables

- Only ACTIVE members and the coach owner may post/comment/like/repost. BANNED
  members and non-members are refused (404/403), enforced server-side.
- The coach owns exactly their own forum; no cross-forum moderation.
- Optional AI moderation reuses the existing `moderateCommunityContent`
  (src/lib/ai/agents) exactly as the global community does — never blocks
  submission, only sets status.
- No mock/sample forum data.

## Data model (new, all REGIONAL)

### `CoachForum`
- `id`, `profileId` @unique -> CoachProfile (cascade)
- `name` (default e.g. "<Coach>'s Community"), `description?`, `guidelines?` @db.Text
- `postApprovalRequired Boolean @default(false)` — when true, new member posts
  start PENDING and need coach approval
- `createdAt`, `updatedAt`

### `CoachForumCategory`
- `id`, `forumId` (cascade), `name`, `slug`, `description?`, `sortOrder`
- @@unique([forumId, slug])

### enum `CoachForumMemberStatus { ACTIVE, BANNED }`

### `CoachForumMember`
- `id`, `forumId` (cascade), `userId` -> User (cascade)
- `status CoachForumMemberStatus @default(ACTIVE)`
- `createdAt`
- @@unique([forumId, userId]); @@index([userId])

### `CoachForumPost`
- `id`, `forumId` (cascade), `categoryId?` -> category (SetNull), `authorUserId` -> User
- `title`, `content` @db.Text
- `moderationStatus String @default("APPROVED")` — set at create from the forum
  setting (+ AI moderation); PENDING/REJECTED possible
- `likeCount`, `repostCount`, `commentCount`, `engagementScore` Int @default(0)
- `isPinned Boolean @default(false)`
- `repostOfId?` self-relation (repost)
- `createdAt`, `updatedAt`
- @@index([forumId, moderationStatus, createdAt]); @@index([forumId, moderationStatus, engagementScore])

### `CoachForumComment`
- `id`, `postId` (cascade), `authorUserId` -> User, `content` @db.Text, `createdAt`
- @@index([postId, createdAt])

### `CoachForumPostLike`
- `id`, `postId` (cascade), `userId` -> User (cascade), `createdAt`
- @@unique([postId, userId])

## Library (`src/lib/coach-forum/`)

- `access.ts` — resolve the coach owner of a forum from a userId
  (`ownerForumFor(userId)`, creates lazily); resolve a viewer's role for a forum
  (`OWNER | ACTIVE_MEMBER | BANNED | NONE`); `canPost(role)`.
- `forum.ts` — settings update; category CRUD (slug generated, unique per
  forum); membership: `addMemberByEmail`, `setMemberStatus` (ban/unban),
  `removeMember`, `listMembers`; moderation: `approvePost`, `deletePost` (owner
  only), `setPinned`.
- `posts.ts` — `createPost` (checks role can post, applies approval setting + AI
  moderation), `listPosts` (feed: APPROVED + the viewer's own PENDING, pinned
  first, then engagement/recency), `createComment`, `toggleLike`, `repost`,
  `recomputeEngagement` (likes*3 + reposts*5 + comments, same weights as
  covenant-community).
- `search.ts` — `searchPosts(forumId, q)` (ILIKE title/content, ranked), and
  `autocompletePosts(forumId, q, limit)` (title suggestions).

Pure helpers (slug, engagement score, role→canPost, search ranking) unit-tested;
DB functions integration-tested.

## APIs

Participation (member OR owner), gated by `viewerRole`:
- `GET|POST /api/forums/[forumId]/posts` — feed / create
- `POST /api/forums/[forumId]/posts/[postId]/comments`
- `POST /api/forums/[forumId]/posts/[postId]/like` (toggle)
- `POST /api/forums/[forumId]/posts/[postId]/repost`
- `GET /api/forums/[forumId]/search?q=&autocomplete=1`

Coach management (owner only), resolved from the caller's CoachProfile:
- `GET|PATCH /api/coach/forum` — forum + settings (lazily creates)
- `GET|POST /api/coach/forum/categories`, `PATCH|DELETE /api/coach/forum/categories/[categoryId]`
- `GET|POST /api/coach/forum/members`, `PATCH|DELETE /api/coach/forum/members/[userId]` (ban/unban/remove)
- `PATCH|DELETE /api/coach/forum/posts/[postId]` (approve+pin / delete)

Reuse the course-builder `handle`/`requireActor`/`limitWrites`/`parseBody`
helpers via a small `coach-forum/http.ts`, mapping a `ForumError` to its status.

## UI

Coach (`/coach/provider-dashboard/community`, replacing the mock): tabs —
**Feed** (with a pending-approval queue when approval is on; delete/pin),
**Members** (add by email, ban/unban/remove), **Categories** (CRUD),
**Settings** (name, guidelines, approval toggle). Search box with autocomplete.

Client (`/client/dashboard/coach-forums`, new nav item): lists forums the client
is an ACTIVE member of; open one → category filter, post composer, feed with
comment / like / repost. Banned/removed members see nothing.

## Testing

Unit: slug; engagement score; role→canPost; search ranking/'' guard.
Integration (node, serial, repoint-then-require, `export {}`):
- membership gating: non-member and BANNED cannot post/comment/like (403/404);
  ACTIVE member and owner can.
- approval flow: with `postApprovalRequired`, member post starts PENDING, absent
  from another member's feed, visible after `approvePost`.
- owner-only moderation: a member cannot approve/delete/pin; a different coach
  cannot touch this forum.
- like toggle, repost increments, comment increments commentCount + engagement.
- search returns matches, excludes other forums, autocomplete prefix.
- addMemberByEmail (unknown email -> error; existing user -> ACTIVE member),
  ban blocks posting.

## Build staging (separate commits on main)

1. Schema + migration + residency + `coach-forum` lib + unit tests.
2. APIs + integration tests.
3. Coach forum UI (replace mock page).
4. Client participation UI + search + nav item.

## Out of scope (flagged)

- Auto-join a forum on a real coaching purchase (checkout is mock; membership is
  coach-managed for now).
- Rich text / attachments in posts (plain text this slice).
- Notifications/emails on new posts or approvals.
