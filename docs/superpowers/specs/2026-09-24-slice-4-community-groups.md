# Slice 4 - Community & Groups

Read the roadmap first. Depends on Slice 1. Reuse the existing `CommunityPanel`
(`src/components/community/CommunityPanel.tsx`) and Covenant community models
(`CovenantCommunityPost`, `CovenantCommunityComment`, community room models) - inspect the schema
before adding new models; extend rather than duplicate.

## Scope
1. Real thread system (all plans - The Village): posts (incl. ANONYMOUS option), comments, follow a
   thread/room, like/unlike, repost. Ranking: more-liked content is shown more (a simple engagement
   score for ordering). Safe rooms = forum categories.
2. Groups (all plans, WhatsApp-style, private by default): any user can create/join/delete their own
   group; default group features (members, group feed visible to members, post/comment). Member-run.
3. Prayer Circles (MIRACLE ONLY - gated via `plans.ts` feature `prayer_circles`): vetted communities
   led by approved leaders; content private to joined members; a directory of vetted circles.
4. Promotion of a group/event online+offline = pay-per-listing (reuse boost/PromotionRequest from Slice 2).
5. Moderation agent (`src/lib/ai/agents.ts moderateCommunityContent()`): only marriage/home-building,
   Christian, educative, wholesome content; flags/auto-removes off-policy or sensitive content. This is
   NOT a social network - state the norms in the UI. A human/staff review queue backs the agent.

## Real-time - DEFERRED to a later phase (owner: async text first; free/OSS/self-hostable only)
- MVP: async text (server actions + light polling or a self-hosted websocket like a small ws server;
  NO paid SaaS). Voice/video/podcast (group calls) come later - when added, use a free/open-source,
  self-hostable stack (e.g. a self-hosted LiveKit/Jitsi-style option), never a per-seat vendor unless
  the owner approves. Do not build WebRTC calls in this slice.

## Acceptance
- Threaded posts with anon option, like/repost/follow, engagement-ranked ordering.
- Users create/join private groups with member-only feeds.
- Prayer circles visible/joinable to Miracle only; others see an Upgrade nudge.
- Moderation agent flags off-policy content with a staff review queue; live calls explicitly deferred.
