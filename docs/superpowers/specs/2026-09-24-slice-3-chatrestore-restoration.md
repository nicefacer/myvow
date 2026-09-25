# Slice 3 - ChatRestore & Restoration

Read the roadmap first. Depends on Slice 1 (gating) + `src/lib/ai/agents.ts`.

## Scope
1. Three-tier chat volume (matrix): FREE = VERY LIMITED, STANDER = LIMITED, MIRACLE = UNLIMITED.
   - Enforce via `covenantSubscription.messageCount` + per-tier caps in the chat route
     (`src/app/api/chatrestore/chat/route.ts`). Reset window already exists (lastResetDate).
     Placeholder caps until owner confirms numbers; structure the three tiers now.
   - When a Free/Stander user hits the cap, show an Upgrade nudge (`<FeatureLock>`/UpgradePanel), never a hard dead-end.
2. Keyword SOS + coach handoff (safety - NEVER gated, all plans):
   - The chat route already detects crisis (recordModelDetectedCrisis, escalationSource CHAT_ASSISTANT
     -> coach dashboard). Extend: on severe keywords trigger an immediate SOS UI (crisis resources +
     "Request A Human Help Now") and, on handoff, show a list of VETTED, HIGH-RANKING, ACTIVE coaches
     (query coaches by verified + ranking + recent activity). Reuse the existing escalation + audited
     coach reveal (`/api/coach/escalation-reveal`). Severity tiers drive SOS-vs-handoff.
   - All AI severity classification via `src/lib/ai/agents.ts`.
3. Remove the old "General Support Day X of 7" tracker widget and the "View your 7-day plan" links
   from the ChatRestore dashboard surfaces (client/ambassador/staff dashboard pages already have the
   link; also any in-chat plan banner). The 7-day plan generator lib can stay for now but is not
   surfaced in the dashboard.
4. Start Your Restoration - SIDEBAR PLACEHOLDER ONLY this slice: a "coming soon" page describing the
   founder-led (Ivuoma Chimaobi) step-by-step training + progress tracker (7 days to 9 months). It is
   a SEPARATE MONTHLY PAID PLAN, implemented in a LATER slice - no purchase/tracker yet.

## Acceptance
- Free/Stander/Miracle get distinct message allowances with an upgrade path, never a hard wall.
- Severe crisis triggers SOS; handoff shows vetted/active/high-ranking coaches; safety never gated.
- Old 7-day-plan UI removed from dashboards; Start Your Restoration shows as coming soon.
