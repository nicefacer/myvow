# The knowledge acquisition network

A multi-tenant corpus contributed *by* a fellowship, *for* that fellowship.
The first tenant is the Churches of Christ; nothing in the design is specific
to it.

A congregation, a university library, a lectureship, a publication or a
preacher registers as a contributor, uploads material, names the author, grants
the permissions they are willing to grant, files it under subject headings,
watches it move, sees every use of it with the credit line it carried, and can
ask for a correction or a withdrawal at any time. That is the whole product,
and the eight verbs are the eight things the portal promises.

## What it is not

It is **not** the sermon subsystem with a wider filter. The two are deliberate
opposites and must never be merged:

| | `sermons` / `sermon_chunks` | `knowledge_resources` / `resource_chunks` |
|---|---|---|
| Whose | one congregation's own preaching | material given to a denomination-wide library |
| Shared | never, with anyone | yes, inside one denomination, per the grant |
| Trained on | never | only where `allowModelTraining` is true |
| Rights record | one attestation, one checkbox | a grant with seven permissions, a licence, a rights basis, and a named grantor |
| Reviewed by a person | no | yes, before anything is processed |

A church's sermon therefore cannot become a knowledge resource by a status
change or a backfill: it has no grant, no identified author and no contributor,
and all three are preconditions in `createResource`. Crossing the boundary
means the contributor uploading the material again, on this side, with a grant.

## The shape

```
registers -> KnowledgeContributor (PENDING)
        |
        v   staff verify
     VERIFIED  -- may now submit; PENDING may draft only
        |
        v
  createResource  ---- preconditions, all before anything is written ----
        |              1. contributor VERIFIED
        |              2. at least one author identified
        |              3. a permission grant that validates
        |              4. the material itself
        v
  KnowledgeResource (DRAFT) + ResourceAuthorship[] + ResourcePermissionGrant
        |                      ... one transaction
        v
    SUBMITTED -> UNDER_REVIEW -> ACCEPTED        (a person reads it)
        |                           |
        |                           v
        |                  TRANSCRIBING -> CHUNKING -> EMBEDDING -> READY
        |                                                             |
        v                                                             v
  NEEDS_CHANGES / REJECTED                      searchKnowledge({denominationId})
                                                             |
                                                             v
                                           quoted, with the grant's credit line
                                                             |
                                                             v
                                              ResourceAttributionEvent
                                           (resource, passage, surface, credit --
                                            never who was asking)
```

Long work runs as claimed rows in `resource_jobs`, triggered by
`POST /api/cron/knowledge-jobs`. Separate from `sermon_jobs` and its cron on
purpose: one runner reaching both corpora would be one bug away from writing a
church's private sermon into a denomination-wide index.

## The four governing properties

Each is enforced in code or in the database, not by convention.

### 1. Tenancy

Every row carries a `denominationId`. `resource_chunks`,
`resource_permission_grants` and `resource_attribution_events` carry a
denormalised copy of their resource's denomination and contributor, exactly as
`sermon_chunks.churchId` does, so the tenancy filter never depends on a join
being written correctly at a call site.

`searchKnowledge` filters on the denormalised column **and** re-checks the
parent in the join, **and** the contributor, **and** the grant -- four
redundant filters. A trigger from migration `20261114120000` refuses any row
whose copy disagrees with its parent, so all four agree by construction.

The regression test builds another denomination's passage to be the *nearer*
vector match. Verified by mutation: removing any three of the four filters
still holds; removing all four fails the test immediately.

### 2. Permission

A passage is retrievable only while a **live** grant allows indexing and
quotation, is past its embargo, and is not past its expiry -- and only while
its contributor is VERIFIED.

Seven permissions, every one false by default:

| | what it allows |
|---|---|
| `allowIndexing` | index the text at all. Without it, nothing else can happen |
| `allowQuotation` | quote a passage in an answer, with the credit line |
| `allowFullTextDisplay` | show the whole text, not only the retrieved passage |
| `allowRedistribution` | let a reader download a copy |
| `allowModelTraining` | include it in training data |
| `allowCommercialUse` | use it in paid products as well as free ones |
| `allowDerivatives` | translate, abridge, build study material |

**Training is never implied by anything else**, and the portal says in the
sentence beside the box that it cannot be undone: a model that has been trained
cannot unlearn, so a later withdrawal removes the material from the library and
the index but not from a model trained before it. `trainingEligibleResourceIds`
additionally requires `allowCommercialUse`, because MyVow charges for what the
model serves.

The grant is **append-only**. A change of mind is a new row that supersedes the
old one, and a partial unique index (`resource_permission_grants_one_live`)
holds at most one live grant per resource -- otherwise "what may we do with
this" would depend on query order.

What is stored is the full evidentiary record: the exact wording shown, its
SHA-256, its version, the grantor's name and office, the time, the IP and the
user agent. The server rebuilds the wording from its own view of the facts and
compares by hash, so a client cannot have friendlier terms recorded as the
agreement.

> **The wording is a placeholder pending legal review.** When counsel supplies
> final text, bump `GRANT_TERMS_VERSION`. Existing rows keep the wording they
> were agreed against, which is the whole reason the version and the text are
> stored per row rather than looked up.

### 3. Attribution

Every use writes a `ResourceAttributionEvent`: the resource, the passage, the
surface, and the exact credit line *as rendered*. The contributor sees it
grouped by credit line, because the question they are asking is "is it being
credited correctly" and a thousand identical rows answer it worse than one row
with a count. Two credit lines is itself the finding: the grant changed.

The table has **no user, subject or conversation column, and must never gain
one.** A contributor is entitled to know their work was used and how it was
credited. They are not entitled to know who was asking, and a congregation
that could learn a member asked the assistant about adultery last Tuesday is
exactly the harm the rest of this platform is built to prevent. The aggregate
is the deliverable; the identity is not available to aggregate from. A test
asserts the absence of those columns.

Recording is best effort and never blocks an answer: a missing row is a gap in
a report, a failed answer is a person not helped.

### 4. Withdrawal

A withdrawal is **not a request to be weighed**. Resolving one withdraws the
resource, and `src/lib/knowledge/requests.ts` provides no way to resolve it any
other way -- a queue where that right is discretionary is not the promise the
portal makes.

`withdrawResource` does, in this order:

1. status -> `WITHDRAWN`, and the text, the key version, the storage key and
   the tombstone fields written **in one transaction**. From that moment
   nothing is retrievable, because `searchKnowledge` requires `READY` and a
   null `withdrawnAt`.
2. passages deleted, queued jobs cancelled (a transcription completing after a
   withdrawal would write a transcript onto a tombstone).
3. the stored object deleted, **outside** the transaction. A storage failure
   must not roll back the withdrawal -- a resource that stayed searchable
   because a blob delete timed out would be the worst available outcome -- so
   it is recorded on the resource and retried.

The row stays as a tombstone with the reason, the requester and the moment.
That is what proves the withdrawal was honoured.

## Reach: whose library a member's assistant may draw on

The product decision `20261114120000` deliberately left open, settled on
2026-11-18 and recorded in `member_corpus_preferences`:

```
reach = (the member's church's fellowship, unless they switched it off)
      U (every fellowship the member switched on)
```

Resolved in one place, `src/lib/knowledge/reach.ts`, so no call site decides it
for itself.

**Why the church half is the default.** A congregation's own fellowship is the
library its members are likeliest to want and the one its contributors most
plainly consented to serve: the grant terms name a corpus ("the Churches of
Christ knowledge library"), not the platform.

**Why there is a chosen half at all.** Keying reach to the church alone would
leave every member without a congregation -- every individual, every
ChatRestore app user -- with no retrieval whatsoever, which is the gap this
corpus was built to close.

**Why a union rather than "explicit wins outright".** A member who switches on
a second library must not silently lose their congregation's. Losing it has to
be the thing they asked for, which is what an `enabled: false` row is -- and
why `enabled` is a column rather than the row's presence being the signal. A
presence-only design would make "switch my congregation's library off" and
"delete the row that is holding it off" the same act.

A library switched off platform-side (`Denomination.isActive`) leaves every
member's reach without anyone editing a preference.

Members choose at **Account settings -> Fellowship libraries**, served by
`GET`/`PUT /api/knowledge/my-corpus`. The screen shows three states, not a
checkbox: on because of your congregation, on because you asked, and off. A
member whose library disappeared when they left a church can then see why.

## In the answer path

`src/app/api/chatrestore/chat/route.ts`, in the retrieval block that already
grounds a member's own church's sermons:

```
guardChatRequest  (safety + firewall perimeter -- retrieval NEVER runs ahead of it)
      |
      v
reachFor(subjectId) ------------------> the libraries this member chose
      |
      v
one embedding, shared ---------------> searchSermons   (their own church)
                             \-------> searchKnowledge (per library, merged by similarity)
      |
      v
buildKnowledgeGrounding  -> prompt, and every passage into the scripture allowlist
      |
      v
the model, then guardTurn (the scripture gate)
      |
      v
usedPassages(final answer) -> recordAttributions
```

Three things about that shape are deliberate.

**One embedding.** Both corpora use the same model and width, so a second
encode would be a round trip to say the same thing.

**The library block is not the sermon block.** `buildKnowledgeGrounding` may
not say "this member's own church's preaching", because the material came from
another congregation, a university library or a family archive. It instructs
the grant's stored credit line *word for word*, because that wording is what
the contributor agreed to and what their attribution report will show them; a
paraphrased credit would make the report disagree with what the reader saw.

**Attribution is recorded from the final answer, after the scripture gate.**
This is the honesty property, and `src/lib/knowledge/quoted.ts` exists for it
alone. Counting every passage that reached a prompt would inflate every
contributor's report, because the grounding block tells the model to ignore
what is irrelevant and most turns it does. So a use is recorded only on
evidence in the gated answer: the credit line appears, or eight consecutive
words of the passage do. The test deliberately **under-counts** -- a model that
paraphrases without crediting leaves no evidence and that use goes unrecorded.
A contributor who sees fewer uses than really happened is disappointed; one who
sees more has been told something false about how their father's preaching is
being handled.

Recording after the gate matters for the same reason: if the verifier cut the
sentence that quoted a contributor, the contributor was not credited in front
of anyone, and a row saying they were would be a lie the contributor could read.

Retrieval stays wrapped in the existing try/catch. It is an enhancement: a
member in distress must still get an answer when the corpus is empty, the
embedding fails, or they have chosen no library.

## Storage

Contributed files live in the same private Azure container as sermon audio,
under a second key namespace:

```
denominations/{denominationId}/contributors/{contributorId}/resources/{resourceId}/{file}
```

A separate prefix rather than a wider sermon key, because the two corpora have
opposite promises attached and a lifecycle rule, role assignment or Event Grid
filter has to be able to name one without naming the other. All three ids must
be UUIDs because they are path segments; the filename is reduced to a safe
basename by the same function the sermon keys use.

`canonicalStoredKey` accepts both namespaces and refuses anything else, so a
key in neither is still never sent to storage. What may be *uploaded* is
decided per namespace by `allowedContentTypesFor(key)`: audio for both, plus
`text/plain` and `text/markdown` for the knowledge prefix only, so widening one
namespace cannot widen the other.

### What the intake accepts

- **Audio** (MPEG, MP4/M4A, WAV, WebM, Ogg, 25 MB) -- validated by its first
  bytes as well as its declared type, by the sermon validator, reused outright.
- **Plain text and Markdown**, uploaded or pasted -- read as UTF-8 and checked
  to be text in fact: a NUL byte or an invalid sequence is refused, because a
  mojibake passage attributed to a named preacher is a small libel.

- **PDF and Word (.docx)**, 20 MB -- stored on upload and read by the EXTRACT
  job, not in the request. Validated by their bytes like audio: a `.docx` is a
  zip, so the signature alone cannot tell it from any other zip, and the
  member names are what decide -- handing an arbitrary archive to a document
  parser is how a zip bomb gets read.

**Still refused, by name:** older binary `.doc`, RTF, OpenDocument and ePub.
Naming the format is the point -- a librarian with a folder of `.doc` files
deserves to be told which format is the problem, not that their file "is not
supported".

### Reading a document

`src/lib/knowledge/extract.ts`, behind a `DocumentReaderPort` for two reasons:
pdfjs-dist 4.x is ESM-only and uses `import.meta.url`, which Jest's CommonJS
runtime cannot load at all, and the 37 MB parser should not be in any process
that is not reading a document.

The parsers are `pdfjs-dist@4.10.38` and `mammoth@1.13.0`, pinned to those
majors because CI runs Node 20 while the Dockerfile ships Node 22 and a
dependency has to satisfy the lower. The evidence is in
`docs/superpowers/specs/2026-11-18-document-extraction-parser-choice.md`.

Hardened for untrusted input: `isEvalSupported: false` (the documented
mitigation for CVE-2024-4367, arbitrary script execution through a crafted
font), no font faces, no system fonts, no canvas, a 400-page cap and a
60-second timeout. No parser error leaves the module -- a pdfjs message can
quote the bytes it choked on, and those bytes came from an upload.

**A document we cannot read is not a document we accept.** A scanned bulletin
-- a photograph of a page, and much of what a congregation's archive holds --
is a valid PDF with no text layer: it parses *successfully* and yields nothing.
So extraction requires 200 alphanumeric characters (letters and digits, so a
page of layout dashes does not pass) and otherwise refuses by name.

The refusal routes to **NEEDS_CHANGES, not FAILED**, and the distinction is
the point. FAILED tells a contributor "something went wrong on our side; we can
retry it; you do not need to upload it again" -- for a photographed bulletin
every clause of that is false, and it would leave them waiting on a retry that
cannot help. NEEDS_CHANGES already means "waiting on the contributor, with a
note", and leads back to SUBMITTED when they send something readable.

`npm run extract:verify` drives the REAL parsers over real fixtures and asserts
those outcomes. It exists because the unit tests cannot: they drive the policy
through a fake reader, so nothing there would notice if a future pdfjs started
throwing for a scan instead of returning empty text -- which would turn "this
looks like a scan" into "we could not read this file".

## Scripture

Contributed text is judged against the WEB corpus by the same scanner the
sermon corpus uses (`src/lib/scripture/sermon-scan.ts`): judging whether a
quoted verse matches is about text, not about whose text it is.

Findings are stored per passage at ingestion and applied again live at answer
time inside `searchKnowledge`. Where scripture cannot be vouched for, the
sentence carrying it is cut from **what a reader is shown**.

**The stored text is never altered.** It is the contributor's material;
correcting it is their call, which is what the report on their page and the
correction request are for. Silently rewriting material somebody entrusted to
an archive would be the single worst thing this subsystem could do.

The revision counter (`RESOURCE_SCRIPTURE_REVISION`) is separate from the
sermon one so the two corpora can be re-swept independently.

## Roles

| | OWNER | EDITOR | VIEWER |
|---|---|---|---|
| upload | yes | yes | no |
| grant permissions | **yes** | no | no |
| withdraw | **yes** | no | no |
| invite | yes | no | no |
| submit for review | yes | yes | no |

A congregation's archive is rarely one person's job -- the preacher records,
the secretary uploads, an elder signs. Signing away rights and taking material
back are the owner's acts, and an EDITOR who could do either would make the
signature on a grant mean less than the record claims.

Staff gate **submission**, not registration. A preacher in a small congregation
can register on a Tuesday evening without a sales conversation; nothing a
stranger types reaches the corpus unreviewed.

## Row-level security

All fifteen tables get `ENABLE` + `FORCE` and no permissive policy, which
denies the restricted `myvow_app` role outright -- the fail-closed default
phase 3 set. Each is registered in `RLS_ELEVATED_ONLY`
(`src/lib/security/rls-coverage.ts`), so `npm run db:rls` accounts for it.
Point a `withRls()` path at one and it returns nothing until a migration gives
it a policy. That is the designed direction to fail in.

## Getting started

```bash
npm run knowledge:seed
```

Seeds the Churches of Christ denomination, its 37-heading taxonomy, and the
acquisition programme's starting list of sources: the Christian Chronicle, the
universities and preaching schools, the lectureships, the libraries and
archives, and open-call placeholders for congregations and family archives.

**No contact names or email addresses are seeded**, deliberately: a named
person's work contact details are theirs, they change, and a stale list of them
in a database is worse than no list. Staff add a contact when they have
actually spoken to somebody. The list is a starting point and not a verified
directory -- institutions merge, close and rename, so verify each entry before
contacting it.

## Surfaces

| | |
|---|---|
| `/knowledge` | the public front door, written for the person who has the material |
| `/knowledge/{denomination}/register` | contributor registration (needs an account) |
| `/knowledge/portal` | the contributor's library: status, permissions, attribution, requests |
| `/admin/knowledge` | the review queue, the counts, the programme report |
| `GET`/`PUT /api/knowledge/my-corpus` | a member's own choice of libraries, keyed on their session's subject |
| Account settings -> Fellowship libraries | where they choose (`CorpusChoices`, mounted in the shared `AccountSettings`) |
| `POST /api/cron/knowledge-jobs` | transcription, embedding and the scripture sweep |

`/knowledge/portal` is gated in the page rather than in `src/middleware.ts`,
for the same reason the church dashboard is: a contributor is not a global
Role, they are a user holding an ACTIVE membership.

`/admin/knowledge` is in the admin-page registry (`knowledge-review`) with
`dataPaths: ['/api/admin/knowledge']`, which is what lets middleware admit
STAFF to the queue. Its handlers already gate on `STAFF_ROLES`; without the
registry entry the ADMIN floor on `/api/admin` would make every STAFF branch of
them unreachable -- the same mismatch the `chatrestore-cases` entry exists to
correct.

## Known gaps

Two things have left this list. The ChatRestore wiring shipped on 2026-11-18
with the reach decision above
(`docs/superpowers/plans/2026-11-18-corpus-in-the-answer-path.md`), and
document extraction shipped on 2026-11-19
(`docs/superpowers/plans/2026-11-19-document-extraction.md`).

- **No signed download URLs** for contributed files. Contributors have their
  own copy, and `allowRedistribution` is recorded but not yet acted on, so the
  surface is not built until something needs it.
- **Invitations send no email.** The token is returned to the inviter to pass
  on, matching the church roster, and avoiding a route that can send mail to an
  arbitrary address.
- **`ResourceAuthorship` merging is modelled but has no staff UI.**
  `mergedIntoAuthorId` works and `resolveAuthors` follows one hop; the merge
  itself is a database edit today.
- **The grant wording is a placeholder pending legal review.** When counsel
  supplies final text, bump `GRANT_TERMS_VERSION`; existing rows keep the
  wording they were agreed against, which is why the version and the text are
  stored per row rather than looked up.
- **A member cannot see which library a quoted passage came from.** Created by
  the 2026-11-18 wiring, and the one gap on this list that is about what a
  member reads rather than what staff can do. The prompt instructs the model to
  say the material is not their own congregation's, and the credit line names
  the contributor -- but nothing in the UI enforces the distinction, so a
  member who skims past the credit could take a passage from the wider
  fellowship for their own pulpit's teaching. Worth fixing with real traffic to
  read rather than guessed at: the honest version is probably a marker on the
  quotation itself, not more prompt wording.
- **CI tests on Node 20 and production ships Node 22.** Not specific to this
  subsystem, but it is what constrains its dependency choices (see the parser
  spec), and it means CI is not exercising the runtime.
