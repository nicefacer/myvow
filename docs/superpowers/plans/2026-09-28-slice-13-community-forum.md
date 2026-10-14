# Slice 13 — Covenant Community Forum Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Strengthen the existing v1 "Covenant community" into a Discord-style forum: own-post edit/soft-delete, image/video attachments, titled articles, AJAX autocomplete search, a "my posts" view, an inert external-link policy, seeded + admin-managed rooms with assigned human managers, AI moderation that escalates to those managers, and author role badges.

**Architecture:** Extend the v1 in place. Server actions in `src/app/actions/covenant-community.ts` stay and grow; new pure/domain logic lands in a new `src/lib/community/*` module; a hand-written Prisma migration adds columns and two tables. Media reuses the existing presigned object store (`MediaObject` + `src/lib/storage/*`). Search mirrors `src/lib/coach-forum/search.ts`. Moderation escalation is a query over `room.managerId`, no denormalized column.

**Tech Stack:** Next.js 15 (route handlers + server actions + server components), Prisma/Postgres, Jest (node + jsdom), the object-store media service, `moderateCommunityContent()` in `src/lib/ai/agents.ts`.

## Global Constraints

- Display heading members see: **"Myvow Covenant Safe Community"** (DB/models stay `CovenantCommunity*`). This is the public community for ALL platform users, distinct from the coach forum.
- Anonymous posts render the neutral label **"Anonymous"** (never "Anonymous Sister").
- No hard-coded fees, keys, URLs, or limits in feature code. Media ceilings come from env with defaults (`MEDIA_MAX_COMMUNITY_IMAGE_BYTES` default 10 MB, `MEDIA_MAX_COMMUNITY_VIDEO_BYTES` default 2000000000).
- AI moderation never blocks submission and never auto-publishes; it only sets status (APPROVED/PENDING/REJECTED) and routes PENDING/REJECTED to a human (room manager, else admin).
- External links are inert: user text is rendered as plain, non-clickable text and MyVow never fetches/unfurls external content. An HTML `<a href>` a user pastes keeps its visible text and loses the href.
- Authorization returns **404, never 403**, when a caller may not see/act on an id (no id probing) — same rule as the course builder.
- Plain ASCII only in source (non-ASCII is transliterated in this repo); write escapes and verify by codepoint count where needed.
- Migrations are hand-written in `migrate diff` shape; verify with `npm run db:check`. New models must be classified in `src/lib/residency/classification.ts`.
- Tests: unit under jsdom or node; integration tests use `@jest-environment node`, repoint `DATABASE_URL` to `myvow_test` before requiring `@/lib/prisma`, mock `@/lib/ai/agents`, `export {}` at top, unique run tag. Run `npm run test:db:reset` before integration runs.

---

## File Structure

- `src/lib/community/sanitize.ts` — `sanitizeCommunityText` (inert-link + tag strip). **New.**
- `src/lib/community/access.ts` — `canModerateRoom`, `roleBadgeLabel`, `resolveActor`. **New.**
- `src/lib/community/rooms.ts` — room CRUD, manager assignment, bans. **New.**
- `src/lib/community/search.ts` — `searchCommunityPosts`, `autocompleteCommunityPosts`. **New.**
- `src/lib/community/media.ts` — `assertCommunityMedia`. **New.**
- `src/app/actions/covenant-community.ts` — extend: title+mediaIds on create, edit/delete post & comment. **Modify.**
- `src/lib/storage/media-policy.ts` — add `community-image`/`community-video` purposes + `community-room` scope. **Modify.**
- `src/lib/storage/media-service.ts` — extend `assertCanUploadTo` and `canReadMedia` for `community-room`. **Modify.**
- `src/app/api/community/search/route.ts` — search + autocomplete. **New.**
- `src/app/api/community/my-posts/route.ts` — caller's posts + counts. **New.**
- `src/app/api/admin/community-rooms/route.ts` + `[roomId]/route.ts` + `[roomId]/ban/route.ts` — admin room mgmt. **New.**
- `src/components/community/*` — attachment picker, edit/delete controls, search bar, "My posts" tab, role badges, heading rename. **Modify/New.**
- `src/app/admin/community-rooms/page.tsx` — admin rooms UI. **New.**
- `prisma/schema.prisma` + `prisma/migrations/20260928230000_community_forum_v2/migration.sql` — model changes. **Modify/New.**
- `prisma/seed.ts` (or existing seed) — seed 4 default rooms idempotently. **Modify.**
- `src/lib/residency/classification.ts` — classify the two new models. **Modify.**
- Tests under `__tests__/community-*.{test.ts,test.tsx,integration.test.ts}`. **New.**

---

## Task 1: Inert-link text sanitizer

**Files:**
- Create: `src/lib/community/sanitize.ts`
- Test: `__tests__/community-sanitize.test.ts`

**Interfaces:**
- Produces: `sanitizeCommunityText(raw: string, maxLen?: number): string` — strips HTML tags (keeping an anchor's visible text, dropping its href), removes control chars, collapses runs of blank lines, trims, and caps length (default 5000). Bare URLs are left untouched as plain text.

- [ ] **Step 1: Write the failing test**

```ts
import { sanitizeCommunityText } from '@/lib/community/sanitize'

describe('sanitizeCommunityText', () => {
  it('drops an anchor href but keeps its visible text', () => {
    expect(sanitizeCommunityText('See <a href="http://evil.com">this guide</a> now'))
      .toBe('See this guide now')
  })
  it('removes script/style and other tags entirely', () => {
    expect(sanitizeCommunityText('hi<script>steal()</script><b>there</b>')).toBe('hithere')
  })
  it('leaves a bare url as plain text (renderer never linkifies)', () => {
    expect(sanitizeCommunityText('read https://myvow.test/x please'))
      .toBe('read https://myvow.test/x please')
  })
  it('collapses 3+ blank lines to a single blank line and trims', () => {
    expect(sanitizeCommunityText('a\n\n\n\nb   ')).toBe('a\n\nb')
  })
  it('caps length', () => {
    expect(sanitizeCommunityText('x'.repeat(20), 10)).toHaveLength(10)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest community-sanitize -t sanitizeCommunityText`
Expected: FAIL — cannot find module `@/lib/community/sanitize`.

- [ ] **Step 3: Write minimal implementation**

```ts
/**
 * Community post/comment text is plain text. This strips any HTML a user
 * pastes so no markup, and in particular no clickable/unfurled link, survives:
 * an anchor keeps only its visible text, every other tag is removed. Bare URLs
 * are left as plain text; the renderer never turns them into links, so MyVow
 * never displays or fetches off-platform content (owner's link policy).
 */
export function sanitizeCommunityText(raw: string, maxLen = 5000): string {
  const noTags = String(raw ?? '')
    // <script>/<style> ... </...> including contents
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    // any remaining tag (opening/closing) -> removed, keeping inner text
    .replace(/<\/?[a-z][^>]*>/gi, '')
  const noControl = noTags.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  const collapsed = noControl
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return collapsed.slice(0, maxLen)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest community-sanitize`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/community/sanitize.ts __tests__/community-sanitize.test.ts
git commit -m "feat(community): inert-link text sanitizer"
```

---

## Task 2: Schema + migration (columns, media table, ban table)

**Files:**
- Modify: `prisma/schema.prisma` (models `CovenantCommunityRoom`, `CovenantCommunityPost`, `CovenantCommunityComment`; add `CovenantCommunityPostMedia`, `CovenantCommunityRoomBan`, enum `CommunityMediaKind`)
- Create: `prisma/migrations/20260928230000_community_forum_v2/migration.sql`
- Modify: `src/lib/residency/classification.ts`
- Test: `__tests__/community-schema.integration.test.ts`

**Interfaces:**
- Produces: new columns `CovenantCommunityRoom.{slug,position,iconKey,managerId}`, `CovenantCommunityPost.{title,editedAt,deletedAt}`, `CovenantCommunityComment.{editedAt,deletedAt}`; models `CovenantCommunityPostMedia{ id, postId, mediaId, kind, position, createdAt }`, `CovenantCommunityRoomBan{ id, roomId, userId, bannedById, reason, createdAt }`.

- [ ] **Step 1: Edit `prisma/schema.prisma`** — add to `CovenantCommunityRoom`:

```prisma
  slug       String  @unique @default(cuid())
  position   Int     @default(0)
  iconKey    String?
  managerId  String?
  manager    User?   @relation("CommunityRoomManager", fields: [managerId], references: [id], onDelete: SetNull)
  bans       CovenantCommunityRoomBan[]
```

Add to `CovenantCommunityPost`: `title String?`, `editedAt DateTime?`, `deletedAt DateTime?`, and `media CovenantCommunityPostMedia[]`. Add to `CovenantCommunityComment`: `editedAt DateTime?`, `deletedAt DateTime?`. Append:

```prisma
enum CommunityMediaKind { IMAGE VIDEO }

model CovenantCommunityPostMedia {
  id        String                @id @default(cuid())
  postId    String
  post      CovenantCommunityPost @relation(fields: [postId], references: [id], onDelete: Cascade)
  mediaId   String                @db.Uuid
  kind      CommunityMediaKind
  position  Int                   @default(0)
  createdAt DateTime              @default(now())
  @@unique([postId, position])
  @@index([postId])
  @@map("covenant_community_post_media")
}

model CovenantCommunityRoomBan {
  id         String                @id @default(cuid())
  roomId     String
  room       CovenantCommunityRoom @relation(fields: [roomId], references: [id], onDelete: Cascade)
  userId     String
  user       User                  @relation("CommunityRoomBanUser", fields: [userId], references: [id], onDelete: Cascade)
  bannedById String
  reason     String?
  createdAt  DateTime              @default(now())
  @@unique([roomId, userId])
  @@map("covenant_community_room_bans")
}
```

Add the back-relations on `User` (near existing community relations): `communityRoomsManaged CovenantCommunityRoom[] @relation("CommunityRoomManager")` and `communityRoomBans CovenantCommunityRoomBan[] @relation("CommunityRoomBanUser")`.

- [ ] **Step 2: Generate the migration SQL by diff (do not use from-schema-datasource)**

Run (per the repo's migrate workflow memory):
```bash
npx prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --script > prisma/migrations/20260928230000_community_forum_v2/migration.sql
```
Then open the file and **delete any `DROP INDEX ... pgvector`/embedding lines** the diff always emits (they are noise from an unrelated extension). Confirm the SQL only adds columns, the enum `CommunityMediaKind`, and the two tables with their FKs/indexes. Add `CHECK (position >= 0)` to both new tables and to the room `position` column.

- [ ] **Step 3: Classify the new models for residency**

In `src/lib/residency/classification.ts`, add `covenant_community_post_media` and `covenant_community_room_bans` alongside the existing `covenant_community_*` entries (same residency class as `covenant_community_posts`).

- [ ] **Step 4: Apply to the test DB and verify drift-free**

```bash
npm run test:db:reset
npm run db:check
```
Expected: `db:check` reports no drift; reset completes.

- [ ] **Step 5: Write + run the schema integration test**

```ts
/** @jest-environment node */
export {}
process.env.DATABASE_URL = new URL('/myvow_test', process.env.DATABASE_URL).toString()
/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
/* eslint-enable @typescript-eslint/no-require-imports */

it('persists new room, post title/soft-delete and post media', async () => {
  const room = await prisma.covenantCommunityRoom.create({ data: { name: 'R', description: 'd', slug: `s-${Date.now()}` } })
  const u = await prisma.user.create({ data: { email: `c-${Date.now()}@t.test`, firstName: 'A', lastName: 'B' } })
  const post = await prisma.covenantCommunityPost.create({ data: { roomId: room.id, userId: u.id, content: 'hi', title: 'T' } })
  await prisma.covenantCommunityPost.update({ where: { id: post.id }, data: { deletedAt: new Date(), editedAt: new Date() } })
  await prisma.covenantCommunityPostMedia.create({ data: { postId: post.id, mediaId: crypto.randomUUID(), kind: 'IMAGE', position: 0 } })
  const found = await prisma.covenantCommunityPost.findUnique({ where: { id: post.id }, include: { media: true } })
  expect(found?.title).toBe('T'); expect(found?.deletedAt).not.toBeNull(); expect(found?.media).toHaveLength(1)
})
```
Run: `npx jest community-schema.integration`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260928230000_community_forum_v2 src/lib/residency/classification.ts __tests__/community-schema.integration.test.ts
git commit -m "feat(community): schema + migration for media, room managers, bans, titles"
```

---

## Task 3: Community media purposes

**Files:**
- Modify: `src/lib/storage/media-policy.ts`, `src/lib/storage/media-service.ts`
- Create: `src/lib/community/media.ts`
- Test: `__tests__/community-media-policy.test.ts`

**Interfaces:**
- Consumes: `MEDIA_PURPOSES`, `checkUpload`, `createUpload`, `assertCanUploadTo` (Task references existing code).
- Produces: purposes `'community-image'`, `'community-video'` with `scope: 'community-room'`; `assertCommunityMedia(tx, roomId, userId, mediaId): Promise<'IMAGE'|'VIDEO'>` in `src/lib/community/media.ts` (throws 404-style error otherwise).

- [ ] **Step 1: Write the failing test**

```ts
import { MEDIA_PURPOSES, isMediaPurpose, checkUpload, maxBytesFor } from '@/lib/storage/media-policy'

describe('community media purposes', () => {
  it('registers community-image and community-video with community-room scope', () => {
    expect(isMediaPurpose('community-image')).toBe(true)
    expect(MEDIA_PURPOSES['community-image'].scope).toBe('community-room')
    expect(MEDIA_PURPOSES['community-video'].scope).toBe('community-room')
  })
  it('allows jpeg for image and rejects it for video', () => {
    expect(checkUpload({ purpose: 'community-image', contentType: 'image/jpeg', sizeBytes: 100 }).ok).toBe(true)
    expect(checkUpload({ purpose: 'community-video', contentType: 'image/jpeg', sizeBytes: 100 }).ok).toBe(false)
  })
  it('reads the image ceiling from env', () => {
    expect(maxBytesFor('community-image', { MEDIA_MAX_COMMUNITY_IMAGE_BYTES: '123456' } as any)).toBe(123456)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest community-media-policy`
Expected: FAIL — `'community-image'` not assignable / undefined scope.

- [ ] **Step 3: Implement in `media-policy.ts`**

Add `'community-image' | 'community-video'` to the `MediaPurpose` union, add `'community-room'` to the `scope` union type, and add entries:

```ts
  'community-image': {
    prefix: 'community-images',
    types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' },
    defaultMaxBytes: 10 * 1024 * 1024,
    envVar: 'MEDIA_MAX_COMMUNITY_IMAGE_BYTES',
    scope: 'community-room',
  },
  'community-video': {
    prefix: 'community-videos',
    types: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' },
    defaultMaxBytes: 2_000_000_000,
    envVar: 'MEDIA_MAX_COMMUNITY_VIDEO_BYTES',
    scope: 'community-room',
  },
```

- [ ] **Step 4: Implement upload authorization in `media-service.ts`**

In `assertCanUploadTo`, add a branch for the `community-room` scope: the scopeId is a room id (cuid); allow any signed-in actor to upload to an existing, active, non-hidden room they are not banned from:

```ts
  } else if (scope === 'community-room') {
    const room = await prisma.covenantCommunityRoom.findUnique({ where: { id: scopeId }, select: { activeStatus: true } })
    if (!room || !room.activeStatus) throw new MediaError(404, 'Room not found.')
    const banned = await prisma.covenantCommunityRoomBan.findUnique({ where: { roomId_userId: { roomId: scopeId, userId: actor.userId } } })
    if (banned) throw new MediaError(404, 'Room not found.')
  }
```

In `canReadMedia` (wherever purpose->reader is decided), allow any signed-in viewer to read `community-image`/`community-video` (community is public to all platform users; signed-out gets 404).

- [ ] **Step 5: Implement `assertCommunityMedia`**

```ts
import type { Prisma, PrismaClient } from '@prisma/client'
type Tx = Prisma.TransactionClient | PrismaClient

/** A MediaObject attached to a community post must be the caller's own, READY,
 * a community image/video, and uploaded for that room. Returns its kind. */
export async function assertCommunityMedia(tx: Tx, roomId: string, userId: string, mediaId: string): Promise<'IMAGE' | 'VIDEO'> {
  const media = await tx.mediaObject.findUnique({
    where: { id: mediaId },
    select: { ownerUserId: true, purpose: true, scopeId: true, status: true },
  })
  if (!media || media.ownerUserId !== userId || media.status !== 'READY' || media.scopeId !== roomId.toLowerCase()) {
    const err = new Error('Attachment not found.') as Error & { status?: number }
    err.status = 404
    throw err
  }
  if (media.purpose === 'community-image') return 'IMAGE'
  if (media.purpose === 'community-video') return 'VIDEO'
  const err = new Error('Attachment not found.') as Error & { status?: number }
  err.status = 404
  throw err
}
```

- [ ] **Step 6: Run tests**

Run: `npx jest community-media-policy`
Expected: PASS (3 tests). Also run `npx tsc --noEmit` on touched files if quick.

- [ ] **Step 7: Commit**

```bash
git add src/lib/storage/media-policy.ts src/lib/storage/media-service.ts src/lib/community/media.ts __tests__/community-media-policy.test.ts
git commit -m "feat(community): image/video upload purposes + attach guard"
```

---

## Task 4: Access helpers (role badge, room moderation)

**Files:**
- Create: `src/lib/community/access.ts`
- Test: `__tests__/community-access.test.ts`

**Interfaces:**
- Produces: `roleBadgeLabel(role: string): string`; `canModerateRoom(user: { id: string; role: string }, room: { managerId: string | null }): boolean`.

- [ ] **Step 1: Write the failing test**

```ts
import { roleBadgeLabel, canModerateRoom } from '@/lib/community/access'

it('maps roles to badge labels', () => {
  expect(roleBadgeLabel('COACH')).toBe('Coach')
  expect(roleBadgeLabel('STAFF')).toBe('Staff')
  expect(roleBadgeLabel('ADMIN')).toBe('Admin')
  expect(roleBadgeLabel('SUPER_ADMIN')).toBe('Admin')
  expect(roleBadgeLabel('VOLUNTEER')).toBe('Ambassador')
  expect(roleBadgeLabel('MEMBER')).toBe('Member')
  expect(roleBadgeLabel('GUEST')).toBe('Member')
})

it('lets the assigned manager and admins moderate, no one else', () => {
  expect(canModerateRoom({ id: 'm', role: 'MEMBER' }, { managerId: 'm' })).toBe(true)
  expect(canModerateRoom({ id: 'x', role: 'ADMIN' }, { managerId: 'm' })).toBe(true)
  expect(canModerateRoom({ id: 'x', role: 'SUPER_ADMIN' }, { managerId: null })).toBe(true)
  expect(canModerateRoom({ id: 'x', role: 'MEMBER' }, { managerId: 'm' })).toBe(false)
})
```

- [ ] **Step 2: Run to verify it fails.** Run: `npx jest community-access` — FAIL (module missing).

- [ ] **Step 3: Implement**

```ts
export function roleBadgeLabel(role: string): string {
  switch (role) {
    case 'COACH': return 'Coach'
    case 'STAFF': return 'Staff'
    case 'ADMIN':
    case 'SUPER_ADMIN': return 'Admin'
    case 'VOLUNTEER': return 'Ambassador'
    default: return 'Member'
  }
}

export function canModerateRoom(user: { id: string; role: string }, room: { managerId: string | null }): boolean {
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') return true
  return room.managerId != null && room.managerId === user.id
}
```

- [ ] **Step 4: Run to verify it passes.** Run: `npx jest community-access` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/community/access.ts __tests__/community-access.test.ts
git commit -m "feat(community): role badge + room moderation access helpers"
```

---

## Task 5: Rooms domain + admin room management API

**Files:**
- Create: `src/lib/community/rooms.ts`
- Create: `src/app/api/admin/community-rooms/route.ts`, `.../[roomId]/route.ts`, `.../[roomId]/ban/route.ts`
- Test: `__tests__/community-rooms.integration.test.ts`

**Interfaces:**
- Consumes: `canModerateRoom` (Task 4), `prisma`.
- Produces: `listRooms(opts?: { includeInactive?: boolean }): Promise<Room[]>`, `createRoom(input: { name: string; description: string; managerId?: string | null; iconKey?: string | null }): Promise<Room>`, `updateRoom(roomId, patch: { name?; description?; iconKey?; position?; activeStatus?; managerId? }): Promise<Room>`, `banFromRoom(roomId, userId, bannedById, reason?): Promise<void>`, `unbanFromRoom(roomId, userId): Promise<void>`, `isBanned(roomId, userId): Promise<boolean>`. Routes are ADMIN/SUPER_ADMIN gated.

- [ ] **Step 1: Write the failing integration test** (mirrors `coach-forum.integration.test.ts` bootstrap)

```ts
/** @jest-environment node */
export {}
process.env.DATABASE_URL = new URL('/myvow_test', process.env.DATABASE_URL).toString()
/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const rooms = require('@/lib/community/rooms') as typeof import('@/lib/community/rooms')
/* eslint-enable @typescript-eslint/no-require-imports */
const run = `${Date.now()}`

it('creates, assigns a manager, deactivates, and bans', async () => {
  const mgr = await prisma.user.create({ data: { email: `mgr-${run}@t.test`, firstName: 'M', lastName: 'G' } })
  const room = await rooms.createRoom({ name: `Healing ${run}`, description: 'd', managerId: mgr.id })
  expect(room.managerId).toBe(mgr.id)
  const active = await rooms.listRooms()
  expect(active.find((r) => r.id === room.id)).toBeTruthy()
  await rooms.updateRoom(room.id, { activeStatus: false })
  expect((await rooms.listRooms()).find((r) => r.id === room.id)).toBeFalsy()
  expect((await rooms.listRooms({ includeInactive: true })).find((r) => r.id === room.id)).toBeTruthy()
  const member = await prisma.user.create({ data: { email: `mem-${run}@t.test`, firstName: 'A', lastName: 'B' } })
  await rooms.banFromRoom(room.id, member.id, mgr.id, 'policy')
  expect(await rooms.isBanned(room.id, member.id)).toBe(true)
  await rooms.unbanFromRoom(room.id, member.id)
  expect(await rooms.isBanned(room.id, member.id)).toBe(false)
})
```

- [ ] **Step 2: Run to verify it fails.** Run: `npx jest community-rooms.integration` — FAIL (module missing).

- [ ] **Step 3: Implement `src/lib/community/rooms.ts`**

```ts
import { prisma } from '@/lib/prisma'

export async function listRooms(opts: { includeInactive?: boolean } = {}) {
  return prisma.covenantCommunityRoom.findMany({
    where: opts.includeInactive ? {} : { activeStatus: true },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  })
}
export async function createRoom(input: { name: string; description: string; managerId?: string | null; iconKey?: string | null }) {
  const max = await prisma.covenantCommunityRoom.aggregate({ _max: { position: true } })
  return prisma.covenantCommunityRoom.create({
    data: {
      name: input.name.trim().slice(0, 120),
      description: input.description.trim().slice(0, 1000),
      managerId: input.managerId ?? null,
      iconKey: input.iconKey ?? null,
      position: (max._max.position ?? -1) + 1,
    },
  })
}
export async function updateRoom(roomId: string, patch: { name?: string; description?: string; iconKey?: string | null; position?: number; activeStatus?: boolean; managerId?: string | null }) {
  return prisma.covenantCommunityRoom.update({ where: { id: roomId }, data: patch })
}
export async function banFromRoom(roomId: string, userId: string, bannedById: string, reason?: string) {
  await prisma.covenantCommunityRoomBan.upsert({
    where: { roomId_userId: { roomId, userId } },
    create: { roomId, userId, bannedById, reason: reason ?? null },
    update: { bannedById, reason: reason ?? null },
  })
}
export async function unbanFromRoom(roomId: string, userId: string) {
  await prisma.covenantCommunityRoomBan.deleteMany({ where: { roomId, userId } })
}
export async function isBanned(roomId: string, userId: string): Promise<boolean> {
  return (await prisma.covenantCommunityRoomBan.count({ where: { roomId, userId } })) > 0
}
```

- [ ] **Step 4: Implement the admin routes** — each uses the existing staff-gate pattern (find the repo's admin guard, e.g. `requireStaff`/`requireRole(['ADMIN','SUPER_ADMIN'])`; grep an existing `src/app/api/admin/*/route.ts` and copy its guard). `POST /api/admin/community-rooms` (zod `{ name, description, managerId? }` → `createRoom`), `GET` (→ `listRooms({ includeInactive: true })`), `PATCH /[roomId]` (zod partial → `updateRoom`), `POST /[roomId]/ban` (zod `{ userId, reason? }` → `banFromRoom`), `DELETE /[roomId]/ban` (→ `unbanFromRoom`). Validate the assigned `managerId` is a real user. Return 404 for a missing room.

- [ ] **Step 5: Run to verify it passes.** Run: `npx jest community-rooms.integration` — PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/community/rooms.ts src/app/api/admin/community-rooms __tests__/community-rooms.integration.test.ts
git commit -m "feat(community): rooms domain + admin room management API"
```

---

## Task 6: Post/comment create with title+media, edit, soft-delete

**Files:**
- Modify: `src/app/actions/covenant-community.ts`
- Test: `__tests__/community-actions.integration.test.ts`

**Interfaces:**
- Consumes: `sanitizeCommunityText` (T1), `assertCommunityMedia` (T3), `canModerateRoom` (T4), existing `moderateCommunityContent`, `recomputeEngagement`.
- Produces: `createCovenantCommunityPost(input: { roomId: string; content: string; title?: string; isAnonymous?: boolean; mediaIds?: string[] }): Promise<{ id: string }>` (signature widened to an object; update the one caller in `GeneralAnonymousPostForm`), `editCommunityPost(postId, patch: { content?: string; title?: string; mediaIds?: string[] }): Promise<void>`, `deleteCommunityPost(postId): Promise<void>`, `editCommunityComment(commentId, content): Promise<void>`, `deleteCommunityComment(commentId): Promise<void>`.

- [ ] **Step 1: Write the failing integration test** (bootstrap as Task 5; mock `@/lib/ai/agents` → `moderateCommunityContent` APPROVED, and `getServerSession` to return a chosen user's email). Cover: create with title sanitised + media attached; owner edit sets `editedAt` and re-sanitises; owner delete sets `deletedAt` and drops it from a room read; a stranger's edit/delete throws (404); a room manager can delete another member's post; media that isn't the caller's is refused.

```ts
it('creates with title+media, edits, and soft-deletes as owner; stranger refused', async () => {
  // ... create room + author + a READY community-image MediaObject scoped to room ...
  asUser(author.email)
  const { id } = await actions.createCovenantCommunityPost({ roomId: room.id, content: 'hi <a href="http://x">link</a>', title: 'T', mediaIds: [media.id] })
  const created = await prisma.covenantCommunityPost.findUnique({ where: { id }, include: { media: true } })
  expect(created?.content).toBe('hi link')            // sanitised
  expect(created?.media).toHaveLength(1)
  await actions.editCommunityPost(id, { content: 'edited' })
  expect((await prisma.covenantCommunityPost.findUnique({ where: { id } }))?.editedAt).not.toBeNull()
  asUser(stranger.email)
  await expect(actions.deleteCommunityPost(id)).rejects.toThrow()
  asUser(author.email)
  await actions.deleteCommunityPost(id)
  expect((await prisma.covenantCommunityPost.findUnique({ where: { id } }))?.deletedAt).not.toBeNull()
})
```

- [ ] **Step 2: Run to verify it fails.** Run: `npx jest community-actions.integration` — FAIL.

- [ ] **Step 3: Implement** — widen `createCovenantCommunityPost` to take the object, `sanitizeCommunityText` the content+title, moderate, create the post, then in the same transaction verify each `mediaId` via `assertCommunityMedia(tx, roomId, userId, mediaId)` and create `covenantCommunityPostMedia` rows (position by index, cap 10). Add `editCommunityPost` (owner-only: throw `{status:404}` if `post.userId !== caller`; re-sanitise; re-moderate; replace media set; set `editedAt`). Add `deleteCommunityPost` (owner OR `canModerateRoom` on the post's room → set `deletedAt`; else 404; then `recomputeEngagement`). Add comment edit/delete mirrors. Keep every existing export unchanged. Update `GeneralAnonymousPostForm.tsx`'s call to the new object signature.

- [ ] **Step 4: Run to verify it passes.** Run: `npx jest community-actions.integration` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/actions/covenant-community.ts src/components/community/GeneralAnonymousPostForm.tsx __tests__/community-actions.integration.test.ts
git commit -m "feat(community): titled posts, media attach, owner/manager edit + soft-delete"
```

---

## Task 7: Moderation queue for room managers

**Files:**
- Create: `src/lib/community/moderation.ts`
- Modify: `src/app/api/admin/community-moderation/route.ts` (add a manager-scoped mode) OR add `src/app/api/community/moderation/route.ts`
- Test: `__tests__/community-moderation.integration.test.ts`

**Interfaces:**
- Consumes: `canModerateRoom`, `prisma`.
- Produces: `pendingForModerator(user: { id: string; role: string }): Promise<PendingItem[]>` — PENDING/REJECTED posts+comments in rooms the user manages; ADMIN/SUPER_ADMIN see all rooms.

- [ ] **Step 1: Write the failing integration test** — two rooms, room A managed by mgrA. Create a PENDING post in each. `pendingForModerator(mgrA)` returns only room A's; `pendingForModerator(admin)` returns both.

- [ ] **Step 2: Run to verify it fails.**

- [ ] **Step 3: Implement `pendingForModerator`**

```ts
import { prisma } from '@/lib/prisma'

export async function pendingForModerator(user: { id: string; role: string }) {
  const isAdmin = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN'
  const roomWhere = isAdmin ? {} : { managerId: user.id }
  return prisma.covenantCommunityPost.findMany({
    where: { deletedAt: null, moderationStatus: { in: ['PENDING', 'REJECTED'] }, room: roomWhere },
    orderBy: { createdAt: 'asc' },
    include: { room: { select: { id: true, name: true, managerId: true } } },
  })
}
```

- [ ] **Step 4: Add the route** — `GET /api/community/moderation` resolves the actor, returns `pendingForModerator(actor)`; a non-manager non-admin gets an empty list (not 403). Reuse the app's session/actor helper.

- [ ] **Step 5: Run to verify it passes.**

- [ ] **Step 6: Commit**

```bash
git add src/lib/community/moderation.ts src/app/api/community/moderation __tests__/community-moderation.integration.test.ts
git commit -m "feat(community): AI-flagged items escalate to the room manager"
```

---

## Task 8: Search + autocomplete

**Files:**
- Create: `src/lib/community/search.ts` (mirror `src/lib/coach-forum/search.ts`)
- Create: `src/app/api/community/search/route.ts`
- Test: `__tests__/community-search.test.ts` (unit with a mocked prisma) + assertions inside the actions integration test for ranking

**Interfaces:**
- Produces: `searchCommunityPosts(rawQuery: string, opts: { roomId?: string; roomIds?: string[] }, limit?: number)`, `autocompleteCommunityPosts(rawQuery: string, opts: { roomId?: string; roomIds?: string[] }, limit?: number)`. Both filter `deletedAt: null`, `moderationStatus: 'APPROVED'`, `repostOfId: null`, match `title`/`content` (autocomplete: title only), rank title-first then engagement. `roomId` scopes to one room; otherwise `roomIds` bounds to the caller's visible rooms.

- [ ] **Step 1: Write the failing test** — assert `searchCommunityPosts` builds a `where` with `deletedAt: null`, scopes by `roomId`, and orders title matches first (call it against `myvow_test` in a node test, seeding two posts: title-match ranks above body-only match).

- [ ] **Step 2: Run to verify it fails.**

- [ ] **Step 3: Implement** — copy `normalizeQuery`, `searchPosts`, `autocompletePosts` from coach-forum/search.ts, renaming to the community models and adding `deletedAt: null`; scope with `roomId ? { roomId } : { roomId: { in: roomIds } }`.

- [ ] **Step 4: Add the route** — `GET /api/community/search?q=&roomId=&autocomplete=1`: `requireUser`; if `roomId` present verify the room is active and the caller isn't banned (else 404); else compute the caller's visible room ids (`listRooms()` ids). Return `{ suggestions }` when `autocomplete=1`, else `{ results }`. Bounded limit.

- [ ] **Step 5: Run to verify it passes.**

- [ ] **Step 6: Commit**

```bash
git add src/lib/community/search.ts src/app/api/community/search __tests__/community-search.test.ts
git commit -m "feat(community): room-scoped + global search with autocomplete"
```

---

## Task 9: My-posts API

**Files:**
- Create: `src/app/api/community/my-posts/route.ts`
- Test: covered in `__tests__/community-actions.integration.test.ts` (add a case) or a small route test

**Interfaces:**
- Produces: `GET /api/community/my-posts?cursor=` → `{ posts: Array<{ id, roomId, roomName, title, snippet, likeCount, repostCount, commentCount, moderationStatus, createdAt }>, nextCursor }`, newest first, the caller's own non-deleted posts.

- [ ] **Step 1: Write the failing test** — author creates 2 posts, another user 1; `GET` as author returns exactly the author's 2 with correct counts.
- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement** — `requireUser`; `prisma.covenantCommunityPost.findMany({ where: { userId, deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 21, ... include comment count via `_count` })`; derive `snippet` from `content.slice(0,140)`; cursor paginate.
- [ ] **Step 4: Run to verify it passes.**
- [ ] **Step 5: Commit**

```bash
git add src/app/api/community/my-posts __tests__/community-actions.integration.test.ts
git commit -m "feat(community): my-posts endpoint with engagement counts"
```

---

## Task 10: Room feed UI — badges, Anonymous, media, edit/delete, search, My posts

**Files:**
- Modify: `src/components/community/CommunityRoomPanel.tsx`, `CommunityPanel.tsx`, `GeneralAnonymousPostForm.tsx`, `PostEngagementBar.tsx`
- Create: `src/components/community/CommunitySearchBar.tsx`, `src/components/community/PostAuthorLine.tsx`, `src/components/community/PostMediaAttach.tsx`, `src/components/community/MyPostsTab.tsx`, `src/components/community/PostOwnerMenu.tsx`
- Test: `__tests__/community-ui.test.tsx`

**Interfaces:**
- Consumes: `roleBadgeLabel` (T4), the search/my-posts endpoints (T8/T9), the edit/delete actions (T6), the media upload flow (`/api/media/uploads` + `/complete`).

- [ ] **Step 1: Write the failing component tests** (jsdom): (a) the author line renders a first name + role badge and "Anonymous" for anonymous posts (never "Sister"); (b) `CommunityRoomPanel` heading path shows no "Safe Community"→ instead the room name, and `CommunityPanel` renders "Myvow Covenant Safe Community"; (c) the owner menu shows Edit/Delete only on the caller's own post; (d) `CommunitySearchBar` calls the search endpoint (debounced) and lists suggestions.

```tsx
import { render, screen } from '@testing-library/react'
import { PostAuthorLine } from '@/components/community/PostAuthorLine'
it('shows role badge and neutral Anonymous', () => {
  render(<PostAuthorLine firstName="Grace" role="COACH" isAnonymous={false} createdAt={new Date().toISOString()} />)
  expect(screen.getByText('Grace')).toBeInTheDocument()
  expect(screen.getByText('Coach')).toBeInTheDocument()
  const { container } = render(<PostAuthorLine firstName="Grace" role="MEMBER" isAnonymous createdAt={new Date().toISOString()} />)
  expect(container).toHaveTextContent('Anonymous')
  expect(container).not.toHaveTextContent('Sister')
})
```

- [ ] **Step 2: Run to verify it fails.** Run: `npx jest community-ui` — FAIL.

- [ ] **Step 3: Rename the heading** — in `CommunityPanel.tsx:65` change `Myvow Safe Community` to `Myvow Covenant Safe Community`; add a "Welcome to Myvow Covenant Safe Community" line on the landing.

- [ ] **Step 4: Build `PostAuthorLine`** (first name + `roleBadgeLabel(role)` badge, or "Anonymous"), and swap the inline author markup in `CommunityRoomPanel` to use it, passing each post/comment author's `role` (extend the room query to select `user: { select: { id: true, role: true } }`, and pass roles into `firstNameFor`/badge).

- [ ] **Step 5: Build `PostMediaAttach`** — reuses the presigned upload: POST `/api/media/uploads` `{ purpose: 'community-image'|'community-video', scopeId: roomId, contentType, sizeBytes, originalName }` → PUT bytes → POST `.../complete` → collect `mediaId`s; pass them into `createCovenantCommunityPost`. Render attached media in the feed via `/api/media/objects/[id]`.

- [ ] **Step 6: Build `PostOwnerMenu`** — Edit/Delete calling `editCommunityPost`/`deleteCommunityPost`; shown when `post.userId === currentUserId` or the viewer can moderate the room. A soft-deleted post renders a tombstone.

- [ ] **Step 7: Build `CommunitySearchBar`** (debounced fetch to `/api/community/search`, `?roomId=` when inside a room, autocomplete dropdown) and `MyPostsTab` (fetch `/api/community/my-posts`, list with counts). Mount both in `CommunityRoomPanel`/`CommunityPanel`.

- [ ] **Step 8: Run to verify it passes.** Run: `npx jest community-ui` — PASS.

- [ ] **Step 9: Verify in the running app** (per the never-run-a-second-dev-server memory: use the owner's running server). Open a room, post text + an image, edit it, delete it, search with autocomplete, open My posts; confirm no console/network errors via the browser tools.

- [ ] **Step 10: Commit**

```bash
git add src/components/community __tests__/community-ui.test.tsx
git commit -m "feat(community): feed UI - badges, media, edit/delete, search, my posts, heading"
```

---

## Task 11: Admin Community Rooms page + seed 4 default rooms

**Files:**
- Create: `src/app/admin/community-rooms/page.tsx` (+ client component)
- Modify: `prisma/seed.ts` (or the repo's seed entry)
- Modify: the admin sidebar/nav to add "Community Rooms"
- Test: `__tests__/community-rooms-admin-ui.test.tsx` + a seed idempotency assertion in `community-rooms.integration.test.ts`

**Interfaces:**
- Consumes: the admin room API (T5).

- [ ] **Step 1: Write the failing seed test** — calling the seed's room-seeding function twice leaves exactly the 4 default rooms (idempotent), named exactly: `Healing from Divorce`, `Healing From a Strange Woman`, `My Husband Is Cheating`, `There Shall Be None Barren`.

```ts
it('seeds the four default rooms idempotently', async () => {
  await seedDefaultCommunityRooms(prisma)
  await seedDefaultCommunityRooms(prisma)
  const names = (await prisma.covenantCommunityRoom.findMany({ where: { slug: { startsWith: 'default-' } } })).map((r) => r.name).sort()
  expect(names).toEqual(['Healing From a Strange Woman', 'Healing from Divorce', 'My Husband Is Cheating', 'There Shall Be None Barren'])
})
```

- [ ] **Step 2: Run to verify it fails.**

- [ ] **Step 3: Implement `seedDefaultCommunityRooms(prisma)`** — upsert 4 rooms by a stable `slug` (`default-healing-from-divorce`, etc.) so re-running is a no-op; wire it into the main seed. Names are the exact strings above.

- [ ] **Step 4: Build the admin page** — a table of rooms (name, manager, status, post count) with create / rename / reorder / activate-deactivate / assign-manager / hide controls calling the T5 API; reuse existing admin table/console components (grep `src/app/admin/*/page.tsx` for the pattern). Add "Community Rooms" to the admin nav.

- [ ] **Step 5: Write + run a small admin-UI test** (renders the table from a mocked list, fires "create", asserts POST payload).

- [ ] **Step 6: Run to verify it passes.** Run: `npx jest community-rooms-admin-ui community-rooms.integration`

- [ ] **Step 7: Commit**

```bash
git add src/app/admin/community-rooms prisma/seed.ts __tests__/community-rooms-admin-ui.test.tsx __tests__/community-rooms.integration.test.ts
git commit -m "feat(community): admin rooms page + seed 4 default rooms"
```

---

## Final verification (after all tasks)

- [ ] Run the full course/community-adjacent suites and typecheck:

```bash
npx jest community
npx tsc --noEmit
```
Expected: all community tests green; no new type errors. Investigate any failure per systematic-debugging before proceeding.

- [ ] Confirm the migration applies cleanly on a fresh DB (`npm run test:db:reset && npm run db:check`) and that `next build` is unaffected (the never-run-a-second-dev-server memory: isolate with `NEXT_DIST_DIR` if you build).

- [ ] Do NOT push. Report status; the owner integrates and pushes.

## Spec coverage check (self-review)

- Own-post edit/soft-delete → T6. Media attachments → T2/T3/T6/T10. Titled articles → T2/T6. AJAX autocomplete (room + global) → T8/T10. My-posts stats → T9/T10. Inert-link policy → T1 (+ non-linkifying renderer, unchanged). Seed 4 rooms + admin management + manager assignment → T5/T11. AI escalates to room manager → T7. Role badges + neutral Anonymous → T4/T10. Heading "Myvow Covenant Safe Community" → T10. 404-not-403, no-hardcoding, env ceilings, residency, tests → constraints honored across tasks.
