# MyVow pillar content

Planned work. Nothing in here is written or published yet.

**The list of pillars is not in this file.** It lives in
[`src/lib/content-pillars.ts`](../src/lib/content-pillars.ts), for the reason the
division registry gives: a plan that lives only in markdown drifts the first
time a pillar is renamed or dropped, and the milestones page would go on showing
work nobody is doing. The milestone rows on `chatrestore.<host>/milestones` are
derived from that file by `contentPillarMilestoneRows`
([`src/lib/ai-milestone-seed.ts`](../src/lib/ai-milestone-seed.ts)), published
with `npm run milestones:seed`.

This file carries the part that is not data: why these four and not others, how
they connect, and what we have decided not to chase.

---

## Bottom line

Four pillars, 32 pieces (4 hubs plus 28 spokes). Build them in the order below —
each one feeds the next in buying order, from the person in the situation to the
budget holder.

| # | Pillar | Audience | Intent | Pieces | Confidence |
|---|--------|----------|--------|--------|-----------|
| 1 | Standing for your marriage when you are the only one trying | the spouse standing alone | Both | 8 | 🟢 |
| 2 | Christian marriage counselling, explained | couples rebuilding | Searchable | 9 | 🟢 |
| 3 | What AI should and should not do in marriage care | couples rebuilding | Both | 8 | 🟡 |
| 4 | Caring for more couples than your staff can see | pastors and churches | Searchable | 8 | 🟡 |

Audience labels are the use-case categories already in
[`src/lib/chatrestore-use-cases.ts`](../src/lib/chatrestore-use-cases.ts), so the
pillars and the product pages address the same four readers by the same names.

---

## Why these four

**Pillar 1 — Standing alone.** 🟢 The product's own use-case index opens with
"For the spouse standing alone", and that page says plainly that every other
page on the subdomain describes the product from the inside and none of them
answers the only question a visitor in a bad week is asking. That gap is the
pillar. The reader is overwhelmingly one wife with no second participant: she is
not shopping for software, she is searching a sentence. The hub has to be
written in her situation, not ours.

**Pillar 2 — Counselling explained.** 🟢 Category education, high buying intent,
and we rank for none of it. Its real value is not the traffic: the eight spokes
are the eight objections the product has to answer anyway ("what does this cost",
"is this instead of a counsellor", "is biblical counselling the same as Christian
psychology"). Writing them once makes every other page shorter.

**Pillar 3 — AI in care.** 🟡 Readers arrive sceptical, and they are right to.
The honest version of this pillar is also the shareable one: publishing where the
product stops, what runs before the model, and what we refuse to let it do is the
one piece a pastor forwards to another pastor. Medium confidence because it is
the pillar most likely to be read as marketing if the copy softens — if it cannot
be written plainly it should not be written.

**Pillar 4 — Congregation care.** 🟡 Churches and practices are the buying side.
They search in operational language, not in pain, and nothing we publish today
speaks to someone with a budget. Medium confidence on the keyword rather than the
pillar: the audience is certain, the query they use is an assumption until we see
real search data.

---

## Cluster map

```
                      ChatRestore site
                             |
    +---------------+--------+--------+-----------------+
    |               |                 |                 |
 Pillar 1        Pillar 2          Pillar 3          Pillar 4
 standing        counselling       AI in care        congregation
 alone           explained                           care
    |               |                 |                 |
  8 spokes        9 spokes          8 spokes          8 spokes
    |               |                 |                 |
    +------> /use-cases/* <-----------+                 |
    |        (existing product pages)                   |
    |                                                   |
    +--> /pricing, /model, /app <-----------------------+
```

Linking rules:

- Every spoke links up to its hub, and the hub links down to all of its spokes.
- Each hub links sideways to the matching existing use-case page rather than
  restating it — `/use-cases/standing-alone`, `/use-cases/after-disclosure`,
  `/use-cases/pastoral-triage`, `/use-cases/between-sessions`.
- Pillars 1 and 2 convert to `/app`. Pillar 3 converts to `/model`. Pillar 4
  converts to `/pricing`.
- No spoke links to another spoke in a different pillar. Cross-pillar traffic
  goes through the hubs, or the cluster stops being a cluster.

---

## Not a pillar, deliberately

**Domestic violence, self-harm, and the 2am hour are not content pillars.** They
are safety paths. They are handled by `guardChatRequest`
([`src/lib/chat-guard.ts`](../src/lib/chat-guard.ts)) and by the
`safetyPriority` on each division in
[`src/lib/divisions/registry.ts`](../src/lib/divisions/registry.ts), and the
product escalates rather than manages the person.

We do not build a cluster to rank for those queries. Someone searching them at
2am needs a hotline number and a human, not a hub page with a CTA on it, and a
page that captured that traffic and then asked for a signup would be the worst
thing on this site. Where a spoke touches the subject — "How long do you stand?",
"When counselling is the wrong next step" — it names the line and hands off, and
carries no conversion goal.

Also left out: comparison pages against named competitors, and anything
promising an outcome for a marriage. The first invites a fight we do not need;
the second is a claim no product can make.

---

## Before anything is written

Four things are assumptions in this plan and should be settled first:

1. 🔴 **Keyword volumes.** Every `targetKeyword` in the registry is reasoned from
   the product, not from search data. Validate before committing to the wording
   of a hub title.
2. 🔴 **The `/guides/*` route does not exist.** `plannedPath` on each pillar is
   an intention. The hubs need a route and a layout; today only `/blog/[slug]`
   and `/use-cases/[slug]` resolve.
3. 🟡 **Who writes it.** 32 pieces is not a side task, and this subject tolerates
   generated filler badly.
4. 🟡 **Pastoral review.** Pillars 1 and 2 quote and apply Scripture. The
   doctrinal profile is the customer's, not ours — the same rule the product
   follows — so the copy needs a reviewer before publication.

---

## Changing this plan

Edit `CONTENT_PILLARS` in [`src/lib/content-pillars.ts`](../src/lib/content-pillars.ts),
then re-run `npm run milestones:seed`. The seed is idempotent on title and
**leaves existing rows alone**, so a renamed pillar creates a new row and the old
one has to be deleted in the back office. Set a pillar's `status` to
`IN_PROGRESS` or `PUBLISHED` as the work actually lands; the seed will not invent
progress or a date for it, and neither should anyone editing the row by hand.
