# Slice 5 - Friends & Affiliate

Read the roadmap first. Depends on Slice 1; overlaps Community (Slice 4) - reuse its post/like/repost
primitives and moderation agent. All plans.

## Scope
1. Invite friends/family: share links to FB, WhatsApp, X, LinkedIn, and phone contacts on mobile
   (Web Share API + per-network share URLs; contact picker via the browser Contact Picker API where
   available). Each invite carries the user's referral code (reuse `src/lib/referrals.ts`).
2. Affiliate payout: when an invited friend buys ChatRestore (a paid tier), the inviter earns an
   affiliate reward. Reuse the referral link/conversion tracking already in `getOrCreateReferralLinks`
   + wallet/ledger (`Wallet`, `LedgerTransaction`). ChatRestore purchases ONLY qualify. Record the
   attribution on the Stripe webhook that grants the tier.
3. Social graph: follow other users, see their feed (posts, blogs, images, short educative video),
   comment, like/unlike, repost/share, tag/recommend a friend on content or products. Content policy
   = same as community (marriage/home, Christian, educative, wholesome) - moderation agent auto-removes
   violations. A discovery pool where newcomers find and connect with people.
4. Private friend groups: invite selected friends to a private discussion (reuse group primitives).
5. Friend chat (WhatsApp-like, async first - see roadmap real-time note): 1:1 and small-group text.
6. Pay-for-a-friend: a user can pay for a friend's shop order (checkout supports a beneficiary userId;
   funds/discount applied via wallet/Stripe).

## Guardrails
- This is a trust-first support community, NOT a social network - make norms explicit in UI; no
  sensitive content; the monitoring agent keeps the feature in line. Educative marriage/home-building
  Christian content only, else auto-delete + staff review.

## Acceptance
- Invite via each channel with referral attribution; affiliate credit on a friend's ChatRestore purchase.
- Follow/feed/like/repost/tag; private friend groups; async friend chat; pay-for-a-friend at checkout.
