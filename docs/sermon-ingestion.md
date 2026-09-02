# Sermon ingestion

A church uploads its own preaching. MyVow transcribes it, indexes it, and can
quote it back — with attribution — when that church's own members ask the AI
for help.

## What it does

```
church admin ticks the rights box, uploads
        │
        ▼
SermonAttestation ── required, or createSermon refuses
        │
        ▼
Sermon (PENDING) ──► Contabo object storage
        │
        ├── audio ──► TRANSCRIBING ──► whisper-1 ──► transcript (encrypted)
        └── text  ─────────────────────────────────► transcript (encrypted)
        │
        ▼
EMBEDDING ──► chunks + vector(1536) in pgvector
        │
        ▼
      READY ──► searchSermons({ churchId, queryEmbedding })
                        │
                        ▼
              quoted in the AI answer, attributed
```

Long work runs as claimed rows in `sermon_jobs`, triggered by
`POST /api/cron/sermon-jobs`. A 45-minute sermon cannot transcribe inside an
HTTP request, and a retry has to survive a process restart.

## Per-church isolation

**A church's sermons are never shared, pooled, sold, or used for training.**
That is the promise in the attestation terms, and it is enforced in code rather
than by convention.

`SermonChunk.churchId` is denormalised deliberately so the tenancy filter never
depends on a join being written correctly at a call site. `searchSermons`
filters on it *and* re-checks `Sermon.churchId` in the join condition — if the
denormalised value were ever wrong, the join catches it, and a single wrong row
is a cross-church leak.

The regression test in `__tests__/sermon-search.integration.test.ts` constructs
church B's chunk to be the **nearer** vector match to church A's query, so a
leak would rank B first and unmistakably. Verified by mutation: removing the
filters fails three tests immediately.

## Rights and takedown

The uploader ticks one box. What is stored is the evidentiary record: the exact
terms text, its SHA-256 hash, the version, and who ticked it, when, from what
IP and user agent. The hash is what makes it evidence rather than an assertion
— without it, "they agreed to our terms" is unprovable once the wording
changes.

`takedownSermon()` deletes the chunks, the embeddings, the transcript and the
stored object, keeping a tombstone: which sermon, whose church, when, why, who
asked. Hiding the row while the derivatives remained would leave the
copyrighted expression in the database and still reachable by search — not the
removal that was promised.

**The attestation row survives a takedown, deliberately.** It is the evidence
of who authorised the upload, which is exactly what is needed *after* a removal.

## Legal dependencies this code cannot satisfy

**A DMCA designated agent registered with the US Copyright Office.**

Without it the 17 U.S.C. §512 safe harbour does not attach at all, whatever the
code does. Courts treat registration as a precondition, not a formality
(*BWP Media USA v. Hollywood Fan Sites*, S.D.N.Y. 2015). It costs about $6 at
`dmca.copyright.gov`, renews every three years, and a lapsed registration means
a lapsed safe harbour.

Exposure without it: copyright infringement is strict liability, and statutory
damages run to $30,000 per work, or $150,000 if wilful, plus fees.

**§512(c) may not cover this feature anyway.** The safe harbour is for *storage
at the direction of a user*. This pipeline also transcribes, chunks, embeds and
quotes — which a rights holder may well argue is MyVow's own reproduction and
derivative-work creation, outside the harbour entirely.

That inverts the usual advice: **the indemnity in the attestation terms may be
the primary protection here, not the backup.** Statute may not reach the
processing steps. A contract does.

Also outstanding: §512(i) requires a repeat-infringer policy that is *actually
implemented*. `Church.strikeCount` exists and the takedown route increments it
when the removal is flagged as an infringement claim, but the threshold and the
termination process are a policy decision that has not been made.

The terms wording in `src/lib/sermons/attestation.ts` is a **placeholder
pending legal review**. When counsel supplies final text, bump
`SERMON_TERMS_VERSION` — existing rows keep the wording they were agreed
against, which is why version and text are stored per row.

## Privacy beyond copyright

Pastors illustrate with real people: "a couple in this church came to me last
month about their marriage" is personal data about identifiable people who
never consented to being indexed.

The per-church boundary means such content never leaves the congregation that
heard it preached. But embedding makes it *retrievable* in a way live preaching
was not, and that is a genuine change, not a neutral one. Transcripts are
encrypted at rest, all four models are classified `REGIONAL` for data
residency, and the takedown path works for a member's complaint as readily as a
rights holder's. None of that eliminates the risk.

## What has never been verified

- **No Contabo call has run.** `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`
  are empty. The endpoint and bucket path are confirmed reachable (401 and 403
  respectively, both meaning "exists, needs auth"), and nothing more.
- **No OpenAI call has run.** Neither `whisper-1` nor `text-embedding-3-small`
  has been exercised against the live API from this subsystem.
- **`CRON_SECRET` is empty**, so `POST /api/cron/sermon-jobs` returns 401 to
  every caller including a legitimate scheduler. Nothing will process until it
  is set. The same is true of the escrow auto-release job.

What *is* verified, against a real PostgreSQL with pgvector 0.8.6: chunking,
attestation, the tenancy boundary, job claiming under contention, the full
text and audio pipelines with fakes, takedown purging, and retry with backoff.

## Operating it

```bash
# Process queued work. Any scheduler; nothing platform-specific.
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/sermon-jobs
```

Run it every minute or two. Concurrent invocations are safe — jobs are claimed
atomically, so two workers cannot process one sermon twice.

Sermons stuck in a processing state are the quiet failure of this subsystem.
To find them:

```sql
SELECT id, title, status, "lastError" FROM sermons
WHERE status NOT IN ('READY', 'TAKEN_DOWN')
  AND "createdAt" < now() - interval '1 hour';
```
