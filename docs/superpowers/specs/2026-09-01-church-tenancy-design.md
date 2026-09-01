# Church Tenancy

**Date:** 2026-09-01
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem E1. E2 (sermon ingestion) is blocked on infrastructure and deferred.

## Problem

Two columns in the schema already reserve space for a church that does not exist:

- `PastoralExtension.associatedLocalChurchId` — *"Links to the B2B multi-tenant church subscriber table when that lands."*
- `DiscountCode.ownerChurchId` — *"Always null until church tenancy exists."*

Neither is usable. The B2B church subscription is a named revenue line with nothing underneath it, a congregant cannot be matched to a coach from their own church, and `validateDiscountCode` rejects every `CHURCH` code by construction.

## Why E2 is deferred

Sermon ingestion has two hard infrastructure dependencies, neither of which exists:

**pgvector is not installed.** `CREATE EXTENSION IF NOT EXISTS vector` fails with *"The extension must first be installed on the system where PostgreSQL is running"* — a server-level install, not something the application can do.

**There is no blob storage.** Media uploads write to the local filesystem in `src/app/api/media/route.ts`, which works in development and fails on Vercel, where the filesystem is read-only and ephemeral. Sermon audio runs to 50–150MB per file and must persist.

Church tenancy has neither dependency, and everything in E2 needs it anyway. It is built first regardless of when the infrastructure lands.

E2 will also need a rights warranty at upload and a takedown path: churches frequently do not hold distribution rights to guest-speaker sermons or to worship music embedded in a recording, both of which are commonly licensed for their own service only.

## Non-goals

Church subscription billing. It is a real revenue line, but it is not built here and no speculative columns are added for it — an unused column is worse than adding one when the feature arrives. Sermon ingestion, per above. A public church directory: churches are created by platform staff during onboarding, which is how a B2B sale actually works.

## Design decisions

**1. A church administrator sees a roster and nothing else.**

No counseling activity, no AI usage, no journal entries, no crisis flags, no course progress. This is the most important property in the subsystem, and it is enforced as a pinned key set with a regression test rather than left to reviewer discipline — the same mechanism protecting the dispute triage payload.

It will be asked for. "Can we see which of our couples are struggling" is a reasonable-sounding request from a pastor who genuinely wants to help, and the answer has to be structurally no. A church portal revealing who in a congregation is in marital counseling would be devastating pastorally and indefensible legally.

**2. Membership keys on `userId`, not `subjectId`.**

A deliberate departure from every other ledger here. A church roster is by design a list of named people, so a pseudonym would be indirection with no benefit — the church sees the names either way.

It is safe *because* the clinical tables key on `subjectId` with no foreign key back to `User`. There is no join path from a membership row to a counseling record. The schema comment says so, because it reads as an inconsistency until you know why.

**3. Invitation is church-initiated, membership is member-accepted.**

The church enters email addresses, as chosen. An invited person sits at `INVITED` until they accept, and only then do the consequences attach: counting as a member, appearing on the roster as one, and qualifying for church-scoped discounts.

Someone appearing on a church's roster is not neutral — it is a public-facing affiliation inside their own congregation — so it should be an act they took.

**4. The church portal is gated by membership, not by middleware.**

Church administrators are not a global `Role`; they are users holding an `ADMIN` membership. Every other portal in this codebase is gated in `src/middleware.ts` by the role hierarchy, and this one deliberately is not. Flagged because the inconsistency is intentional.

## Architecture

```
Platform staff create a Church during B2B onboarding
        │
        ▼
Church ADMIN invites by email ──▶ ChurchMembership (INVITED)
        │                                │
        │                                ▼  member accepts
        │                         ChurchMembership (ACTIVE)
        │                                │
        ├─ roster view ◀─────────────────┤   name, role, status, joined date
        │  (pinned key set — nothing else)│
        │                                │
        └─ church discount codes ────────┘
                 ownerChurchId now resolvable
                        │
                        ▼
           validateDiscountCode gains subjectChurchIds
```

### Data

**`Church`** — `id`, `name`, `slug` (unique), `city`, `region`, `country`, `contactEmail`, `isActive`, timestamps.

**`ChurchMembership`** — `churchId`, `userId`, `role` (`MEMBER` / `LEADER` / `ADMIN`), `status` (`INVITED` / `ACTIVE` / `REMOVED`), `invitedByUserId`, `invitedAt`, `acceptedAt`, `inviteToken` (unique, nullable, cleared on acceptance). Unique on `(churchId, userId)`.

An invite token is 32 random bytes and single-use, so a forwarded invitation cannot enrol a third person.

**`PastoralExtension.associatedLocalChurchId`** becomes a real foreign key to `Church`, with `onDelete: SetNull` — deleting a church must not cascade into a counselor's credential record.

**`DiscountCode.ownerChurchId`** becomes a real foreign key to `Church`.

### Discount scoping

`DiscountContext` gains `subjectChurchIds: string[]`. `validateDiscountCode` currently returns `OWNER_MISMATCH` for every `CHURCH` code with the comment that defaulting to allow on an unimplemented branch is how scoping bugs happen. That branch is now implemented: a `CHURCH` code approves when its `ownerChurchId` appears in the caller's active church memberships.

`resolveDiscount` resolves the caller's `subjectId` to their `userId` and then to their active memberships. An `INVITED` or `REMOVED` membership confers nothing.

This completes owner scoping across all three types, and the existing table-driven regression test extends to cover church pairings.

### The member view

One function, `churchMemberView`, returns exactly:

```
memberName, role, status, joinedAt
```

Nothing else may be added without a deliberate decision, and a regression test pins the key set. The church roster route uses it rather than selecting fields ad hoc.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Invited person never accepts | Stays `INVITED`. Not a member for any purpose. The church sees the pending state. |
| Invite forwarded to someone else | Token is single-use and cleared on acceptance; the second attempt fails. |
| Invited email has no MyVow account | The invitation is created and waits. Acceptance happens when they sign up and follow the link. |
| Member removed while holding a church discount code | `REMOVED` confers no eligibility; the next validation rejects. Already-completed purchases are untouched. |
| Non-admin tries to invite | Refused. Only an `ADMIN` membership may invite or remove. |
| Church deleted | `PastoralExtension.associatedLocalChurchId` is set null rather than cascading; a counselor's credential record survives their church leaving the platform. |
| Someone belongs to two churches | Permitted. Both memberships are active and both churches' codes apply. Nothing about the design assumes one church per person. |

## Testing

- **Pinned key set:** `churchMemberView` returns exactly `memberName`, `role`, `status`, `joinedAt`, asserted against an explicit list. The regression test also feeds it an object carrying counseling-shaped fields and asserts none survive.
- Discount scoping, table-driven across church pairings: a `CHURCH` code applies to a member of that church and to nobody else.
- An `INVITED` membership does not qualify for a church code; an `ACTIVE` one does; a `REMOVED` one stops.
- Invite tokens are 64 hex characters, non-repeating, and single-use.
- Only an `ADMIN` membership may invite or remove; `MEMBER` and `LEADER` are refused.
- Route authorization: the roster is visible only to members of that church holding `ADMIN`.

## Migration sequence

One migration, `add_church_tenancy`: `churches`, `church_memberships`; enums `ChurchMemberRole`, `ChurchMemberStatus`; foreign keys added for `pastoral_extensions.associatedLocalChurchId` and `discount_codes.ownerChurchId`, both already present as bare columns.

`npm run db:check` must pass afterwards.

## Dependencies the implementer cannot create

None. This is the reason it is built first.
