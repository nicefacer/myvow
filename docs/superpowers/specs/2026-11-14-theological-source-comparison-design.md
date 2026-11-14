# Theological Source Comparison Engine

**Date:** 2026-11-14
**Status:** Implemented
**Scope:** A cross-tenant research surface over the sermon corpus (E2) and a new
institutional-source corpus.

## Problem

Ask MyVow "what is the biblical position on divorce and remarriage?" today and
it retrieves one sermon and answers from it. That is the wrong shape of answer
to the wrong kind of question.

Churches of Christ have a long history of lectures, debates, periodicals and
schools of preaching in which the same texts are read differently by serious
people. So does every other tradition. A member asking that question is not
asking which sermon a vector index ranked first; they are asking what the
landscape of readings is, who holds which, and what each argues from. A
confident single-source answer is worse than no answer, because it looks like
the end of the enquiry.

There is a second cost, and it is the one that matters over ten years. A young
preacher who asks an assistant a hard question and gets a conclusion learns to
collect conclusions. One who gets the passages, the positions, the named
holders and the arguments learns to study. The engine is a teaching instrument
as much as a research one, and several of its design decisions only make sense
in that light -- in particular its refusal to adjudicate.

## What a brief must do

Seven things, numbered because the implementation is traceable to them
(`src/lib/theology/types.ts` carries the mapping):

1. Retrieve the relevant Bible passages.
2. Identify the sources discussing the subject.
3. Identify the different theological interpretations.
4. Identify the preachers and authors holding them.
5. Present their supporting biblical arguments.
6. Distinguish direct Scripture from interpretation.
7. Identify areas of agreement and disagreement.

## Not only for Churches of Christ

The engine is multi-tenant and multi-tradition by construction, not by later
generalisation:

- A source belongs to a **`SourceOrganisation`** -- a congregation, a college, a
  school of preaching, a lectureship, a journal, a publisher, a parachurch
  body. "Compare across organisations" is therefore one query shape, and a
  platform church tenant is one kind of organisation among several rather than
  the only kind.
- An organisation optionally belongs to a **`TheologicalTradition`**, which is
  reference data shared by every tenant. The Restoration Movement is one
  `family` value among many.
- A tradition is a **label on a source, never a gate on one**. Nothing about
  which tradition a reader belongs to decides what they may read. That is
  decided only by `SourceVisibility`.
- Positions carry an optional tradition and frequently should not carry one.
  Views on divorce and remarriage cut across traditions rather than following
  them, and forcing a tradition onto every position would misrepresent the
  landscape it is supposed to describe.

## The tenancy conflict, and how it is resolved

The sermon ingestion spec (`2026-09-02-sermon-ingestion-design.md`) states its
first constraint as **"Strictly per-church. No sharing, ever."** This feature
reads across tenants. That conflict is real and is resolved rather than
ignored:

**Nothing is shared by default, and sharing is an act, not a setting.** Every
sermon remains exactly as private as it was before this feature existed. A
sermon becomes comparable material only when a church administrator publishes
it, choosing a band, with a **fresh rights attestation**. The ingestion
attestation covers holding and searching a sermon inside the church; publishing
it where another congregation's preacher will read it is a different
permission and is not implied by the first.

Read the sermon spec's constraint as amended to: *a church's preaching is never
pooled with anyone else's unless that church publishes it deliberately, per
sermon, with rights attested for that purpose.*

The four bands:

| Band | Reach |
| --- | --- |
| `PRIVATE` | The owner's management views only. Never comparable material, at any scope. |
| `TENANT` | The owning church's own members. The default for anything a church adds. |
| `SHARED_RESEARCH` | Every signed-in researcher, always attributed. The band that makes cross-organisation comparison possible. |
| `PUBLIC` | Readable without an account. |

Separately, a church may narrow what **its own members read** with
`Church.theologyComparisonScope = 'OWN_ONLY'`. Contributing and reading are
separate decisions because they are separately motivated: a church can be glad
to share its preaching and still want its members hearing its own first.
`OWN_ONLY` is deliberately contagious across a reader's memberships -- letting
the widest membership win would let a member of a church that asked to stay
inside its own corpus escape that by joining a second congregation.

## Design decisions

### Positions are curated, never generated

A position is in the corpus because somebody checked that a **named person
holds it in a named work**, and the brief can therefore point a reader at the
work. Asking a model to invent the landscape of views at request time produces
exactly the confident, unsourced, unfalsifiable answer this feature exists to
replace.

The cost is real: a subject nobody has curated returns an empty brief. That is
reported as an empty brief ("a gap in this corpus, not an answer about
Scripture") rather than papered over with a fallback, because a research tool
that always sounds certain is the failure mode being corrected.

### An attribution a reader cannot check is removed

A `PositionHolder` points at the source evidencing the attribution. When that
source is outside the reader's scope -- another church's `TENANT` sermon, say
-- the holder is **dropped from the brief**, and so is any argument attributed
to them. The position still appears, and the analysis reports it as a position
with no reachable holder.

The alternative -- showing the attribution without its source -- turns a
sourced claim into an unsourced one, which is the whole thing being avoided.

### Scripture is served from the corpus, never from stored text

`TheologicalEvidenceKind.SCRIPTURE` rows have their `argument` **blanked on
read** and their text fetched from `scripture_verses`. A curator who
mis-remembers a verse cannot put their version in front of a reader. This is
the discipline `src/lib/scripture/verify.ts` already applies to model output,
applied to curated content, because curation is not proofreading.

A SCRIPTURE row whose citations all fail to resolve is dropped: its content
*was* the verse. Any other kind keeps its argument, with the unresolved
reference named -- somebody's reasoning is still their reasoning when one of
its references is mistyped, and cutting it would remove a real position from
the comparison over a typo.

### Citation overlap is never reported as agreement

The tempting implementation of requirement 7 computes agreement from shared
citations. That inference is not weak, it is backwards: two positions arguing
from Matthew 19:9 are nearly always *disagreeing* about Matthew 19:9. Overlap
locates the dispute; it does not resolve it.

So `src/lib/theology/analysis.ts` computes only what can be computed, and names
it accurately:

- **contested passages** -- a verse more than one position argues from, with
  each position's reading beside it. The most useful section in the brief.
- **distinctive passages** -- a verse only one position brings. Often the real
  tell: the text the others have to account for and do not mention.
- **evidence mix** -- how much of each case is Scripture and how much is
  reasoning about it.
- **traditions represented** -- so a gap is visible rather than invisible.
- **positions with no reachable holder.**

Statements of shared conviction and open dispute are **editorial**: a curator
writes them on the question, signs them with `curatedByUserId`, and the brief
shows them labelled as written by a person. Arithmetic for what is countable, a
named human for what is a judgement. A unit test asserts the computed analysis
never uses the words "agree" or "consensus".

### The engine does not adjudicate, and says so three ways

`buildComparisonGrounding` tells the model not to decide which position is
correct, not to imply a majority, and not to treat the ordering as a ranking.
Three phrasings because one phrasing of a negative instruction is routinely
optimised away, and a test asserts each survives.

### Published sermon text is not copied

A sermon-backed `TheologicalSource` carries a `sermonId` and **no passages of
its own**; retrieval reads `sermon_chunks`. Copying the text into
`source_passages` would create a second place a takedown has to reach, and the
existing takedown path would then leave a published copy behind. One copy, one
takedown, no new failure mode. A database trigger refuses a `source_passages`
row attached to a sermon-backed source, so the invariant is not a convention.

The cost is a `UNION` in the retrieval query, which is paid willingly.

### Institutional sources are indexed inline, not through a job row

A sermon's long step is transcription -- minutes of audio through a speech
model -- which cannot finish inside a request and has to survive a process
restart, which is why `SermonJob` exists. An institutional source arrives as
text already, so the only work is chunking and embedding, and the deployment is
Contabo plus Azure rather than serverless. `indexSource` therefore runs in the
request, bounded by `MAX_SOURCE_CHARS`. A work past the ceiling is refused with
the instruction to register it as several sources, which is also the better
shape for a citation: "volume 2, chapter 4" is more useful to a reader than one
row called "collected works".

`READY` comes last, exactly as it does for a sermon: until that line the source
is invisible to retrieval, so a half-embedded work can never answer with three
passages of twelve. A failure marks the source `FAILED` -- a state somebody can
see and retry -- rather than leaving a source that silently returns nothing.

Institutional source text is NOT encrypted at rest, unlike a sermon
transcript, and the difference is in what the two contain. A sermon transcript
names congregants and describes their circumstances: personal data about people
who never signed up for MyVow. A published lecture or journal article is a
public work by a named author.

`checkSourceScripture` is a deliberate parallel of `checkSermonScripture`
rather than a shared function. That one reads an encrypted transcript and
writes `sermon_chunks`; generalising it would mean a function taking both a
decryptor and a table name. Each is about thirty lines, and the part that
actually matters -- what counts as a finding -- is already shared, in
`planChunkFindings`.

### The visibility predicate has one implementation and three renderings

`src/lib/theology/visibility.ts` is pure and holds the rule three ways: a
plain-TypeScript predicate, a raw-SQL fragment for the vector search, and a
Prisma `where` for everything else. A test walks every combination of band and
owner across five scopes and asserts all three agree -- two agreeing while the
third drifts is how a boundary stops being one.

Fail-closed details worth stating:

- A scope that can read nothing renders as `FALSE`, never as an empty string. An
  empty predicate spliced into a `WHERE` is how a filter becomes a no-op, and a
  no-op here is a cross-tenant leak.
- `visibilityWhere` returns `{ OR: [] }` for the same case, which Prisma renders
  as matching nothing. An empty object would match everything.
- An explicitly empty `sourceIds` restriction means no sources, not all sources.

### The denormalised columns are kept true by the database

`source_passages` carries `visibility` and `churchId` denormalised from its
source, and the filter is applied to the passage row rather than reached
through a join -- the same reasoning as `SermonChunk.churchId`. That only holds
while the denormalised columns are true, so triggers maintain them: one syncs a
passage from its source on insert, another cascades a source's visibility
change to its passages in the same statement. The integration test inserts
every passage claiming `PRIVATE` and no church, so the triggers are what make
the suite pass; dropping one makes it fail loudly.

### The audit row stores a hash, not the question

A member asking "can I remarry after what my husband did" has told the platform
something about their marriage, and `comparison_brief_runs` is read for product
analytics by people with no business knowing it. The row holds a SHA-256 of the
normalised query plus counts, which answers what analytics actually asks -- how
often a subject is researched, whether briefs come back empty -- without
storing the sentence. The brief is a POST for the same reason: a query string
ends up in access logs, referrer headers and browser history.

### Retrieval is best-effort; curation is not

An embeddings outage narrows a brief to its curated positions rather than
failing it. A curated comparison with no retrieved passages is a complete and
honest answer, just a narrower one, and taking the research surface offline for
a model outage would be the wrong trade.

## Schema

Nine models. `TheologicalTradition` is `GLOBAL` in
`src/lib/residency/classification.ts`; everything else is `REGIONAL`, on the
rule that file states -- where the answer is arguable, `REGIONAL` is the safe
side.

Constraints that are not expressible in `schema.prisma` and therefore live by
hand in the migration:

- `churches.theologyComparisonScope` is `SHARED` or `OWN_ONLY`.
- A source with no owning church must be `SHARED_RESEARCH` or `PUBLIC`: a
  `TENANT` source with no tenant is unreachable by anybody and a `PRIVATE` one
  with no owner is unreachable even by its owner. Both are mistakes rather than
  configurations.
- `SHARED_RESEARCH` and `PUBLIC` require both rights-attestation columns.
- `withdrawnAt` and `withdrawnReason` are both set or neither. A tombstone that
  does not say why is not evidence of anything.
- The three triggers described above.
- An `ivfflat` index matching `sermon_chunks_embedding_idx` in method, opclass
  and list count, because the two halves of the `UNION` must rank alike. It is
  registered in `scripts/check-migration-drift.ts` as expected-unexpressible,
  alongside the sermon one.

## Seed data

`npm run theology:seed` writes thirteen traditions across eight families and
the divorce-and-remarriage question: four positions, nineteen arguments, twelve
anchor verses. Every citation is checked against `scripture_verses` as it is
written and dropped with a warning where the corpus cannot vouch for it, so the
seeded question never claims a verified reference it does not have.

It deliberately creates **no sources and no holders**. A holder must point at a
real work a reader can go and check; inventing one to make a demo look fuller
is the dishonesty the feature exists to remove. The seeded question therefore
reports, truthfully, that nobody reachable is recorded as holding each view --
which is the state of the corpus until a real lecture, debate or sermon is
registered and a curator attributes it.

## What this deliberately does not do

- It does not decide which position is right, and does not ask a model to.
- It does not infer agreement from citation overlap.
- It does not invent a position nobody has curated.
- It does not share anything a church has not published on purpose.
- It does not route pastoral material into the clinical lane. The grounding
  states the separation explicitly; the lanes are kept apart everywhere else in
  this codebase and scripture-derived content arriving as therapeutic advice
  would quietly undo that at the point a member is most vulnerable.

## The church-facing surfaces

All three live in the church portal (`/church/dashboard`), not in ChatRestore.
The people who know which views are really held in a fellowship -- and who can
name the lecture, debate or sermon where somebody holds one -- are a
congregation's elders and preachers, not a member in a chat window.

### Curation

`src/lib/theology/curation.ts` holds the writes; the routes under
`/api/church/[churchId]/theology/questions/...` are thin. `TheologyCurator`
mounts in the dashboard.

Two boundaries, both tested:

A church may curate **only** questions carrying its own `churchId`.
Platform-curated questions (`churchId` null) are readable by every tenant and
editable by none, because one congregation quietly rewriting the shared corpus
would make every brief untrustworthy. Every lookup resolves by `(id AND
churchId)` and refuses rather than falling back to a lookup by id alone.

A holder's `sourceId` **arrives in a request body**, so it is resolved against
the curating church's own comparison scope before the holder is written. The
read path would drop an attribution pointing at another congregation's `TENANT`
source anyway -- but a successful write would confirm that the source id is
real, which is an oracle a request body should not get. Refusals for an
unreachable source and for a nonexistent one are identical in status and
message, and a test asserts that.

Three smaller decisions the forms encode:

- A `SCRIPTURE` entry has **no text field**. Its wording comes from the corpus
  at read time, so there is nowhere for a mis-remembered verse to be typed, and
  one with no verifiable reference is refused at the write rather than stored
  and silently dropped at read -- which would look to a curator like the save
  failing at random.
- Every other kind **keeps its argument when a reference is mistyped**, with
  the rejected references named back. Somebody's reasoning survives a typo;
  `citationsVerifiedAt` stays null so a brief knows not to claim otherwise.
- A question's slug carries a random suffix, because the column is globally
  unique and two congregations must both be able to study divorce and
  remarriage.

### The comparison corpus as a chat source

`src/lib/theology/chat.ts`, wired into the ChatRestore turn as step 3c, beside
the sermon grounding and inside the same `try` -- it is an enhancement, and a
member must still get an answer if the corpus is empty.

The point, stated plainly: when a church member asks about a disputed subject,
the assistant answers **from curated sources rather than from what it
remembers**. A model's recollection of "the positions on divorce and
remarriage" is unsourced, unfalsifiable and confidently wrong in ways nobody
can check. The injected block says so in as many words -- answer from the brief
only, and if it is not there, say the curated sources do not cover it rather
than filling the gap.

It fires only when a **curated question matches** what was asked. The corpus
decides, not a classifier and not the model: catalogue the subject and the
assistant gets the catalogue; leave it uncatalogued and it answers as before.
`findQuestionForQuery` needs more than one of the question's own words, and the
match is checked *before* `compare()` runs, so a turn that drew on nothing
records no audit row -- a member whose turn used no brief has not researched
anything and the analytics table should not say they did.

Church members only, at their own churches' scope, resolved from ACTIVE
memberships and never from a request.

The prompt-budget question answered itself once the trigger was "a curated
question matched": the block only appears on turns where it is the subject, and
`MAX_CHAT_POSITIONS` caps it at five positions. Trimming **regenerates** the
caveats rather than appending to them -- one caveat names every position with
no reachable holder, so appending put the labels of the just-dropped positions
back into the prompt. A test caught that; anything derived from `positions` has
to be recomputed when they are trimmed.

The allowlist is widened by **citation only**, never by scanning an argument's
prose. A curated sentence about Matthew 19:9 that happens to mention
Deuteronomy 24:1 must not make Deuteronomy 24:1 citable, and a test constructs
exactly that case. The brief's source prose does go to the verifier, so a
mis-worded quotation repeating a published lecture is labelled as echoing the
source rather than read as invention -- it is cut either way.

And it must not turn distress into a seminar. Somebody writing "can I remarry
after what my husband did" is not asking for a survey, and the block says to
answer them as a person first and offer the comparison only if they want it.
The safety perimeter runs well before this, so a crisis message never reaches
it.

### Research scope

`Church.theologyComparisonScope`, set from `TheologyComparisonSettings`.

The screen's work is keeping two things apart that are easy to confuse, so the
contribution counts sit beside the control: what a church **contributes** is
decided per source when it publishes one; what its **members read** is decided
here, once. A test asserts that narrowing the read scope retracts no published
source. Elders curating are deliberately unaffected -- `createHolder` resolves
sources at the church's full scope, because the setting governs what members
read in a brief, not what a curator may cite while building one.

## Follow-on work, named rather than built

- **Positions ranked or voted.** Deliberately absent, and should stay absent.
- **A platform-level curation surface.** Staff curate the shared corpus through
  `npm run theology:seed`; there is no admin screen for it.
