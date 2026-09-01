# Data Residency Seam

**Date:** 2026-09-01
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem G, the last of the seven-part programme.

## Problem

The plan is to launch in the United States and expand into Sub-Saharan Africa. Kenya's Data Protection Act 2019 and Nigeria's NDPA 2023 both condition the transfer of their citizens' personal data abroad. Neither flatly forbids it, but both make it something you have to be able to account for.

Nothing in the schema records where a user is, which data would have to move, or which tables are personal data at all. With 104 models, working that out later is archaeology.

## What this is not

**This is not compliance.** Residency means the bytes physically sit in the jurisdiction. Tagging a row in a Virginia database as belonging to Africa satisfies nothing under the Kenyan DPA. No data moves as a result of this work.

There is also no compliance problem today, because the launch is US-first and there are no Kenyan or Nigerian data subjects yet. This is preparation, done now because it is cheap before there is data and expensive afterwards.

What it does deliver: the ability to answer "which rows would have to move" without reading 104 models by hand, a guard against code that silently assumes one database, and an inventory of what is personal data — which is the first thing any regulator asks for.

**The trigger for the real work is the first non-US user, not a date.**

## Design decisions

**1. Residency country and deployment region are separate fields.**

They are different facts. `residencyCountry` is where the data subject is, which is what the law attaches to. `dataRegion` is which deployment holds the bytes. Storing a Kenyan user's records in Johannesburg is still a cross-border transfer under Kenya's DPA — "Africa" is not a jurisdiction, and a single conflated column could not express the situation a regulator would ask about.

**2. `residencyCountry` is a string, not an enum.**

ISO-3166 alpha-2, two characters. Countries are not a closed set worth a migration every time a market opens.

**3. `dataRegion` is derived, never chosen.**

`regionForCountry()` maps one to the other from an explicit table. Users do not pick which datacenter holds their data; that is an operational decision, not a preference.

An unmapped country resolves to `US_EAST`. That is a recorded default with a test, not a silent fallback.

**4. Records follow the data subject, not the practitioner.**

A US counselor working with a Kenyan client produces records that are the *client's* personal data, so they belong in the client's region. This is what data protection law says, and the existing `subjectId` keying makes it tractable — every clinical, financial and course record already keys on the subject rather than the counselor.

The consequence to accept: a counselor's caseload can span regions, so any query crossing them must be deliberate.

**5. Every model is classified, and the classification is enforced by a test.**

Each of the 104 models is `REGIONAL` (holds a data subject's personal data, moves with them) or `GLOBAL` (identical everywhere). A test parses `schema.prisma` and fails if any model is missing.

This is the durable artifact. Adding a model without deciding whether it holds someone's personal data becomes a build failure rather than a discovery made mid-migration.

## Architecture

```
Registration ──▶ user picks their country (ISO-3166)
                        │
                        ▼
              residencyCountry = 'KE'        the legal fact
              dataRegion       = derived     where the bytes are
                        │
                        ▼
              regionForCountry('KE') → AFRICA_SOUTH
                        │
                        ▼
        ┌───────────────┴───────────────┐
        │                               │
   REGIONAL models                 GLOBAL models
   move with the subject           identical everywhere
   User, UserPhi,                  Course, DisclosureDocument,
   CounselingSession,              PlatformFeeSetting,
   AiConversation, JournalEntry,   KnowledgeBaseArticle,
   EscrowTransaction, ...          BoostPricing, ...
        │
        ▼
   a test asserts EVERY model in schema.prisma is classified
```

### Data

**`User`** gains:
- `residencyCountry` — `String? @db.VarChar(2)`, ISO-3166 alpha-2. Null until declared.
- `dataRegion` — `DataRegion @default(US_EAST)`, always derived.

**`DataRegion`** — `US_EAST`, `AFRICA_SOUTH`. Deployment-shaped and deliberately short; a region is added when a deployment is.

### Classification

`src/lib/residency/classification.ts` holds one map from model name to `REGIONAL` or `GLOBAL`, with a comment on any entry whose classification is not obvious.

The boundary cases and how they are decided:

| Model | Class | Why |
| --- | --- | --- |
| `Counselor` | `REGIONAL` | A counselor is a data subject too, in their own country. |
| `Church` | `GLOBAL` | An organisation, not a person. Its *memberships* are regional. |
| `ChurchMembership` | `REGIONAL` | Links a named person to an affiliation. |
| `Course`, `CourseModule`, `CourseQuestion` | `GLOBAL` | Curriculum, identical everywhere. |
| `CourseEnrollment`, `CourseAnswer`, `CourseProgress` | `REGIONAL` | Someone's participation and their written answers. |
| `Certificate` | `REGIONAL` | Names a real person. |
| `DiscountCode` | `GLOBAL` | A promotion. Its *redemptions* are regional. |
| `EscrowTransaction`, `DisputeClaim` | `REGIONAL` | Financial records of a data subject. |
| `PlatformFeeSetting`, `BoostPricing` | `GLOBAL` | Platform configuration. |
| `AuditLog` | `REGIONAL` | Records actions by identifiable people. |

### Cross-region reads

`assertSameRegion()` guards code that touches two subjects. Legitimate cross-region reads exist — a platform admin aggregate, a counselor's own caseload spanning regions — and are named explicitly rather than being an accident nobody noticed.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| User has not declared a country | `residencyCountry` is null, `dataRegion` stays `US_EAST`. Accurate for a US-first launch and visible as undeclared rather than silently asserted. |
| Country not in the mapping table | Resolves to `US_EAST`, with a test pinning that behaviour so it is a decision rather than a surprise. |
| A model is added without classification | The classification test fails. This is the point. |
| A user changes their country | `residencyCountry` and the derived `dataRegion` both update. **No data moves** — until multi-region deployment exists there is nowhere to move it, and the spec says so rather than implying otherwise. |
| Counselor and client are in different regions | Permitted. Records sit with the client. Any query spanning them must be deliberate. |

## Testing

- **Named regression test:** every `model` in `prisma/schema.prisma` appears in the classification map, and every entry in the map corresponds to a real model. Both directions, so the map cannot drift from the schema either way.
- `regionForCountry` is table-driven: Kenya and Nigeria map to `AFRICA_SOUTH`, the US to `US_EAST`, an unknown code to `US_EAST`, and casing is normalised.
- `countriesRequiringLocalResidency` contains Kenya and Nigeria, and the test states why, so removing one is a deliberate act.
- `assertSameRegion` throws on a mismatch and passes on a match.
- Registration records the declared country and the derived region; the region cannot be set directly from the request body.

## Migration sequence

One migration, `add_data_residency`: `User` gains `residencyCountry` and `dataRegion`; enum `DataRegion`.

A backfill sets existing users to `US` / `US_EAST`, which is accurate for the current launch. Idempotent and dry-run by default, following the established script pattern.

`npm run db:check` must pass afterwards.

## Dependencies the implementer cannot create

A second deployment. Until one exists, `AFRICA_SOUTH` is a value no row will hold in production, and that is the correct state.
