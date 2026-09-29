# Slice 13 — Covenant community forum (Discord-style, strengthening v1)

**Date:** 2026-09-28
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 13 line) and the nine global rules it inherits
from `2026-09-24-roadmap-and-handoff.md` (plans.ts gating, all AI through `src/lib/ai/agents.ts`,
identity via `getIdentity`, Stripe for money, shared components, hand-written migrations, tests,
typecheck, never weaken other work).

## Principle: strengthen v1, never replace it

The general community is **Covenant community**. A v1 ("Slice 4") already ships and stays: rooms,
engagement-ranked feed, like/follow/repost, comments, AI moderation — all via the server actions in
`src/app/actions/covenant-community.ts` and the models `CovenantCommunityRoom`,
`CovenantCommunityPost`, `CovenantCommunityComment`, `CommunityPostLike`, `CommunityPostFollow`.
Slice 13 adds capability **on top of** these; it deletes none of them.

A coach has two forums: their **business** forum (the separate coach-forum system, `coach-forum/*`)
and this **general** Covenant community. Slice 13 only touches the general one.

**Display name.** This is the public community for *all* platform users (admins, staff, coaches,
ambassadors, clients) — wholly distinct from a coach's business forum. Members see the heading
**"Myvow Covenant Safe Community"** and a "Welcome to Myvow Covenant Safe Community" line. Slice 13
updates the current heading string at `src/components/community/CommunityPanel.tsx:65`
("Myvow Safe Community" → "Myvow Covenant Safe Community"). The database models and internal names
stay `CovenantCommunity*`.

## What Slice 13 adds

1. **Own-post management** — edit and soft-delete your own posts and comments. Soft delete
   (`deletedAt`) keeps thread structure and counters intact; a deleted post renders as a tombstone
   and drops out of feeds/search.
2. **Media attachments** — images and videos on a post, via the existing presigned object store
   (`/api/media/uploads` → HEAD-verified READY → read through `/api/media/objects/[id]`), the same
   flow the course builder uses. Media is referenced **by id**, never by external URL. Ceilings from
   env (`MEDIA_MAX_COMMUNITY_IMAGE_BYTES` / `_VIDEO_`, sensible defaults).
3. **Articles / long-form posts** — a post gains an optional `title`, so a post can be a short share
   or a titled "article". "Articles" are on-platform long-form text; no external article embedding.
4. **AJAX autocomplete search** — a debounced search bar. `?autocomplete=1` returns title/snippet
   suggestions; the full query returns ranked results. Room-scoped when a `roomId` is supplied
   (inside a room), global across the caller's visible rooms on the community landing. Mirrors the
   coach-forum search already in the repo.
5. **"My posts" stats** — a tab listing the caller's own posts with like / repost / comment counts
   and moderation status, so members see how their posts are doing.
6. **Inert-link policy (liability-critical)** — `sanitizeCommunityText()` runs server-side on every
   post/comment/title: URLs are kept as **plain inert text**, never linkified and never unfurled;
   MyVow fetches no external content. Screenshots (uploaded images) are the sanctioned way to
   reference off-platform material. The renderer already never linkifies; this makes it a guarantee.
7. **Rooms, managers, moderation routing**
   - Seed 4 **default** rooms: *Healing from Divorce*, *Healing From a Strange Woman*,
     *My Husband Is Cheating*, *There Shall Be None Barren*. More are created from the admin console.
   - **Admin → Community Rooms** page: create / rename / reorder / deactivate / hide a room and
     **assign a human manager** to it.
   - **AI moderation now escalates to the room's assigned manager.** `moderateCommunityContent()`
     is unchanged in behaviour (never blocks submission; sets APPROVED / PENDING / REJECTED), but a
     PENDING/REJECTED item now surfaces in that room manager's queue (falling back to
     Admin/Super-Admin when a room has no manager). The manager and Admin/Super-Admin can hide or
     delete posts and ban a member from that room.
   - Author line shows first name (sealed identity) + a role badge
     (Coach / Staff / Ambassador / Admin / Member); anonymous posts show neutral **"Anonymous"**.

## Data model (Prisma + one hand-written migration)

`20260928190000_community_forum_v2`:

- `CovenantCommunityRoom` += `slug` (unique), `position` (int, ordering), `iconKey` (string?),
  `managerId` (String?, FK `User`, `onDelete: SetNull`), index on `(activeStatus, position)`.
- `CovenantCommunityPost` += `title` (String?), `editedAt` (DateTime?), `deletedAt` (DateTime?).
  Feed/search queries add `deletedAt: null`. Existing indexes kept.
- `CovenantCommunityComment` += `editedAt`, `deletedAt`.
- New `CovenantCommunityPostMedia` — `id`, `postId` (FK, cascade), `mediaId` (object-store id),
  `kind` (`IMAGE` | `VIDEO`), `position` (int), `createdAt`. Unique `(postId, position)`;
  index `(postId)`.
- New `CovenantCommunityRoomBan` — `id`, `roomId` (FK, cascade), `userId` (FK, cascade),
  `bannedById`, `reason` (String?), `createdAt`. Unique `(roomId, userId)`.
- CHECKs: `position >= 0`; media `kind` in the enum; a post's `deletedAt` nullable.

RLS: reads/writes for members go through the existing session-scoped path; owner-or-manager-or-admin
authorization is enforced in the action/route layer (a stranger gets **404, never 403**, so ids
cannot be probed — same rule as the course builder).

## Server actions & routes

Extend `src/app/actions/covenant-community.ts` (keep every existing export):
- `editCommunityPost(postId, { title?, content, mediaIds? })` — owner only; re-sanitises; re-moderates;
  re-attaches verified media; sets `editedAt`.
- `deleteCommunityPost(postId)` — owner, room manager, or admin; sets `deletedAt`; re-scores.
- `editCommunityComment` / `deleteCommunityComment` — same rules.
- `createCovenantCommunityPost` gains optional `title` and `mediaIds` (each verified to belong to the
  caller and be READY before attach).
- Moderation queue write: on PENDING/REJECTED, record the room's `managerId` (or null → admin queue).

New route handlers:
- `GET /api/community/search?q=&roomId=&autocomplete=` — `requireUser`, room-visibility check,
  returns `{ suggestions }` or `{ results }`. Bounded page size.
- `GET /api/community/my-posts?cursor=` — the caller's posts + counts + status, newest first, paged.
- Admin: `src/app/api/admin/community-rooms/route.ts` (list/create) and
  `.../community-rooms/[roomId]/route.ts` (rename/reorder/deactivate/hide/assign-manager),
  `.../community-rooms/[roomId]/ban/route.ts` (ban/unban a member). Staff-gated
  (ADMIN/SUPER_ADMIN; a room manager may hide/delete/ban within their room via the moderation
  surface).

Every new route: session check → authorization → zod validation → rate-limit on user-facing writes.

## UI

- `CommunityRoomPanel` / `CommunityPanel`: add the attachment picker (image/video) to the post form,
  edit & delete controls on the caller's own posts/comments, the debounced autocomplete search bar,
  a "My posts" tab, and role badges on the author line with neutral "Anonymous".
- Media renders through `/api/media/objects/[id]` (presigned GET); no external embeds.
- New **Admin → Community Rooms** page reusing the existing admin table/console components.
- Room-manager moderation surface reuses the existing community-moderation UI, filtered to the
  manager's rooms.

## No hard-coding / liability

- No hard-coded fees, keys, URLs, or reward amounts. Media ceilings and any limits come from env with
  documented defaults; secrets read lazily.
- AI never auto-publishes and never blocks submission; it only routes to a human (room manager →
  admin). All member HTML is rendered through the allow-listed, non-linkifying renderer.

## Tests (match the course-builder bar)

- **Unit:** `sanitizeCommunityText` (URLs → inert text, no unfurl), engagement re-score after
  edit/delete, media-ownership guard, search + autocomplete ranking and room scoping, permission
  matrix (owner / room manager / admin / stranger → 404), moderation routing to `managerId` vs admin
  fallback.
- **Integration (real Postgres):** post lifecycle with media + soft delete; cross-room and
  cross-user id smuggling refused as 404; room-manager powers (hide/delete/ban); search ranking;
  admin room create/assign-manager; RLS cases added to the phase-1 RLS integration suite.

## Not in this slice

Friends invites (14), groups & the 50-state directory + footer-nav link (15), prayer-circle live
video (16), testimonials (18), and the coach's own-forum on/off + branding controls on the coach
settings page (its own slice — see the roadmap). The heading update to "Myvow Covenant Safe
Community" is the only Slice-12 string it revisits; the internal system and its models remain
**Covenant community**.
