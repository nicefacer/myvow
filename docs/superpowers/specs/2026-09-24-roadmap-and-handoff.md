# MyVow Dashboards Build - Roadmap & Cloud-Agent Hand-off

This is the ENTRY POINT for the cloud agent continuing this build. Read this first, then the
per-slice specs in this folder. Build slices in order; each is independently shippable.

Base branch: `scripture-integrity`. Target repo: GitHub `myvow` (connected by the owner).
The local machine may go offline; continue autonomously from the committed state + these specs.

## Global rules (apply to EVERY slice)
1. Plan-gating: use `src/lib/plans.ts` (built in Slice 1). Never hard-code tier checks in features.
2. AI: every model call goes through `src/lib/ai/agents.ts` (a thin wrapper over the existing
   `src/lib/ai/` Together/Llama client). This is the swap point for the owner's future self-hosted
   MyVow Llama models - NO paid provider assumptions in feature code.
3. Identity/PHI: never read User.firstName/lastName/phone/address directly; go through
   `src/lib/identity.ts` (`getIdentity`/`getIdentities`). See the PHI cutover notes.
4. Money: real payments use Stripe (`src/lib/stripe.ts`). The boost `CARD` path is a simulation - do
   not use it for real user fees.
5. Shared UI: one component per feature under `src/components/<feature>/`, imported by ALL role
   dashboards (client, ambassador, staff) so they stay identical - same pattern as `PortalShell`
   and `AccountSettings`.
6. Migrations: follow the owner's Prisma workflow - `migrate diff --from-migrations` + `deploy`,
   strip the pgvector `DROP INDEX` every diff emits, classify each new model's data residency.
7. Tests: node-env integration suites, serial, repoint-then-require, `export {}`. Run the suite
   before opening a PR. Do NOT start a second dev server; the owner runs one on port 3000.
8. Verify before done: typecheck (`npx tsc --noEmit`) each slice; features must degrade gracefully
   when the AI model/signals or Stripe keys are absent (mirror `covenant-plan.ts` fallback pattern).
9. Do not delete or weaken other contributors' in-progress work (PHI cutover, scripture integrity).

## Authoritative plan-gating matrix (owner-confirmed 2026-09-24)
Plans: FREE, STANDER (Covenant Stander), MIRACLE (Miracle Mirror). tier lives on
`covenantSubscription.tier`; GUEST -> treat as FREE.

| Feature | Free | Stander | Miracle |
|---|---|---|---|
| Community / The Village (forums, threads, anon posts, Question Box) | yes | yes | yes |
| Daily check-ins & mood tracker | yes | yes | yes |
| ChatRestore - crisis triage + SOS + coach handoff (safety, NEVER gated) | yes | yes | yes |
| ChatRestore chat volume | VERY LIMITED | LIMITED | UNLIMITED |
| Learning Path + Gamified Quizzes & Homework | - | yes | yes |
| Custom AI Prayer & Fasting Plans | - | - | yes |
| Couples-Linked Account Progress | - | - | yes |
| Retreats access | - | - | yes |
| Support: ticket + email + AI agent | yes | yes | yes |
| Support: live chat + faster/priority | - | yes | yes (priority) |
| Shop (browse/order/pay + AI recs) | yes | yes | yes |
| Blog: read + author (community + submit-to-public, admin-approved) | yes | yes | yes |
| Events/Programs: browse/book/pay + promote (pay-per-listing, admin-approved) | yes | yes | yes |
| Friends (invite, follow, feed, friend chat, affiliate payout) | yes | yes | yes |
| Community Groups (create/join, WhatsApp-style) | yes | yes | yes |
| Prayer Circles (vetted, led) | - | - | YES (Miracle only) |
| Testimonials (post + read wall of testimonies) | yes | yes | yes |
| Start Your Restoration | see note | see note | see note |

NOTE - Start Your Restoration: it is NOT a tier feature. It is a SEPARATE MONTHLY PAID PLAN
(founder-led training + progress tracker, 7 days to 9 months). Implement LATER. For now show it in
the sidebar as "coming soon" (no purchase yet). Do not gate it via the FREE/STANDER/MIRACLE matrix.

ChatRestore volume (owner-confirmed 2026-09-24, ChatGPT-style rolling MESSAGE caps, not tokens):
ROLLING 3-hour window; FREE = 12 msgs/3h, STANDER = 80 msgs/3h, MIRACLE = unlimited (fair-use guard
600/3h + 1s spacing). Safety (SOS / human-help / coach handoff) never counts and is never blocked.
On limit: structured 429-style state with reset time + Upgrade CTA, never a dead-end. Full spec and
enforcement (rolling-window count, not the fixed counter) in `2026-09-24-slice-3-chatrestore-restoration.md`.
These are production values - implement exactly, no placeholders.

## Slices (build in this order)
- Slice 1 - Foundation: `2026-09-24-slice-1-foundation.md`. Gating engine + `<FeatureLock>` +
  sidebar restructure (adds Friends, Support, Testimonials, Start Your Restoration [coming soon],
  Upgrade pinned bottom) + Upgrade page + basic Support tickets + Testimonials feature.
- Slice 2 - Commerce & content: `2026-09-24-slice-2-commerce-content.md`. Shop, Blog (community vs
  public), Events/Programs browse+book+promote/approval.
- Slice 3 - ChatRestore & Restoration: `2026-09-24-slice-3-chatrestore-restoration.md`. Three-tier
  chat volume, keyword SOS + coach handoff (vetted/active list), remove old 7-day-plan UI, Start
  Your Restoration placeholder ("coming soon").
- Slice 4 - Community & groups: `2026-09-24-slice-4-community-groups.md`. Real threads, groups
  (WhatsApp-style), Miracle-only prayer circles, moderation agent; live calls DEFERRED (async first,
  free/OSS/self-hostable providers when added).
- Slice 5 - Friends & affiliate: `2026-09-24-slice-5-friends.md`. Invites, follow/feed, friend chat,
  affiliate payout on ChatRestore referrals, private friend groups, pay-for-a-friend, moderation.
- Slice 6 - Support & AI agents: `2026-09-24-slice-6-support-ai.md`. Tickets (done in Slice 1) +
  live chat (paid) + instant AI support agent; all via `src/lib/ai/agents.ts`.
- Slice 7 - Postgres RLS (DB hardening): `2026-09-25-slice-7-postgres-rls.md`. Phase 1 BUILT on
  branch `slice-7-postgres-rls` (9 sensitive tables, current_setting('app.user_id')). NOTE: superseded
  by Slice 8 - its policies get REBASED onto Supabase-native `auth.uid()` and RLS completed system-wide
  there. Do NOT implement Slice-7 Phase 2 standalone.
- Slice 8 - Supabase migration (HIGH RISK, owner sign-off first): `2026-09-25-slice-8-supabase-migration.md`.
  All DB -> Supabase (US-East); hybrid auth (KEEP passkey/next-auth, ADD Supabase identity so RLS keys on
  auth.uid()); Supabase Storage replaces Azure Blob; keep Prisma + PHI encryption; system-wide RLS.

## Confirmed product values (owner, 2026-09-25)
- Promotion/listing fee tiers: $25 / $75 (the Slice-2 placeholders already match - no change needed).
- Affiliate reward: 10 referred users who become PAID -> referrer gets 1 month free of Covenant Stander
  (NOT the earlier $10 cash placeholder). Slice-5 (`slice-5-friends`) affiliate logic must be changed to this.
- tiptap: keep the v3 upgrade (`chore/tiptap-v3`); do not remove.
- ChatRestore volume caps: 12 / 80 / unlimited per rolling 3h (already implemented in Slice 3).

## Cloud-agent operating notes
- Open ONE PR per slice against `scripture-integrity` (or the owner's chosen integration branch).
- Keep each PR reviewable; do not bundle multiple slices.
- If an Open Question in a slice spec is unresolved and blocks correctness, implement the
  recommended option, and call the assumption out clearly in the PR description for the owner to veto.
