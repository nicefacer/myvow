# Slice 15b — Group chat, voice & media Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox syntax.

**Goal:** WhatsApp-style group chat (text + shared media + speak-instead-of-type voice messages) reusing the Conversation/Message backbone, plus user-level Block and a member context menu — transport is polling with a clean seam for websockets.

**Architecture:** `Conversation.groupId` links a group to a multi-participant conversation; `Message` gains `attachmentMediaId`+`kind`; new `Block` model. `src/lib/groups/chat.ts` (conversation + participant sync), `src/lib/chat/media.ts` (`assertChatMedia`), `src/lib/social/block.ts`; a unified `/api/conversations/[id]/messages` route (participant-gated) used by group + friend chat; UI in GroupsHub + FriendsHub.

**Tech Stack:** Next.js 15, Prisma/Postgres, Jest, browser MediaRecorder + presigned object store.

## Global Constraints
- Transport = polling (`GET .../messages?since=`); keep send/list API + client poll isolated so websockets can replace them later.
- Voice = MediaRecorder audio clip uploaded to object store (purpose `chat-audio`), sent as `VOICE`.
- Attachments: sender-owned, READY, chat purpose, scoped to the conversation (`assertChatMedia`).
- Conversation routes: participant-only, non-participant -> 404 (no id probing). Block is fail-closed.
- Media ceilings from env; no hard-coded limits/URLs; plain ASCII.
- Migration hand-written (migrate-diff shape, strip pgvector drop), residency-classify `Block`, apply to BOTH test + dev DBs via `prisma migrate deploy`; never `prisma migrate dev`.

---

## Task 1: Schema, migration, chat media purposes, assertChatMedia
**Files:** Modify `prisma/schema.prisma`, `src/lib/storage/media-policy.ts`, `src/lib/storage/media-service.ts`, `src/lib/residency/classification.ts`; Create `src/lib/chat/media.ts`, migration `20260929150000_group_chat`; Test `__tests__/chat-media-policy.test.ts`, `__tests__/chat-schema.integration.test.ts`.
**Produces:** `Conversation.groupId String? @unique`; `Message.attachmentMediaId String?` + `kind MessageKind` (enum TEXT/IMAGE/VIDEO/AUDIO/VOICE default TEXT); `Block` model (`blockerId`,`blockedId`,`@@unique`); purposes `chat-image`/`chat-video`/`chat-audio` (scope `conversation`); `assertChatMedia(tx, conversationId, userId, mediaId): Promise<'IMAGE'|'VIDEO'|'AUDIO'>`.

- [ ] Step 1: Schema edits (the three model changes + enum + Block, with User back-relations `blocksInitiated`/`blocksReceived`). Migrate-diff -> `migration.sql` (shadow DB on Docker pg 5433; strip pgvector DROP INDEX). Classify `Block` in residency (match how `follows`/`group_memberships` are classified). Apply to test + dev DBs; `db:check` no drift.
- [ ] Step 2: `media-policy.ts` — add the `MediaPurpose` members + `'conversation'` to the scope union + `MEDIA_PURPOSES` entries (image/webp/gif for chat-image; mp4/webm/mov for chat-video; audio/webm, audio/mpeg, audio/mp4, audio/ogg, audio/wav for chat-audio) with env vars. `media-service.ts` — `assertCanUploadTo` branch for `conversation` scope (scopeId = a conversation id; caller must be a participant) and `canReadMedia` allows participants to read chat media. Unit test `chat-media-policy.test.ts` (RED->GREEN) for the new purposes + ceilings.
- [ ] Step 3: `src/lib/chat/media.ts` `assertChatMedia` (mirror `src/lib/community/media.ts`): media owned by caller, READY, purpose in chat-*, scopeId === conversationId; else error `.status=404`; returns kind.
- [ ] Step 4: Integration test `chat-schema.integration.test.ts`: create a group conversation (groupId set, unique enforced), a Message with kind VOICE + attachmentMediaId, a Block row (unique enforced). Run scoped + `tsc`.
- [ ] Step 5: Commit `feat(chat): schema for group conversations, message media/kind, block + chat media purposes`.

---

## Task 2: Group conversation + unified messages API
**Files:** Create `src/lib/groups/chat.ts`, `src/app/api/conversations/[id]/messages/route.ts`; Modify the group join/leave (`src/app/api/groups/[id]/leave/route.ts`, `join/route.ts`) and `approveApplication` to sync participants; Test `__tests__/group-chat.integration.test.ts`.
**Consumes:** T1. **Produces:** `ensureGroupConversation(groupId): Promise<conversationId>` (create the conversation + add all current members as participants if missing), `syncGroupParticipants(groupId)`; `POST`/`GET /api/conversations/[id]/messages`.

- [ ] Step 1: Integration test (RED): `ensureGroupConversation` creates a conversation with groupId + all members as participants (idempotent); a member joining/leaving syncs participants; `POST` a TEXT message as a participant works, as a non-participant -> 404; `POST` a VOICE message with a valid chat-audio attachment works, with someone else's media -> 404; `GET ?since=` returns only newer messages.
- [ ] Step 2: Implement `chat.ts` (ensure/sync). Hook `syncGroupParticipants` into join, leave, remove, and `approveApplication` (owner added on create).
- [ ] Step 3: Implement the messages route: resolve session; participant check (404 if not); `POST` validates per kind (TEXT needs non-empty body; media kinds require `assertChatMedia`), creates the Message, bumps `lastMessageAt`; `GET ?since=` returns messages after the cursor with sender display name (public displayName) + attachment ids. Bounded page.
- [ ] Step 4: Run scoped tests + `tsc`. Commit `feat(chat): group conversations + unified messages API (polling)`.

---

## Task 3: Block + 1:1 messaging helper + feed hiding
**Files:** Create `src/lib/social/block.ts`, `src/app/api/social/block/route.ts`, `src/app/api/conversations/direct/route.ts`; Modify the messages send path (T2 route) + friend feed (`src/app/api/friends/feed/route.ts`) to honor blocks; Test `__tests__/social-block.integration.test.ts`.
**Consumes:** T1/T2. **Produces:** `blockUser(blockerId, blockedId)`, `unblockUser(...)`, `isBlockedEither(a,b): Promise<boolean>`; `POST/DELETE /api/social/block`; `POST /api/conversations/direct { userId }` -> get-or-create the 1:1 conversation.

- [ ] Step 1: Integration test (RED): block A<->B; `isBlockedEither` true either direction; a 1:1 send between a blocked pair is refused (404/403-as-404); friend feed excludes a blocked user's posts both ways; unblock restores; `POST /conversations/direct` returns a stable conversation for a pair (idempotent) and refuses if blocked.
- [ ] Step 2: Implement `block.ts`, the block route (fail-closed, self-block rejected), and the direct-conversation get-or-create. Add the block check to the messages POST (for 1:1 conversations: refuse if `isBlockedEither(sender, otherParticipant)`) and filter blocked users out of the friend feed.
- [ ] Step 3: Run scoped tests + `tsc`. Commit `feat(social): user-level block + direct conversation helper`.

---

## Task 4: Chat UI — group chat panel, voice recording, member menu, friend chat media
**Files:** Create `src/components/chat/ChatPanel.tsx`, `src/components/chat/VoiceRecorder.tsx`, `src/components/chat/MessageMedia.tsx`; Modify `src/components/groups/GroupsHub.tsx` (group chat tab + member context menu), `src/components/friends/FriendsHub.tsx` (voice/media in friend chat); Test `__tests__/chat-ui.test.tsx`.
**Consumes:** T2/T3 APIs + the presigned upload flow.
- [ ] Step 1: Component tests (RED): `ChatPanel` renders a message list from a mocked `GET`, sends a TEXT via `POST`, and polls (advances a fake timer -> second GET with `since`); a VOICE/AUDIO message renders an audio player; the member context menu shows Message/Block/Remove and firing Block calls the block API.
- [ ] Step 2: `VoiceRecorder` (MediaRecorder: record -> Blob -> presigned upload to `chat-audio` -> returns mediaId; graceful when unsupported). `MessageMedia` (renders image/video/audio by `/api/media/objects/[id]`). `ChatPanel` (list + poll `since` loop + text input + attach + voice; isolate the poll/send so websockets can replace it later).
- [ ] Step 3: Wire `ChatPanel` into GroupsHub as a "Chat" tab on an open group; add the member 3-dot menu (Message -> POST /conversations/direct then open ChatPanel; Block -> block API; Remove -> owner removes membership; Share media -> attach in the 1:1). Add voice/media to FriendsHub's existing chat via the same components.
- [ ] Step 4: Run `npx jest chat-ui` + `tsc`. Commit `feat(chat): group chat panel, voice messages, member menu, friend chat media`.

---

## Final verification
- [ ] `npx jest chat group-chat social-block --testPathIgnorePatterns 'node_modules' '[\\/]\.claude[\\/]'` + `npx jest groups friends` green; `tsc --noEmit` clean; `db:check` no drift; migration on dev DB.
- [ ] Do NOT push; controller merges to main.

## Spec coverage
Group conversation + participants (T1/T2), message media/kind + voice (T1/T2/T4), unified polling API (T2), block + enforcement + feed hiding (T3), member context menu message/block/remove/share (T4), friend-chat voice/media (T4), migration+residency+both-DBs (T1). Live calls (Slice 16) and 15c out of scope.
