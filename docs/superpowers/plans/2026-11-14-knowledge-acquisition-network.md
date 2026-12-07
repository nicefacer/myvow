# Knowledge acquisition network

Written 2026-11-14. Shipped in one slice. The subsystem reference is
`docs/knowledge-acquisition.md`; this file is the record of what was decided
and why, and what was deliberately left out.

## The ask

A multi-tenant knowledge acquisition system for different denominations,
starting with the Churches of Christ, able to collect thousands of resources
from the Christian Chronicle, the universities, the congregations, individual
preachers, the lectureships, the Christian libraries and personal sermon
archives -- through a separate portal where a contributor can register, upload,
identify the author, grant permissions, categorise, track processing, review
attribution, and request correction or withdrawal.

## What was already here

- `Church` / `ChurchMembership` -- B2B tenancy, created by staff during a sales
  conversation, not self-service.
- `Sermon` / `SermonChunk` / `SermonAttestation` / `SermonJob` -- per-church
  sermon ingestion with a transcribe-chunk-embed pipeline, pgvector retrieval
  filtered by `churchId`, a one-checkbox rights attestation, and takedown.
- `src/lib/scripture/*` -- a WEB-corpus scanner that judges quoted scripture in
  a transcript, used at ingestion and again at answer time.
- The admin-page registry, the RLS contract and the migration drift check.

So the retrieval machinery, the chunker, the embedding adapter, the scripture
checker and the storage wrapper all existed. What did not exist was any notion
of a tenant above a single congregation, any rights model beyond one checkbox,
any identified author, any attribution record, or any way for somebody outside
the platform to contribute at all.

## The one decision everything else follows from

**The contributed corpus is a separate subsystem from the sermon corpus, not a
widening of it.**

The sermon attestation promises a congregation that its preaching is never
shared with another church, never pooled, never sold and never used to train a
model. The contributed corpus is the opposite: material deliberately given to a
denomination-wide library under a grant that says what may be done with it.

Widening `Sermon` with a nullable `denominationId` and a `shared` flag would
have been less code and would have put those two promises one boolean apart.
Separate tables make the boundary a compile error rather than a code review:
there is no query that can return a sermon from `searchKnowledge`, and
`createResource` requires a grant, an identified author and a contributor, none
of which a sermon has.

The cost is real and is paid in `src/lib/knowledge/jobs.ts`, which is
structurally the same file as `src/lib/sermons/jobs.ts`. That duplication is
deliberate; the shared parts (chunking, embedding, scripture) are imported, and
what is duplicated is precisely the part that decides which table is written.

## What was built

Fifteen tables, sixteen enums, one migration
(`20261114120000_knowledge_acquisition_network`).

| area | tables |
|---|---|
| tenancy | `denominations` |
| contributors | `knowledge_contributors`, `contributor_memberships` |
| authorship | `knowledge_authors`, `resource_authorships` |
| taxonomy | `knowledge_categories`, `resource_category_links` |
| material | `knowledge_resources`, `resource_chunks`, `resource_jobs` |
| rights | `resource_permission_grants` |
| accountability | `resource_processing_events`, `resource_attribution_events`, `resource_requests` |
| outreach | `acquisition_prospects` |

Plus one nullable `churches.denominationId`, which records an affiliation and
grants nothing.

### Decisions worth recording

**The author is not the contributor.** A university library contributing a 1953
sermon is the contributor; the preacher is the author. Crediting the library
would be false attribution and crediting the preacher as the rights holder
would be a false claim about who granted permission. Hence
`KnowledgeAuthor` + `ResourceAuthorship` rather than a `preacher` string, and
hence `RightsBasis` as its own field: "it is our own work" and "the estate gave
us permission" are different claims with different evidence behind them.

**Seven permissions, all false by default, training never implied.** A grant
that is silent permits nothing. `allowModelTraining` is the one that cannot be
walked back -- weights do not forget -- so the portal says so beside the box,
the terms say so in the withdrawal paragraph, and nothing else implies it.

**The grant is append-only with a partial unique index.** Two live grants would
make "what may we do with this" depend on query order.

**Attribution records no identity, by construction.** The table has no user,
subject or conversation column. A contributor is owed the account of how their
work is used; a congregation that could learn who asked the question would make
the platform unsafe. The aggregate is the deliverable; the identity is not
available to aggregate from.

**A withdrawal is honoured, not weighed.** `resolveRequest` refuses a
WITHDRAWAL outright and points at `withdrawResource`, so a withdrawal can never
be marked RESOLVED by somebody who did nothing.

**A human reviews before anything is processed.** Transcription costs money per
recording, a rights claim is a claim until somebody reads it beside the
material, and "Brother Smith" is not an identification. The transition table
makes every machine stage unreachable from SUBMITTED.

**Four redundant tenancy filters plus a database trigger.** The denormalised
copies are what retrieval reads, and a copy that can drift is worse than no
copy because the filter would be confidently wrong. The trigger refuses a
mismatch; the redundancy stays anyway, because the day it is removed is the day
the trigger is dropped by a migration nobody read.

**The acquisition programme is in the product, not a spreadsheet.** A hundred
institutions each need a named contact, a conversation and a grant. The one
number that cannot be inflated by activity -- resources actually contributed --
is what the report leads with.

### One bug the tests found

The transition table refused `SUBMITTED -> ACCEPTED` while `decideReview`
admitted a decision from either SUBMITTED or UNDER_REVIEW, so a reviewer who
accepted a submission without clicking "start reviewing" first got an
`IllegalStatusTransition`. Caught by the lifecycle integration test, which
walks the path a reviewer actually takes rather than the one the table assumed.
Claiming is a courtesy to the contributor, not a step the decision depends on,
so the table was widened and a regression pins both paths.

## Tests

125 across six files, of which two run against the real database.

- `knowledge-permission-grant.test.ts` -- 30. The rights gate: terms
  determinism, hash mismatch, unnamed grantor, the empty grant, embargo and
  expiry boundaries, and that no permission implies another.
- `knowledge-resource-status.test.ts` -- 17. Withdrawal reachable everywhere
  and terminal; READY only from EMBEDDING; no machine stage before review.
- `knowledge-storage-key.test.ts` -- 13. Key traversal, cross-tenant key
  ownership, and that widening one namespace's content types does not widen
  the other's.
- `knowledge-upload.test.ts` -- 18. UTF-8 in fact rather than by extension,
  named refusals for PDF and Word, slug shape against the CHECK constraint.
- `knowledge-search.integration.test.ts` -- 20. Tenancy and permission, each
  with the row that must not be returned built as the *nearer* vector match,
  plus the database triggers.
- `knowledge-lifecycle.integration.test.ts` -- 27. All eight portal promises
  end to end.

Verified by mutation: removing the quotation gate fails one test immediately;
removing all four tenancy filters fails the leak test. Removing any three of
the four still holds, which is the redundancy working as designed and is worth
knowing before somebody "simplifies" it.

## Deliberately not built

- **Document extraction.** PDF and DOCX are refused by name with the
  alternative offered, rather than accepted and silently never read. Adding a
  parser is a dependency decision.
- **Signed download URLs.** `allowRedistribution` is recorded; the surface that
  acts on it is not built until something needs it.
- **Invitation emails.** The token is returned to the inviter, matching the
  church roster.
- **An author-merge UI.** The model and the one-hop resolution work; the merge
  is a database edit today.
- **Wiring the corpus into ChatRestore's answer path.** `searchKnowledge` and
  `recordAttribution` are the two functions that path needs, and both are
  tested, but which denominations a given member's assistant may draw on is a
  product decision about whose teaching is offered to whom -- and
  `churches.denominationId` was added so that decision has a fact to rest on
  rather than a free-text tradition string. It should be made deliberately,
  not inherited from this slice.

## Next

1. Legal review of the grant wording, then bump `GRANT_TERMS_VERSION`.
2. Decide which corpus a church's members may draw on, and wire
   `searchKnowledge` + `recordAttribution` into the answer path.
3. A document parser, and the EXTRACT job behind it.
4. Work the prospect list: the Chronicle and the Center for Restoration Studies
   first, because one reaches every congregation and the other is the archive.
