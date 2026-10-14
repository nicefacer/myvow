# Slice 15b — WhatsApp-style group chat, voice & media (strengthen v1)

**Date:** 2026-09-29
**Read first:** `2026-09-28-phase-2-roadmap.md` (Slice 15), `2026-09-29-slice-15a-groups-formation-design.md`,
and inherited global rules. Second of Slice 15's three sub-slices (15a done; 15c next).

## Principle: reuse the messaging backbone, add what's missing
- Friend 1:1 chat already runs on `Conversation` / `ConversationParticipant` / `Message` (text-only) —
  see `src/app/api/friends/chat/route.ts`. Group chat REUSES this (a group = a multi-participant
  conversation). No parallel chat model.
- Groups v1 (15a) has posts/comments + membership; those stay. Chat is the new live surface.
- Media by id via the existing presigned object store.

## Owner decisions
- **Transport = polling now**, with a clean seam to add websockets later (the send/list API and the
  client poll loop are the only things that change when websockets arrive).
- **Voice message = speak instead of type:** tap-record captures audio (browser `MediaRecorder`),
  uploads it as an audio clip, and sends it as a `VOICE` message; playback is inline. Same for group
  and friend chat.
- Group chat reuses `Conversation`/`Message`; **Block is user-level** (all 1:1 messaging, not one
  group); posts/comments kept alongside chat.

## What ships

### 1. Group conversation
`Conversation` gains `groupId String? @unique` (nullable; a 1:1 conversation has none). A group's chat
conversation is created lazily (on first open / on approval) with every current group member added as
a `ConversationParticipant`; membership changes keep participants in sync (join adds, remove/leave
removes). `src/lib/groups/chat.ts`: `ensureGroupConversation(groupId)`, `syncGroupParticipants(groupId)`.

### 2. Message media + kind
`Message` gains `attachmentMediaId String?` (object-store id) and `kind` enum
`MessageKind { TEXT IMAGE VIDEO AUDIO VOICE }` (default TEXT). `body` stays (caption/text; may be empty
for a pure media/voice message). New media purposes in `media-policy.ts`: `chat-image`, `chat-video`,
`chat-audio` (VOICE and AUDIO both use `chat-audio`), scoped to the conversation
(`scope: 'conversation'`), with env ceilings. A message's attachment must be the sender's own, READY,
a chat purpose, and scoped to that conversation (`assertChatMedia`, mirroring `assertCommunityMedia`).

### 3. Send + poll API (group + friend, unified)
- `POST /api/conversations/[id]/messages` — sender must be a participant; body `{ kind, body?, attachmentMediaId? }`;
  validates per kind (TEXT needs body; IMAGE/VIDEO/AUDIO/VOICE need a verified attachment); refuses if
  a Block exists between sender and any 1:1 counterpart (see Block); updates `lastMessageAt`.
- `GET /api/conversations/[id]/messages?since=<cursor>` — participant-only; returns messages after the
  cursor (polling), newest bounded; attachments served via `/api/media/objects/[id]`.
  (The existing `friends/chat` route keeps working; new group + friend chat both use this unified route.)

### 4. Member context menu + Block + Remove
- **Message** a member -> open/create the 1:1 `Conversation` with them (existing helper).
- **Block** -> new `Block` model `{ id, blockerId, blockedId, createdAt, @@unique([blockerId, blockedId]) }`.
  `src/lib/social/block.ts`: `blockUser`, `unblockUser`, `isBlockedEither(a,b)`. Enforced in the
  message-send path (a 1:1 send is refused 403-as-404 when either side blocks the other) and hides the
  blocked user's posts/feed from the blocker (and vice versa) in the friend feed.
- **Remove** -> group OWNER removes a member's `GroupMembership` (and the conversation participant).
- **Share media** -> just sends an IMAGE/VIDEO/AUDIO message to the 1:1 conversation.

## Migration
`20260929150000_group_chat` — `Conversation.groupId` (unique, nullable), `Message.attachmentMediaId`+`kind`
(+ enum), `Block` model + `@@unique`. New chat media purposes are code-only (media-policy.ts). Hand-written
(migrate-diff shape, strip pgvector drop), residency-classify `Block`, apply to both DBs.

## No hard-coding / privacy
Media ceilings from env; no numbers/URLs hard-coded. Attachments are the sender's own, verified by id;
audio/media never bypasses the object-store access check. Block is fail-closed. Participant checks on
every conversation route (a non-participant gets 404, never 403 — no id probing). Plain ASCII only.

## Tests
- Unit: `assertChatMedia` (owner/READY/purpose/scope reject paths); message-kind validation (TEXT needs
  body, media kinds need attachment); `isBlockedEither`; chat media purposes.
- Integration (real Postgres): group conversation created with members as participants; join/leave/remove
  syncs participants; send text + voice (audio) + image; poll `since` returns only newer; a non-member
  gets 404; Block refuses the 1:1 send both directions and hides feed; a blocked pair cannot message.
- Component: group chat panel (renders messages, sends text, shows a voice-record control, plays an audio
  message); member context menu (Message/Block/Remove) fires the right calls.

## Not in scope
Live audio/video calls (that's Slice 16 prayer circles via LiveKit — voice MESSAGES here are async clips,
not calls); tagging groups on posts / share-to-group / notifications / oversight (15c). No change to the
group posts/comments feed or the directory.
