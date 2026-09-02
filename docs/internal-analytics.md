# Internal analytics

MyVow analyses its own platform data for research and product insight, without
reading anybody's protected health information.

## The rule

**"It is our own data" is not a HIPAA exception.** Internal research on PHI
still requires de-identification, an IRB or Privacy Board waiver, or patient
authorization. De-identification is the only one of those a codebase can
enforce, so that is what this does.

The approach is HIPAA Safe Harbor, §164.514(b)(2): remove the eighteen listed
identifiers and the data stops being PHI. Safe Harbor is mechanical rather than
a judgement call, which is exactly why it can be a test rather than a policy.

## Three boundaries

**1. A per-column allowlist.** `src/lib/analytics/readable.ts` lists what may
be read. Per column, not per model — a column added tomorrow is excluded by
default, because the realistic way this breaks is not someone deliberately
querying a transcript, it is a new column nobody thought about. A test asserts
no readable column matches a PHI-bearing name pattern.

Unreadable, permanently: chat content, journal entries, case notes, counseling
messages, sermon transcripts, safety and crisis details, names, emails, phones,
addresses, IPs, and anything encrypted.

`subjectId` is unreadable as output even though it is pseudonymous. Safe Harbor
§164.514(b)(2)(R) treats any unique identifying number as an identifier.

**2. Named queries, not a query builder.** `src/lib/analytics/queries.ts` holds
a fixed registry, each statement written and reviewed once, taking no
parameters at all. There is no free-text SQL surface. A general query interface
cannot be safely allowlisted, because the next query nobody reviewed is the one
that joins to a transcript.

**3. Small-cell suppression, complementary.** Any bucket below
`MIN_COHORT_SIZE = 11` is withheld — an aggregate over a cohort of one is that
person's record with `COUNT()` wrapped round it. Eleven is the threshold HHS
uses for its own public data releases.

Crucially, suppression is *complementary*: withholding one small cell while its
siblings and the total remain lets the withheld value be recovered by
subtraction, so a second bucket goes too. That step is the one naive
implementations skip, and it is why they leak.

Suppression is visible in the output. A missing row would read as "none", which
is a different and wrong answer.

## Sermons are excluded entirely

`Sermon` and `SermonChunk` are absent from the allowlist, including their
harmless metadata like counts and durations.

Churches were told their material is never pooled with another congregation's.
A cross-church count exposes no content, but it is still an aggregate built
from every church's library, and a promise with a quiet exception in it is not
the promise that was made.

## Using it

```bash
# The menu.
GET  /api/admin/analytics

# Run one.
POST /api/admin/analytics   {"query": "escrow_outcomes_by_month"}
```

Requires `STAFF`, `ADMIN` or `SUPER_ADMIN`. Every successful run writes an
`AnalyticsRun` row: who, which query, how many buckets, how many withheld.

That log is not an accounting-of-disclosures record — a de-identified aggregate
is not a disclosure. It is the evidence that the boundary held, which is the
first thing an auditor asks to see.

## Adding a query

1. Write the statement in the registry. No parameters, no interpolation.
2. Every column it touches must be in `READABLE_COLUMNS`.
3. Truncate any date to month with `date_trunc('month', ...)`. Safe Harbor
   permits year only; month is stricter and avoids the argument. A full
   timestamp would be a violation on its own.
4. Run the tests. They will fail if the result carries a uuid, an email, a
   `subjectId`, or a bucket below the floor.

If a question genuinely needs PHI to answer, the answer is an IRB waiver or
patient authorization — not a change to the allowlist.

## What has not been decided

- **A retention period for `AnalyticsRun`.** The rows accumulate indefinitely.
- **Legal review of the Safe Harbor determination.** The implementation follows
  §164.514(b)(2) mechanically, but whether this particular dataset is genuinely
  de-identified under it is a judgement a lawyer should confirm. That matters
  more at small scale than large: with few users, a cohort can be identifying
  even after every listed identifier is removed. The suppression floor is the
  main defence against that, and 11 may need raising while the user base is
  small.
