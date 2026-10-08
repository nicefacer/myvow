# Slice 21 -- Coach "My Forum" settings + branding + feature toggles

**Date:** 2026-10-07
**Read first:** coach-forum v1 (`src/lib/coach-forum/{access,forum,posts,http}.ts`, `prisma` CoachForum family),
the media object store (`src/lib/media/{media-policy,media-service}.ts`), shared `AccountSettings`
(`src/components/account/AccountSettings.tsx`), Slice 17's `blog-ai-image` media purpose (an existing
broadly-readable branding purpose to mirror).

Strengthens coach-forum v1 -- does NOT rebuild it. All v1 models, actions, roles, categories, members,
moderation, posts, comments and likes stay exactly as they are.

## What coach-forum v1 already does (preserve)
- One `CoachForum` per coach profile, auto-created on first use (`ownerForumFor`). Fields: name, description,
  guidelines, postApprovalRequired.
- Categories CRUD; members (add by email / ban / remove); posts (moderation PENDING/APPROVED, pin), comments,
  likes. Roles OWNER/MEMBER/BANNED/NONE gate canPost/canModerate/canView (`access.ts`). Forum is members-only.
- APIs: `GET/PATCH /api/coach/forum` (settings), categories, members, pending, post moderation.
- Surfaces: coach management at `provider-dashboard/community`; clients at `/client/dashboard/coach-forums`
  (+ `/[forumId]`). The coach Settings page renders only shared `AccountSettings`.

## Owner decisions
- `isActive` defaults **true** (existing forums + members keep working; a coach opts OUT).
- Logo is **uploaded via the object store** (new media purpose), not the coach avatar.
- Expose **all four** feature toggles: postApprovalRequired (exists), membersCanPost, allowComments,
  showMemberCount.
- The controls live in the **coach Settings page** as a new "My Forum" panel.
- One `brandColor` accent (not a full palette) for v1. Contact = optional email + optional external link.

## What ships

### 1. Model -- new columns on `CoachForum` (additive)
`isActive Boolean @default(true)`, `slogan String?`, `logoMediaId String?`, `brandColor String?`
(stored as a `#rrggbb` string), `contactEmail String?`, `contactUrl String?`,
`membersCanPost Boolean @default(true)`, `allowComments Boolean @default(true)`,
`showMemberCount Boolean @default(false)`. `CoachForum` is already residency-classified (columns only, no
new entry). Migration additive; strip the pgvector drop; apply to both DBs.

### 2. Access predicates (extend v1 `access.ts` -- the ONE gate)
The pure predicates gain the forum's settings so every action path enforces the toggles consistently.
Keep the existing signatures working by overloading/adding settings-aware variants used by the resolvers:
- `canView`: a non-owner (MEMBER) can view only when `isActive`; OWNER always. BANNED/NONE unchanged (false).
- `canPost`: OWNER always; MEMBER only when `isActive && membersCanPost`.
- `canComment` (new): OWNER always; MEMBER only when `isActive && allowComments`.
- `canModerate`: unchanged (OWNER only).
`memberForumsFor` excludes forums with `isActive=false` (a disabled forum disappears from the client's list).
`viewerRoleFor` is unchanged (role is identity); the isActive gate lives in the predicates + list query so the
OWNER keeps full access to a disabled forum (to re-enable/manage it). Comment-create and post-create paths
(`posts.ts` / the client forum routes) call `canComment` / `canPost` with the forum settings and 403/blocked
when a toggle is off.

### 3. Logo media purpose
Add `coach-forum-logo` to `MEDIA_PURPOSES` in `media-policy.ts`: ownerUserId = the coach, scopeId = the
forum id, scope-checked so only the owning coach can upload to their own forum. Read access: low-sensitivity
branding, readable the same way Slice 17's `blog-ai-image` is (broadly/anonymous-readable via an exact
`=== 'coach-forum-logo'` match -- never a wildcard), so the logo renders on the members' forum page and the
Settings preview. Upload uses the existing presigned PUT + `/api/media/objects/[id]` flow (or
`createServerUpload`/`putBytes` where a server-side write fits the pattern). Image magic-byte verified
(reuse the Slice-17 verification already in `createServerUpload`).

### 4. APIs
- `PATCH /api/coach/forum`: extend the existing zod settings schema with the new fields --
  `slogan` (trim, max 160, nullable), `brandColor` (regex `^#[0-9a-fA-F]{6}$`, nullable), `contactEmail`
  (zod email, nullable), `contactUrl` (reuse an http(s)-only validator, nullable), `isActive`,
  `membersCanPost`, `allowComments`, `showMemberCount` (booleans). `updateSettings` in `forum.ts` already
  spreads the patch -- widen its type to include the new fields. Owner-only (existing requireOwnerForum gate).
- Logo: `POST /api/coach/forum/logo` (coach-gated) -> create a `coach-forum-logo` MediaObject upload for the
  owner's forum and, on completion, set `CoachForum.logoMediaId`. Mirror the existing media upload endpoints;
  do not invent a new storage path. A `DELETE` clears `logoMediaId` (the object is left to media GC).

### 5. UI -- "My Forum" panel in coach Settings
`provider-dashboard/settings/page.tsx` renders `AccountSettings` today. Add a `CoachForumSettings` section
ABOVE or BELOW it (only for users who own a coach profile): a client component that loads `GET /api/coach/forum`
and edits -- the enable/disable switch, name, slogan, guidelines, logo upload, `brandColor` picker, contact
email + link, and the four toggles -- PATCHing on save. Include a small **live preview** (the branded header as
clients will see it: logo + name + slogan + accent + contact + optional member count). The existing
`provider-dashboard/community` management page is unchanged (it stays the categories/members/moderation hub).

### 6. Branded client forum page
`/client/dashboard/coach-forums/[forumId]` header renders the branding: logo (via the media object URL),
name, slogan, `brandColor` accent on the header/primary actions, a "Contact" affordance (mailto for
contactEmail, external link for contactUrl -- `rel="noopener noreferrer"`, never auto-followed), and the
member count when `showMemberCount`. A disabled forum (`isActive=false`) is `notFound()` for a non-owner here
(canView false), unchanged for the owner's management view. The list page (`/client/dashboard/coach-forums`)
drops disabled forums via `memberForumsFor`.

## No hard-coding / privacy / safety
Owner-only writes (existing `requireOwnerForum`). `brandColor` is a validated hex (no arbitrary CSS injection
-- apply it only as an inline color value, never as raw style text). `contactUrl` is http(s)-only; contact
links are never auto-followed and carry `rel="noopener noreferrer"`. The logo is low-sensitivity branding, not
PHI; still scoped so only the owning coach can upload to their forum. No change to who may read the forum feed
beyond the new `isActive` gate. Member identities on the member page stay as v1 renders them. Plain ASCII only
(repo transliterates non-ASCII).

## Tests
- Access predicates: `canView`/`canPost`/`canComment` honor `isActive`/`membersCanPost`/`allowComments`
  (OWNER always; MEMBER gated; BANNED/NONE false); `memberForumsFor` excludes a disabled forum; the owner
  still resolves OWNER on a disabled forum.
- PATCH settings: new fields persist; `brandColor` rejects a non-hex; `contactUrl` rejects a non-http(s);
  `contactEmail` rejects a non-email; owner-only (non-owner -> the existing gate's status).
- Logo: a coach can upload a `coach-forum-logo` to THEIR forum and it sets `logoMediaId`; a coach cannot
  upload to another coach's forum (scope rejects); read of the logo object succeeds for a forum viewer.
- Post/comment gating: with `membersCanPost=false` a member's post is blocked (owner still posts); with
  `allowComments=false` a member's comment is blocked (owner still comments).
- Component: the My Forum panel loads settings, toggles the switch, edits branding, and PATCHes; the preview
  reflects edits; the client forum header renders logo/slogan/accent/contact and the member count only when
  `showMemberCount`.

## Not in scope
A full color palette (one accent only), a public (non-member) forum landing page, per-category branding,
custom domains, email digests. Slices 18 (testimonials) and 16b (prayer recording) are separate and need
LiveKit.
