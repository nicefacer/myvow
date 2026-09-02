# Sermon Ingestion (E2)

**Date:** 2026-09-02
**Status:** Approved, ready for implementation planning
**Scope:** Subsystem E2, deferred from the original E split.

## Problem

Churches hold years of preaching that answers the exact questions their members
bring to MyVow. Today that material is inert: a member in crisis at 2am gets a
generic answer when their own pastor preached on precisely their situation
eighteen months ago.

E2 ingests a church's sermons so MyVow's AI can answer that member using their
own church's teaching, with citations.

## The three constraints that shape everything

**1. Strictly per-church. No sharing, ever.**

A sermon belongs to the church that uploaded it. Its transcript, its chunks and
its embeddings are visible only to that church's members. No cross-church
retrieval, no pooled corpus, no aggregate product built on it.

This is a security boundary, not a preference, and it is enforced the way
`ownsThisSale` is: every retrieval function takes a `churchId` and filters on
it, and a test proves a cross-church query returns nothing.

**2. Copyright is attested, and takedown is honoured immediately.**

Sermons are copyrighted works. MyVow does not demand proof of ownership --
that is a terrible experience and nobody would use it. Instead the uploader
ticks one box asserting the church holds the rights, and that attestation is
recorded permanently.

**3. Not Vercel.** Deployment is Contabo plus Azure, so long-running work is
allowed. Audio transcription runs as a real background job rather than being
designed around a serverless timeout.

## Design decisions

**1. One tick box, one immutable attestation row.**

The uploader sees a single checkbox. What gets stored is the full evidentiary
record, reusing the pattern already proven in `src/lib/pricing/rosca.ts`:

- the exact terms text shown, and its SHA-256 hash
- the terms version
- who ticked it (`userId`), when, from what IP and user agent

Why the hash: without it, "they agreed to our terms" is unprovable once the
terms change. With it, MyVow can show precisely what wording a named person
accepted on a named date. That is the difference between an assertion and
evidence, and it costs the uploader nothing extra.

The ingest function refuses to run without an attestation. Not a policy -- a
precondition in code.

**2. DMCA safe harbour is claimed properly or not at all.**

Promising takedown is not the same as being protected. 17 U.S.C. §512 grants a
safe harbour from monetary liability for user-uploaded infringement, but only
if the platform actually does four things:

| Requirement | What this build provides |
| --- | --- |
| Designated agent registered with the US Copyright Office | **Cannot be built** -- a filing and a fee. Flagged as a dependency. |
| Public takedown contact and process | A documented endpoint and address |
| Expeditious removal on valid notice | `takedownSermon()`, one call, purges everything |
| Repeat-infringer termination policy | `strikeCount` on `Church`, documented threshold |

Without the registered agent, the other three are good practice but the safe
harbour does not attach. That is the single highest-value legal task here and
it is not code.

**3. Takedown purges derivatives, not just the sermon.**

A takedown that hides the sermon row but leaves the transcript, chunks and
embeddings in place has not removed the work -- the copyrighted expression is
still in the database and still reachable by search. `takedownSermon()` deletes
chunks and embeddings, deletes the object from blob storage, and keeps only a
tombstone: id, church, timestamp, reason, and who requested it.

The tombstone is what proves compliance later. The content is what has to go.

**4. Sermons may contain other people's private lives.**

Pastors illustrate. "A couple in this church came to me last month about their
marriage" is personal data about identifiable people who never consented to
being indexed and surfaced by an AI.

Mitigation, honestly bounded: the per-church boundary means such content never
leaves the congregation it was preached to, which is the same audience that
heard it live. Beyond that, the attestation terms state plainly that the church
is responsible for what it uploads, and the takedown path works for a member's
complaint as well as a copyright holder's. This does not eliminate the risk;
nothing short of not building the feature does.

**5. The AI cites, it does not merge.**

Retrieved sermon passages are presented as *quotations attributed to the
church's own preaching*, never blended into MyVow's own voice. Two reasons: a
misattributed doctrinal claim is a real harm to a church, and the existing
clinical/pastoral separation must not be muddied by scripture-derived content
appearing as clinical advice.

Retrieval is grounding for a pastoral answer. It is never a substitute for the
clinical lane, and the safety and firewall layers run before it as they do now.

## Architecture

```
church admin
     │  ticks attestation box, uploads
     ▼
SermonAttestation  ──── required, or ingest refuses
     │
     ▼
Sermon (PENDING) ──► blob storage (Contabo S3, path-style)
     │
     ├── audio ──► TRANSCRIBING ──► Whisper ──► transcript
     └── text  ──────────────────────────────► transcript
     │
     ▼
CHUNKING ──► SermonChunk[] (≈1000 chars, overlapping)
     │
     ▼
EMBEDDING ──► pgvector vector(1536)
     │
     ▼
   READY ──► searchSermons({ churchId, query })
                     │
                     ▼
            AI answer with citations
                     │
            ALWAYS filtered by churchId
```

### Data

**`Sermon`** -- `churchId`, `title`, `preacher`, `preachedOn`, `sourceType`
(`AUDIO` | `TEXT`), `storageKey`, `status`, `transcript` (encrypted at rest),
`durationSeconds`, `takedownAt`, `takedownReason`.

**`SermonChunk`** -- `sermonId`, `churchId` (denormalised deliberately, so a
retrieval filter never depends on a join being written correctly), `ordinal`,
`content`, `embedding vector(1536)`, `startsAtSeconds`.

**`SermonAttestation`** -- `sermonId`, `attestedByUserId`, `termsText`,
`termsHash`, `termsVersion`, `attestedAt`, `ipAddress`, `userAgent`. Append-only.

**`SermonJob`** -- `sermonId`, `kind` (`TRANSCRIBE` | `EMBED`), `status`,
`attempts`, `lastError`, `runAfter`. The queue.

**`SermonStatus`** -- `PENDING`, `TRANSCRIBING`, `CHUNKING`, `EMBEDDING`,
`READY`, `FAILED`, `TAKEN_DOWN`.

### Pipeline

A job table plus a worker, rather than in-request processing. A 45-minute
sermon cannot transcribe inside an HTTP request, and retries must survive a
process restart.

The worker is triggered by an authenticated route (`CRON_SECRET`, matching the
existing escrow release job) so it runs identically under Contabo cron, Azure
Scheduler, or a long-lived process. Jobs are claimed with the same atomic
compare-and-swap used for escrow release, so two workers cannot process one
sermon twice.

### Storage

Contabo Object Storage, S3-compatible, path-style addressing (Contabo does not
support virtual-host style). Audio is never public: reads go through signed
URLs. `src/lib/storage/blob.ts` wraps the client so no route imports an S3 SDK
directly and swapping to Azure later touches one file.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| No attestation | Ingest refuses. The precondition, not a warning. |
| Transcription fails | Job retries with backoff; after N attempts `FAILED` with `lastError` kept. Sermon never reaches `READY`, so it is never searchable. |
| Embedding partially written | Sermon stays `EMBEDDING`. Search requires `READY`, so a half-embedded sermon is invisible rather than partially retrievable. |
| Two workers claim one job | Atomic claim; exactly one proceeds. |
| Takedown during processing | Status forced to `TAKEN_DOWN`, jobs cancelled, derivatives purged. |
| Query names another church's sermon | Returns nothing. Filter is on `SermonChunk.churchId`, tested. |
| Blob storage unreachable | Upload fails loudly before any row is written. No orphan sermons. |

## Testing

- **Named regression test:** a query scoped to church A never returns a chunk
  belonging to church B, even when B's chunk is a closer vector match. This is
  the tenancy boundary and it is the most important test in the subsystem.
- Ingest without attestation throws.
- `takedownSermon()` leaves zero chunks, zero embeddings and a tombstone.
- Job claiming is atomic under two simultaneous workers.
- Chunking is deterministic and overlaps, so a sentence spanning a boundary is
  still retrievable.
- Status gating: a sermon not `READY` is never returned by search.

## Migration sequence

One migration: `add_sermon_ingestion`. Creates the four models, the status
enum, `CREATE EXTENSION IF NOT EXISTS vector`, and an ivfflat index on
`SermonChunk.embedding`.

The new models must be added to `src/lib/residency/classification.ts` or the
residency completeness test fails. Sermons are church content but transcripts
name identifiable people, so `Sermon`, `SermonChunk` and `SermonAttestation`
are `REGIONAL`; `SermonJob` is `REGIONAL` by association.

## Dependencies the implementer cannot create

- **A DMCA designated agent registered with the US Copyright Office.** Without
  it the safe harbour does not attach, whatever the code does.
- **Contabo credentials** in `S3_*`. The variables exist and are empty.
- **An embedding and transcription provider key.** `OPENAI_API_KEY` covers both
  via `text-embedding-3-small` and `whisper-1`; neither is verifiable here.
- **Takedown contact details** for the published policy.
