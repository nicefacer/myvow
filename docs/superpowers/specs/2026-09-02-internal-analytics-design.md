# Internal Analytics (I)

**Date:** 2026-09-02
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem I. Revenue stream 4 of the original five, reframed.

## Problem

MyVow wants to learn from its own platform data — what people struggle with,
what helps, where the product fails — for research and product insight.

The original brief called this "anonymous analytics for mega-ministries", a
product sold outward. It is not that. It is internal analysis of MyVow's own
metrics and logs. That reframing removes the hardest problem: nothing is sold,
so §164.508(a)(4) — which requires authorization for the sale of PHI — is not
in play.

What remains is still regulated. **"It is our own data" is not a HIPAA
exception.** Internal research on protected health information requires
de-identification, an IRB or Privacy Board waiver, or patient authorization.
De-identification is the only one of those that is a code problem.

## The constraint that shapes everything

**The analytics layer cannot read PHI. Not "should not" — cannot.**

Enforced the way the residency classification and the pinned key sets are: an
explicit allowlist of readable columns, with a test that fails if anything
outside it is reachable. A reviewer should not have to notice that a query
touched `CounselingMessage`; the code should refuse.

### What is unreadable, permanently

Chat message content, journal entries, case notes, counseling messages, session
feedback bodies, sermon transcripts and chunks, safety and crisis event
details, certificate answers, encrypted PHI of any kind, names, emails, phone
numbers, addresses, IP addresses.

### What is readable

Counts, timestamps truncated to a period, enum values, booleans, durations,
integer money, and `subjectId` used only as an opaque grouping key that is
never emitted in a result.

That last point matters: `subjectId` is a pseudonymous identifier, and HIPAA
Safe Harbor at §164.514(b)(2)(R) treats "any other unique identifying number"
as an identifier that must be removed. It may be grouped on inside a query. It
may never appear in output.

## Design decisions

**1. Safe Harbor, not Expert Determination.**

§164.514(b)(2) lists 18 identifiers. Remove all of them and the data is no
longer PHI. Expert Determination is more permissive and requires a qualified
statistician to sign off — a person MyVow does not have. Safe Harbor is
mechanical, which means it can be enforced by a test.

Dates are the subtle one: Safe Harbor permits **year only** for anything
date-related. Analytics therefore truncates to month and treats month as the
finest available grain, which is stricter than required and avoids arguing
about it.

**2. Small-cell suppression, with a real floor.**

An aggregate over a cohort of one is that person's record with a `COUNT`
wrapped round it. Any bucket below `MIN_COHORT_SIZE = 11` is suppressed
entirely rather than rounded, and suppression is visible in the output so a
reader knows a row was withheld rather than being absent.

Eleven, not five: it is the threshold HHS uses for its own public data
releases, and picking the number someone else already defended is better than
inventing one.

**3. Complementary suppression.**

Suppressing one small cell while its siblings and the total remain lets the
suppressed value be recovered by subtraction. When a bucket is suppressed, the
next-smallest is suppressed too. This is the part that is usually forgotten and
is the reason naive suppression leaks.

**4. Queries are named and reviewed, not composed at runtime.**

Analytics exposes a fixed set of named queries, each written and reviewed once.
There is no free-text SQL surface, no query builder taking column names from a
request. A general query interface cannot be safely allowlisted, because the
next query nobody reviewed is the one that joins to a transcript.

**5. Every run is logged.**

Who ran which named query, when. Not because a de-identified aggregate is a
disclosure — it is not — but because the audit trail is the evidence that the
boundary held, and that is what an auditor asks for.

## Architecture

```
named query (fixed set, reviewed)
        │
        ▼
READABLE_COLUMNS allowlist ── a test fails if a query
        │                     reaches outside it
        ▼
aggregate ──► suppress buckets < 11
        │     ──► complementary suppression
        ▼
result: counts, months, enums. No identifiers, ever.
        │
        ▼
AnalyticsRun (who, what, when)
```

### The allowlist

`src/lib/analytics/readable.ts` holds `READABLE_COLUMNS`: model name to the set
of columns analytics may read. A test parses it against `schema.prisma` and
fails if any listed column no longer exists, and a second test asserts that no
column whose name or type marks it as PHI-bearing appears — `encrypted*`,
`*Transcript`, `content`, `body`, `notes`, `email`, `phone`, `firstName`,
`lastName`, `address`, `ipAddress`.

The second test is the one that catches a future mistake, because it fails on a
column added later that nobody thought about.

### Named queries, initially

- Engagements started and completed per month, by provider type
- Escrow outcomes per month: released, refunded, disputed
- Dispute rate and median resolution time
- Course enrolments and completion rate per month
- Firewall verdicts per month by rule (counts only, never the text that
  triggered them)
- Chat volume per month by subscription tier
- Church roster growth per month

Every one of these is a count over enums and dates. None needs a name.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| A query reaches a non-allowlisted column | Test failure, at build. |
| A bucket has fewer than 11 subjects | Suppressed, and marked as suppressed. |
| One suppressed bucket is recoverable by subtraction | Complementary suppression removes the next-smallest too. |
| Every bucket is small | The whole result is suppressed. An empty answer is correct here. |
| A new PHI column is added to a readable model | Not readable — the allowlist is per column, not per model, so new columns are excluded by default. |
| Someone wants a query that needs PHI | Refused. The answer is an IRB waiver or authorization, not a code change. |

## Testing

- **Named regression test:** no column in `READABLE_COLUMNS` matches the
  PHI-bearing name patterns. Fails on a careless future addition.
- **Named regression test:** a cohort of one is never emitted. Construct a
  bucket of size 1 and assert it is suppressed.
- Complementary suppression: construct one small bucket and assert a second is
  also withheld.
- Every allowlisted column exists in `schema.prisma`, parsed from the file.
- `subjectId` never appears in any result payload.
- Suppression is visible in output rather than silent.

## Migration sequence

One migration, `add_analytics_runs`: a single `AnalyticsRun` table. Classified
`REGIONAL` — it names the staff member who ran the query.

No other schema change. Analytics reads what already exists.

## Dependencies the implementer cannot create

- **A decision on who may run analytics.** The role check needs a role.
- **A retention period** for `AnalyticsRun`.
- **Legal review of the Safe Harbor determination.** The implementation follows
  §164.514(b)(2) mechanically, but whether MyVow's particular dataset is
  genuinely de-identified under it is a judgement a lawyer should confirm,
  particularly given the small user base — a cohort can be identifying at small
  scale even when every listed identifier is removed.
