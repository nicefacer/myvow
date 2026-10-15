# Slice 24: Marketplace ranking

Owner-confirmed 2026-10-15 ("yes, build ... slice 24"). Plain ASCII only.

## Why now

Slice 22 (section 4.4) recorded coach presence (UserPresence) and response
time (Conversation.firstInboundAt / firstReplyAt) but deliberately did not let
them change the directory order: ranking on a metric before it has data ranks
every coach identically while looking authoritative. This slice consumes them.

## The score

`src/lib/coach-ranking.ts`, pure. Each published coach gets one score in
[0, 1], a weighted sum of five signals, each scored 0..1:

| Signal | Weight | Source | Scoring |
|---|---|---|---|
| Rating | 35% | CoachProfile.ratingAverage / ratingCount | Bayesian: prior 4.0 over 5 phantom reviews, so 2 x 5-star cannot beat 50 x 4.8 |
| Reply speed | 20% | median minutes to first reply (coachResponseMinutes) | 1 within an hour, 0 at two days or slower, log scale between |
| Recent activity | 15% | UserPresence.lastSeenAt | 1 within 15 min, 0.8 a day, 0.5 a week, 0.3 a month, 0.1 older or never |
| Search clicks | 15% | CoachStorefrontEvent SEARCH_CLICK / SEARCH_IMPRESSION, last 30 days | click-through against a 10% benchmark |
| Completed work | 15% | ACCEPTED service orders + RELEASED session escrows, last 180 days | c / (c + 5) |

- **Thin data is neutral.** Below its floor (no ratings, no response-time
  median, fewer than 50 impressions) a signal scores 0.5. A new coach is
  neither buried nor promoted by noise.
- **Not accepting clients:** the score is multiplied by 0.85.
- **Paid boosts are separate.** After scoring, `sortForContext` still lifts a
  live boost to the top of its own placement (directory, category, search),
  ordered by purchase recency, never by amount paid. Boosts never change the
  score.
- **Failure is safe.** If scoring throws, the directory keeps rating order;
  the marketplace never empties because of ranking.

## Where it shows

- `getCoaches` orders by score (`src/lib/coach-ranking-signals.ts` gathers the
  signals in batched queries), and the client-side filters in CoachDirectory
  sort by the same key (`directoryRank`), so filtered and unfiltered views
  agree.
- My Bookings gains "Your marketplace ranking": the coach's own score, each
  factor's bar and weight, her position among published coaches before
  boosts, and a tip for any weak factor. Thin factors say "not enough data
  yet". Only her own numbers, never another coach's.

## Privacy

Counts only. Storefront events carry no viewer identity by design; presence
is one timestamp per user; completed work is counted per counselor without
naming a client.

## Tests

`__tests__/coach-ranking.test.ts` (formula) and
`__tests__/coach-ranking.integration.test.ts` (directory order, boosts still
lead, per-coach event counts, a coach's own ranking, unpublished not ranked).
