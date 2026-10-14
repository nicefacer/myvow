# Slice 21 -- Coach "My Forum" settings + branding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give a coach, from their Settings page, the ability to enable/disable their forum, brand it (logo, slogan, accent color, contact), and toggle member features (post-approval, members-can-post, allow-comments, show-member-count) -- strengthening coach-forum v1 without rebuilding it.

**Architecture:** Add columns to the existing `CoachForum`; extend the v1 `access.ts` predicates to be settings-aware (the single gate every forum action already goes through); add a `coach-forum-logo` media purpose to the object store; extend `PATCH /api/coach/forum` + a logo upload endpoint; add a "My Forum" panel to the coach Settings page and render branding on the client forum page.

**Tech Stack:** Next.js 15 (App Router), Prisma/Postgres, Jest (node + jsdom), the existing coach-forum lib, the `src/lib/storage` media object store.

## Global Constraints
- Strengthen v1 -- never rebuild. All existing CoachForum models, categories, members, moderation, posts, comments, likes and their APIs keep working unchanged.
- Owner-only writes via the existing `requireOwnerForum`/`requireActor` gates in `src/lib/coach-forum/http.ts`.
- `isActive` defaults **true** (existing forums + members unaffected). A disabled forum: hidden from `memberForumsFor`, `canView` false for non-owners, posting/commenting blocked; the OWNER retains full access to manage/re-enable it.
- `brandColor` is a validated `^#[0-9a-fA-F]{6}$` string, applied ONLY as an inline color value, never as raw style text. `contactUrl` is http(s)-only; `contactEmail` is a valid email. Contact links carry `rel="noopener noreferrer"` and are never auto-followed.
- Logo: new media purpose `coach-forum-logo` (scope `coach-forum`, scopeId = forum id), only the owning coach may upload; readable by any signed-in user (low-sensitivity branding; forum page is sign-in gated anyway). Mirror the existing media patterns in `src/lib/storage/{media-policy,media-service}.ts`; do not invent a new storage path.
- Migration additive (migrate-diff shape; strip the pgvector `DROP INDEX "sermon_chunks_embedding_idx"`); `CoachForum` is ALREADY residency-classified (columns only -- do NOT add a classification entry); apply to BOTH `myvow_test` and `byhigm`; never `prisma migrate dev`. Plain ASCII only.
- Postgres is Docker `myvow-pg` on localhost:5433 (user/pass postgres/postgres); DBs `myvow_test`, `byhigm`, shadow `myvow_shadow`. Integration tests: `/** @jest-environment node */`, repoint `process.env.DATABASE_URL` to myvow_test BEFORE importing `@/lib/prisma`, `export {}`; run `npx jest <pat> --runInBand --testPathIgnorePatterns '\.claude/'`.

---

## Task 1: Schema columns + migration + settings PATCH

**Files:** Modify `prisma/schema.prisma` (CoachForum), `src/lib/coach-forum/forum.ts` (`updateSettings` type), `src/app/api/coach/forum/route.ts` (settings zod schema); Create migration `prisma/migrations/20261008130000_coach_forum_branding/migration.sql`; Test `__tests__/coach-forum-settings.integration.test.ts`.
**Produces:** the 9 new columns + a settings PATCH that persists and validates them.

- [ ] **Step 1: Add columns to `CoachForum` in `prisma/schema.prisma`** (after `postApprovalRequired`):

```prisma
  isActive       Boolean @default(true)
  slogan         String?
  logoMediaId    String?
  brandColor     String?
  contactEmail   String?
  contactUrl     String?
  membersCanPost Boolean @default(true)
  allowComments  Boolean @default(true)
  showMemberCount Boolean @default(false)
```

- [ ] **Step 2: Generate the migration (NOT `migrate dev`).**

```bash
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "postgresql://postgres:postgres@localhost:5433/myvow_shadow" --script \
  > prisma/migrations/20261008130000_coach_forum_branding/migration.sql
```

Edit `migration.sql`: delete any `DROP INDEX "sermon_chunks_embedding_idx";` line. The statements should be only `ALTER TABLE "coach_forums" ADD COLUMN ...` for the 9 columns (booleans NOT NULL with their defaults; the four text columns nullable).

- [ ] **Step 3: Apply to both DBs + generate.**

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/myvow_test" npx prisma migrate deploy
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/byhigm"     npx prisma migrate deploy
npx prisma generate
```

- [ ] **Step 4: Widen `updateSettings`** in `src/lib/coach-forum/forum.ts` to accept the new fields (keep it a pass-through `prisma.coachForum.update`):

```ts
export async function updateSettings(
  forumId: string,
  patch: {
    name?: string; description?: string | null; guidelines?: string | null; postApprovalRequired?: boolean
    isActive?: boolean; slogan?: string | null; brandColor?: string | null
    contactEmail?: string | null; contactUrl?: string | null
    membersCanPost?: boolean; allowComments?: boolean; showMemberCount?: boolean
  }
) {
  return prisma.coachForum.update({ where: { id: forumId }, data: patch })
}
```
(Note: `logoMediaId` is set by the Task-3 logo endpoint, not this generic settings patch.)

- [ ] **Step 5: Extend the PATCH zod schema** in `src/app/api/coach/forum/route.ts` (keep `.partial()`), adding:

```ts
    isActive: z.boolean(),
    slogan: z.string().trim().max(160).nullable(),
    brandColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #rrggbb color.').nullable(),
    contactEmail: z.string().trim().email().max(200).nullable(),
    contactUrl: z.string().trim().max(500).refine(
      (v) => { try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:' } catch { return false } },
      'Must be an http(s) URL.'
    ).nullable(),
    membersCanPost: z.boolean(),
    allowComments: z.boolean(),
    showMemberCount: z.boolean(),
```

- [ ] **Step 6 (RED->GREEN): Test** `__tests__/coach-forum-settings.integration.test.ts`: create a coach + their forum (reuse the coach-forum test fixtures already in `__tests__/` -- look for an existing coach-forum test), then call `updateSettings` with the new fields and assert they persist; assert the PATCH zod schema rejects `brandColor:'red'`, a non-http `contactUrl`, and a non-email `contactEmail` (test the schema directly or via the route). Run:

```bash
npx jest coach-forum-settings --runInBand --testPathIgnorePatterns '\.claude/'
```

- [ ] **Step 7: tsc + no-drift + commit.**

```bash
npx tsc --noEmit
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "postgresql://postgres:postgres@localhost:5433/myvow_shadow" --exit-code  # only the known pgvector artifact may differ
git add prisma/ src/lib/coach-forum/forum.ts src/app/api/coach/forum/route.ts __tests__/coach-forum-settings.integration.test.ts
git commit -m "feat(coach-forum): branding + feature-toggle columns + settings PATCH"
```

---

## Task 2: Settings-aware access predicates + enforcement

**Files:** Modify `src/lib/coach-forum/access.ts` (predicates + `memberForumsFor`), `src/lib/coach-forum/posts.ts` (enforce on post/comment create); Test `__tests__/coach-forum-access.test.ts` (unit, jsdom not needed -- node) + extend an existing posts integration test.
**Consumes:** Task 1 columns. **Produces:** `canView`/`canPost`/`canComment` honoring the flags; disabled forums excluded from the client list; post/comment create blocked when a toggle is off.

- [ ] **Step 1 (RED): Unit tests** `__tests__/coach-forum-access.test.ts` for the pure predicates with a settings object:
  - `canView('MEMBER', {isActive:false})` false; `canView('OWNER', {isActive:false})` true; `canView('MEMBER',{isActive:true})` true; BANNED/NONE always false.
  - `canPost('MEMBER', {isActive:true, membersCanPost:false})` false; true when `membersCanPost:true`; OWNER always true; a MEMBER on `isActive:false` false.
  - `canComment('MEMBER', {isActive:true, allowComments:false})` false; true when allowed; OWNER always true.

- [ ] **Step 2: Implement the predicates** in `access.ts`. Change the signatures to take the forum settings (keep them pure). Use a shared settings type:

```ts
export type ForumSettings = { isActive: boolean; membersCanPost: boolean; allowComments: boolean }

export function canView(role: ForumRole, s: Pick<ForumSettings, 'isActive'>): boolean {
  if (role === 'OWNER') return true
  if (role === 'MEMBER') return s.isActive
  return false
}
export function canPost(role: ForumRole, s: Pick<ForumSettings, 'isActive' | 'membersCanPost'>): boolean {
  if (role === 'OWNER') return true
  return role === 'MEMBER' && s.isActive && s.membersCanPost
}
export function canComment(role: ForumRole, s: Pick<ForumSettings, 'isActive' | 'allowComments'>): boolean {
  if (role === 'OWNER') return true
  return role === 'MEMBER' && s.isActive && s.allowComments
}
export function canModerate(role: ForumRole): boolean { return role === 'OWNER' }
```

Update EVERY caller of `canView`/`canPost` (grep them) to pass the forum's settings (they already load the forum, or add `isActive,membersCanPost,allowComments` to the existing select). In `memberForumsFor`, add `forum: { ... }` -> filter `isActive: true` in the membership query (`where: { userId, status:'ACTIVE', forum: { isActive: true } }`).

- [ ] **Step 3: Enforce on create** in `posts.ts` (and any client post/comment route): the post-create path calls `canPost(role, forum)` and throws `ForumError(403, ...)` when false; the comment-create path calls `canComment(role, forum)` and throws when false. Read `posts.ts` first to find the exact create functions and the role/forum they already resolve.

- [ ] **Step 4 (RED->GREEN): Integration** -- extend the existing coach-forum posts integration test (or add one): with `membersCanPost:false`, a MEMBER create throws 403 while the OWNER succeeds; with `allowComments:false`, a MEMBER comment throws 403 while the OWNER succeeds; `memberForumsFor` omits a member's forum once `isActive:false`.

```bash
npx jest coach-forum-access coach-forum --runInBand --testPathIgnorePatterns '\.claude/'
```

- [ ] **Step 5: tsc + commit.**

```bash
npx tsc --noEmit
git add src/lib/coach-forum/access.ts src/lib/coach-forum/posts.ts __tests__/coach-forum-access.test.ts __tests__/*coach-forum*
git commit -m "feat(coach-forum): settings-aware canView/canPost/canComment + disabled-forum hiding"
```

---

## Task 3: Logo media purpose + upload endpoint

**Files:** Modify `src/lib/storage/media-policy.ts` (scope union + `MediaPurpose` + MEDIA_PURPOSES entry), `src/lib/storage/media-service.ts` (`assertCanUploadTo` branch + `canReadMedia` branch); Create `src/app/api/coach/forum/logo/route.ts` (POST + DELETE); Test `__tests__/coach-forum-logo.integration.test.ts`.
**Consumes:** Task 1 `logoMediaId`. **Produces:** uploadable, readable forum logo + `logoMediaId` set/cleared.

- [ ] **Step 1: Add the purpose** in `media-policy.ts`: add `'coach-forum'` to the `scope` union (line ~39) and `'coach-forum-logo'` to the `MediaPurpose` union, and a MEDIA_PURPOSES entry:

```ts
  'coach-forum-logo': {
    prefix: 'coach-forum-logos',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' },
    defaultMaxBytes: 5 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COACH_FORUM_LOGO_BYTES',
    scope: 'coach-forum',
  },
```

- [ ] **Step 2: Upload authorization** in `media-service.ts` `assertCanUploadTo`: add a `scope === 'coach-forum'` branch -- scopeId is a forum id (cuid, not UUID); the owning coach only:

```ts
  } else if (scope === 'coach-forum') {
    const forum = await prisma.coachForum.findUnique({
      where: { id: scopeId },
      select: { profile: { select: { userId: true } } },
    })
    if (!forum || forum.profile.userId !== actor.userId) throw new MediaError(404, 'Forum not found.')
```

- [ ] **Step 3: Read authorization** in `canReadMedia`: add a branch (place it near the other branding branches):

```ts
  if (media.purpose === 'coach-forum-logo') {
    // Low-sensitivity branding shown on the (sign-in-gated) forum page; the
    // owner is handled above. Readable by any signed-in user; unguessable UUID id.
    return viewer !== null
  }
```

- [ ] **Step 4: Logo endpoint** `src/app/api/coach/forum/logo/route.ts`. Mirror the existing coach media upload route (presigned `createUpload` + the client completes via `/api/media/objects/[id]`, OR a direct `createServerUpload` if the route receives bytes -- follow whichever the existing coach-product/credential upload route does; READ one first). On a completed upload set `CoachForum.logoMediaId` for the owner's forum (resolve via `requireOwnerForum`). `DELETE` clears `logoMediaId` (leave the object for GC). Coach-gated.

- [ ] **Step 5 (RED->GREEN): Test** `__tests__/coach-forum-logo.integration.test.ts`: a coach uploads a `coach-forum-logo` to THEIR forum (scopeId = their forum id) via `createUpload`/`createServerUpload` with a fake ObjectStore and it succeeds + sets logoMediaId through the endpoint; a DIFFERENT coach uploading to that forum id -> MediaError 404 (scope rejects); `canReadMedia(signedInViewer, logoMedia)` true and `canReadMedia(null, logoMedia)` false. Mirror the Slice-13 media test (`assertCommunityMedia`) fake-store pattern.

```bash
npx jest coach-forum-logo --runInBand --testPathIgnorePatterns '\.claude/'
```

- [ ] **Step 6: tsc + commit.**

```bash
npx tsc --noEmit
git add src/lib/storage/media-policy.ts src/lib/storage/media-service.ts src/app/api/coach/forum/logo/route.ts __tests__/coach-forum-logo.integration.test.ts
git commit -m "feat(coach-forum): coach-forum-logo media purpose + upload/delete endpoint"
```

---

## Task 4: "My Forum" settings panel

**Files:** Create `src/components/coach/forum/BrandedForumHeader.tsx` (the shared presentational header, created here because the preview needs it first; Task 5 imports it) and `src/components/coach/forum/CoachForumSettings.tsx` (`'use client'`); Modify `src/app/coach/provider-dashboard/settings/page.tsx` (render the panel for coach-profile owners, above `AccountSettings`); Test `__tests__/coach-forum-settings-ui.test.tsx` (`jsdom`).
**Consumes:** Task 1 PATCH, Task 3 logo endpoint. **Produces:** the Settings panel + live preview.

- [ ] **Step 1 (RED): Component tests** (mock fetch): the panel loads `GET /api/coach/forum` and renders the current settings; toggling the enable switch and editing name/slogan/brandColor/contact + the four toggles and clicking Save sends a `PATCH /api/coach/forum` with those fields; the live preview reflects the edited name/slogan/brandColor; an invalid brandColor is prevented client-side or surfaces the server error inline. Copy the render/fetch-mock pattern from an existing `*.test.tsx`.

- [ ] **Step 2: Implement `BrandedForumHeader.tsx` then `CoachForumSettings.tsx`.** First create the shared pure presentational `BrandedForumHeader` (props: name, slogan?, logoUrl?, brandColor?, contactEmail?, contactUrl?, memberCount? -- `brandColor` applied ONLY as inline color/background, contact links `rel="noopener noreferrer"`, member count rendered only when provided). Then `CoachForumSettings`: load settings on mount; controlled inputs for name, slogan, guidelines, brandColor (an `<input type="color">` plus a hex field), contactEmail, contactUrl; switches for isActive, membersCanPost, allowComments, showMemberCount; a logo uploader hitting the Task-3 endpoint; a Save button PATCHing changed fields; and a live preview that renders `<BrandedForumHeader />` with the current edits (so the preview and the real page in Task 5 cannot drift).

- [ ] **Step 3: Wire into the settings page.** In `provider-dashboard/settings/page.tsx`, if the user owns a `CoachProfile`, render `<CoachForumSettings />` above `<AccountSettings .../>`; otherwise render `AccountSettings` alone (non-coaches unaffected). Resolve the profile server-side.

- [ ] **Step 4: Run + tsc + commit.**

```bash
npx jest coach-forum-settings-ui --runInBand --testPathIgnorePatterns '\.claude/'
npx tsc --noEmit
git add src/components/coach/forum/CoachForumSettings.tsx src/app/coach/provider-dashboard/settings/page.tsx __tests__/coach-forum-settings-ui.test.tsx
git commit -m "feat(coach-forum): My Forum settings panel in coach Settings + live preview"
```

---

## Task 5: Branded client forum page

**Files:** Modify `src/app/client/dashboard/coach-forums/[forumId]/page.tsx` (render the shared `BrandedForumHeader` from Task 4; resolve logo URL + member count; disabled -> notFound for non-owner); Test `__tests__/branded-forum-header.test.tsx` (`jsdom`).
**Consumes:** Tasks 1-4 (imports `BrandedForumHeader` created in Task 4). **Produces:** branding on the client forum page + the isActive gate there.

- [ ] **Step 1 (RED): Component test** for `BrandedForumHeader` (the Task-4 component): renders name, slogan, the `brandColor` accent (assert the inline style), a contact mailto for contactEmail and an external link (with `rel="noopener noreferrer"`) for contactUrl, the logo `<img>` when a logo URL is given, and the member count ONLY when a `memberCount` is passed.

- [ ] **Step 2: Wire the page.** In `coach-forums/[forumId]/page.tsx`: the forum select already loads name/guidelines -- add `isActive, slogan, logoMediaId, brandColor, contactEmail, contactUrl, showMemberCount` and the member `_count`. Resolve the logo object URL via the media object route the app already uses for a `logoMediaId`. Replace the plain `<h1>` block with `<BrandedForumHeader ... />`. Call `canView(role, forum)` with the loaded settings; a non-owner on a disabled forum -> `notFound()` (owner still sees it). Pass `memberCount` only when `showMemberCount`.

- [ ] **Step 3: Run + tsc + commit.**

```bash
npx jest branded-forum-header --runInBand --testPathIgnorePatterns '\.claude/'
npx tsc --noEmit
git add src/components/coach/forum/BrandedForumHeader.tsx "src/app/client/dashboard/coach-forums/[forumId]/page.tsx" __tests__/branded-forum-header.test.tsx
git commit -m "feat(coach-forum): branded client forum header + isActive view gate"
```

---

## Final verification
- [ ] `npx jest coach-forum --runInBand --testPathIgnorePatterns '\.claude/'` green; `npx tsc --noEmit` clean.
- [ ] `npx prisma migrate diff ... --exit-code` -> only the known pgvector artifact; migration applied to `byhigm` + `myvow_test`.
- [ ] Do NOT push. Controller merges to local main (owner pushes).

## Spec coverage
- 9 new CoachForum columns + validated settings PATCH: Task 1.
- settings-aware canView/canPost/canComment + disabled-forum hiding + create enforcement: Task 2.
- coach-forum-logo media purpose (scope/upload/read) + logo endpoint: Task 3.
- My Forum settings panel in coach Settings + live preview: Task 4.
- branded client forum header + isActive gate on the client page: Task 5.
- Not in scope (full palette, public forum landing, per-category branding, custom domains, digests): deferred per spec.
