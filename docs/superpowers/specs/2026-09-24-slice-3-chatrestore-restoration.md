# Slice 3 - ChatRestore & Restoration

Read the roadmap first. Depends on Slice 1 (gating) + `src/lib/ai/agents.ts`.

## Scope
1. Three-tier chat volume (matrix): FREE = VERY LIMITED, STANDER = LIMITED, MIRACLE = UNLIMITED.
   PRODUCTION VALUES - owner-confirmed 2026-09-24, modeled on ChatGPT's rolling-window MESSAGE caps
   (count messages, NOT input/output tokens). Implement these exactly; no placeholders/stubs.
   - Window: a ROLLING (sliding) 3-hour window. The count is the number of the user's chat messages
     that received an assistant reply in the trailing 3 hours (rolling, not a fixed reset-from-first).
   - Caps per plan:
     * FREE (VERY LIMITED):   12 messages per rolling 3h.
     * STANDER (LIMITED):     80 messages per rolling 3h.  (mirrors ChatGPT Plus's classic 80/3h)
     * MIRACLE (UNLIMITED):   no user-facing cap. Keep a technical fair-use guard of 600 per rolling 3h
       plus a minimum 1s spacing between messages, solely to block scripted abuse - never surfaced as a
       limit unless egregiously exceeded.
   - SAFETY EXEMPTION (all plans): SOS, "Request A Human Help Now" (human escalation) and coach-handoff
     messages NEVER count against the cap and are NEVER blocked. Safety is never gated.
   - On limit reached (Free/Stander): the chat route returns a structured limit state (429-style) to the
     UI carrying the reset time (when the oldest message in the window ages out) and an Upgrade CTA
     (UpgradePanel). Never a hard dead-end; the human-help/SOS path stays available.
   - Enforcement (production, not the fixed counter): count the user's persisted chat turns in the
     trailing 3h. Prefer counting existing persisted conversation messages (they carry createdAt and a
     resolvable user/conversation) with an index on (conversation/user, createdAt). If per-user
     trailing-window counting over existing rows is not efficient, add a minimal
     `ChatUsageEvent { id, userId, createdAt @default(now()) }` with `@@index([userId, createdAt])`,
     written once per counted (non-safety) turn, and count rows where createdAt >= now()-3h. Do NOT
     rely on the fixed `covenantSubscription.messageCount`+`lastResetDate` alone (that is a fixed
     window; the rolling window is required). `messageCount` may remain as a cheap hint, but the
     trailing-window count is authoritative. Enforce in `src/app/api/chatrestore/chat/route.ts` before
     the model call; resolve the plan via `getUserPlan()` from Slice 1.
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
