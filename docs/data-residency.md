# Data residency

## What exists today

Every `User` carries two fields:

- `residencyCountry` — where the person is, ISO-3166 alpha-2. The legal fact.
- `dataRegion` — which deployment holds their data. Always derived from the
  country by `regionForCountry()`; never chosen by the user, and never accepted
  from a request body.

They are separate because they answer different questions. Storing a Kenyan
user's records in Johannesburg is still a cross-border transfer under Kenya's
DPA 2019 — "Africa" is not a jurisdiction, and one column could not express
that.

## What does not exist

**There is one deployment.** Everything is in `US_EAST`. `AFRICA_SOUTH` is a
value no production row holds, and that is the correct state.

**This is not compliance.** Nothing about a column makes data resident
anywhere. If a Kenyan user registers today, their data sits in the United
States, and that is a cross-border transfer requiring a lawful basis under the
Kenyan DPA. The column records the fact; it does not change it.

Do not cite these fields as evidence of residency to a customer, a church
partner, or a regulator.

## What the seam buys

1. You can answer "which rows would have to move" — `regionalModels()`.
2. Adding a model without deciding whether it holds personal data is a build
   failure, not a discovery made mid-migration.
3. Code that assumes a single database can be found, because crossing regions
   goes through `assertSameRegion()`.

## The classification

`src/lib/residency/classification.ts` marks all 104 models `REGIONAL` or
`GLOBAL`. Regional rows move with the person they describe; global rows are
identical everywhere. Currently 86 regional, 18 global.

The rule when adding a model: **does a row name, describe, or belong to an
identifiable person?** If yes, `REGIONAL`. Where the answer is arguable,
`REGIONAL` is the safe side — moving a row that did not need to move costs
nothing, leaving one behind is the failure that matters.

Two tests enforce it, in both directions — a model missing from the map fails,
and a map entry with no matching model fails. Neither can be satisfied by
guessing, because both parse `prisma/schema.prisma`.

## Records follow the data subject

A US counselor working with a Kenyan client produces records that are the
*client's* personal data, so they belong in the client's region. Every
clinical, financial and course record already keys on `subjectId` rather than
on the counselor, which is what makes this tractable.

The consequence to accept: a counselor's caseload can span regions, so any
query crossing them must be deliberate.

## Countries requiring local residency

Kenya and Nigeria, in `COUNTRIES_REQUIRING_LOCAL_RESIDENCY`. Neither law
forbids transfer outright — both require a lawful basis for it — so the list
marks where that question has to be answered, not where service is refused.

## When the real work starts

**The first non-US user, not a date.**

At that point the actual tasks are: provision a second database in the target
region, split the regional tables by `dataRegion`, route requests to the right
one by the session's region, and keep the global tables replicated. The seam
makes that mechanical. It does not do it.
