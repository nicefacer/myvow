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
Sermon (PENDING) ──► Azure Blob Storage
        │
        ├── audio ──► TRANSCRIBING ──► whisper-1 ──► transcript (encrypted)
        └── text  ─────────────────────────────────► transcript (encrypted)
        │
        ▼
EMBEDDING ──► chunks + vector(384) in pgvector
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

Audio can instead be processed by the Azure Functions pipeline
(`azure_functions/`), chosen by `SERMON_AUDIO_PIPELINE`; see below. Pasted
transcripts always use the in-app embed job.

## Storage

Sermon audio lives in one private Azure Blob Storage container, wrapped by
`src/lib/storage/blob.ts`; nothing else imports a storage SDK. It replaced
Contabo Object Storage, which never held a sermon (the repository never had
credentials for it).

- **Key layout:** `churches/{churchId}/sermons/{sermonId}/{file}`. Both ids
  must be UUIDs, and the filename is reduced to a safe basename (encoded
  separators decoded first, no `..`, at most 200 characters, extension set
  from the file's actual bytes). Every storage call re-validates the key. A
  key in the old layout (`sermons/{church}/{sermon}/{file}`) resolves to the
  new one, and migration `20260916230100_sermon_storage_key_layout` rewrites
  stored rows. An object stored under the old layout would need copying to
  its new key before that deploy; none exists.
- **Isolation:** the app holds one credential that can reach every church's
  objects, so isolation is enforced in code: the transcription job, takedown
  and signed URLs all refuse a key that does not name the sermon's own church
  and sermon (`keyBelongsTo`). No list operation is exposed.
- **Uploads:** 25 MB at most, audio only (MPEG, MP4/M4A, WAV, WebM, Ogg),
  checked by the file's first bytes as well as its declared type, in the route
  and again in `createSermon`. Stored with `Content-Disposition: attachment`
  and a create-only condition, so an existing object is never overwritten.
- **Privacy:** the container is checked for anonymous access before first use,
  and a public container is refused. Nothing hands out a public URL.
  `getSignedReadUrl` issues read-only, HTTPS-only, single-blob SAS URLs for 5
  minutes by default and 15 at most, only for the owning church's sermon.
- **Errors:** no Azure SDK error leaves `blob.ts` (they carry the request, which
  can carry a signature); a `BlobStorageError` names the operation, HTTP status
  and service error code only.

**Authentication from the Contabo host.** Managed Identity is Azure-compute
only and does not work there. Two methods do:

1. *Service principal with a client certificate* (preferred): the same
   `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_CERTIFICATE_PATH`
   the Key Vault KEK uses. Grant it Storage Blob Data Contributor on the
   sermons container only. Signed URLs then use a user delegation key, which
   also needs Storage Blob Delegator at account scope.
2. *Account shared key* (`AZURE_STORAGE_ACCOUNT_KEY`): simpler, but it is the
   whole account's master key. If both are set, the shared key is used.

On the storage account: `allowBlobPublicAccess = false`, HTTPS only, minimum
TLS 1.2, and (with the service principal) `allowSharedKeyAccess = false`.

## The Azure Functions pipeline

`azure_functions/sermon_ingestion` is an Event Grid-triggered Python Function.
With `SERMON_AUDIO_PIPELINE=azure-functions` set in the app:

```
upload -> BlobCreated event -> Function
  Function -- TRANSCRIBING --> webhook   (refused? stop; nothing is paid for)
  Function: download (size/type checked) -> whisper-1
  Function -- CHUNKING, EMBEDDING --> webhook
  Function: chunk (a port of chunking.ts) -> embed -> write sermon_chunks
  Function -- READY + transcript --> webhook
     app: every passage this church's and embedded?
     app: store the transcript encrypted
     app: scripture scan over the whole transcript; every passage recorded?
     app: only then READY      (scan unavailable: 202, the cron finishes it)
```

Only one pipeline may own audio. In the default `in-app` mode the webhook
refuses every report and the cron transcribes. In `azure-functions` mode
ingestion queues no transcription job, and the webhook refuses any sermon that
has one. Switching modes affects new uploads only.

**READY is gated on the scripture scan here**, unlike the in-app path where the
ingestion scan is best effort. The Function writes passages from outside the
app and the webhook is the first point the app sees them, so nothing it wrote
becomes searchable unchecked. A corpus outage delays READY (the cron's
`finalizePendingAzureSermons` retries) rather than skipping the check, and
never causes a second paid transcription. Answer-time screening still applies.

**The webhook** (`POST /api/webhooks/azure-functions/sermon-ingestion`)
authenticates like Stripe's, plus a nonce: `X-MyVow-Timestamp`,
`X-MyVow-Nonce`, and `X-MyVow-Signature: v1=<hex HMAC-SHA256(secret,
"v1:{ts}:{nonce}:" + body)>`, compared in constant time over the raw bytes
before the body is parsed. Requests more than 5 minutes off are refused, and a
nonce already seen is refused (`webhook_nonces`, unique index). An unset or
short (under 32 characters) `AZURE_FUNCTION_WEBHOOK_SECRET` fails closed with
503. The body is a strict Zod union; a report naming another church is
answered as if the sermon did not exist. Status only moves forward (a FAILED
sermon may restart, which clears the failed attempt), READY is terminal, and
repeats are no-ops. Passages found under another church's id are deleted and
the sermon failed. A report for a taken-down sermon deletes anything written
late.

**What the Function may touch.** It writes only `sermon_chunks`, in one
transaction that locks the sermon row and checks church, status (EMBEDDING)
and ownership (no in-app job) in the database first. Give it its own role:

```sql
CREATE ROLE sermon_ingest LOGIN PASSWORD '<generated>';
GRANT CONNECT ON DATABASE myvow TO sermon_ingest;
GRANT USAGE ON SCHEMA public TO sermon_ingest;
GRANT SELECT ("id", "churchId", "status", "sourceType") ON sermons TO sermon_ingest;
-- SELECT ... FOR UPDATE requires UPDATE privilege; the Function updates nothing.
GRANT UPDATE ("status") ON sermons TO sermon_ingest;
GRANT SELECT ("sermonId", "kind") ON sermon_jobs TO sermon_ingest;
GRANT SELECT ("sermonId"), INSERT, DELETE ON sermon_chunks TO sermon_ingest;
```

Its connection string is `SERMON_INGEST_DATABASE_URL` and must use
`sslmode=require` or stricter; the database must accept that role only from the
Function's outbound addresses. This is a network path to the database that the
in-app pipeline does not need; if it cannot be restricted, stay on `in-app`.

**Function settings:** `SERMON_STORAGE_ACCOUNT_URL` (managed identity,
preferred; grant Storage Blob Data Reader on the container) or
`SERMON_STORAGE_CONNECTION_STRING`; `SERMON_STORAGE_CONTAINER_NAME`;
`SERMON_INGEST_DATABASE_URL`; `OPENAI_API_KEY`; `MYVOW_WEBHOOK_BASE_URL`
(https only); `AZURE_FUNCTION_WEBHOOK_SECRET` (the app's value). Keep the
secrets in Key Vault references, not plain app settings. `AzureWebJobsStorage`
is the runtime's own account and is never used for sermons.

**Event Grid subscription:** source the media storage account, event type
`Microsoft.Storage.BlobCreated` only, subject begins with
`/blobServices/default/containers/<container>/blobs/churches/`. The Function
ignores anything else. A sermon the Function never reports on is failed by the
cron after two hours, with a message pointing at this subscription.

**Dependencies** are pinned in `azure_functions/requirements.txt`. Tests:

```bash
cd azure_functions
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements-dev.txt   # .venv/bin/python on Linux
.venv/Scripts/python -m pytest
```

The chunker is a port of `chunking.ts`; both are held to
`__tests__/fixtures/sermon-chunking-cases.json`, and the webhook signature to a
shared test vector, so the two languages cannot drift apart unnoticed.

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

The isolation is logical, not physical: every church's passages live in the one
`sermon_chunks` table and index, and every search is filtered by church. The
church panel says "Searched for your members only", which is what this
guarantees; it does not claim a separate index.

## Scripture in sermons

A transcript can misquote a verse, and every retrieved passage is material the
model may quote. So scripture in a sermon is judged against the WEB corpus like
scripture anywhere (`src/lib/scripture/sermon-scan.ts`,
`src/lib/sermons/scripture-check.ts`):

- **At answer time**, `searchSermons` screens every passage it returns: a
  sentence whose scripture cannot be vouched for is cut, the same surgery
  `sanitiseResponse` applies to a model answer. The rest of the passage stays.
  If the corpus cannot be read, every cited sentence is withheld. This is the
  check a member depends on, and it covers passages indexed before it existed
  or written by another pipeline.
- **At ingestion**, the embed job scans the whole transcript and stores
  findings on each passage (`scriptureFindings`), because a citation can end
  one passage and its recitation begin the next. Answer-time screening applies
  those too. `POST /api/cron/sermon-jobs` also sweeps any passage never
  checked, or checked by an older `SCRIPTURE_CHECK_REVISION`; bump that
  constant whenever the scanner changes.
- **The church sees it**: the sermon panel lists each sermon's findings to the
  church's admins so the transcript can be corrected (take down, re-upload).
  Members are never told. Stored sermon text is never edited by MyVow.

A quotation that shares a sentence with a citation is judged as that verse
even when it is the pastor's own words; being found in the sermon no longer
exempts it. The grounding tells the model to give the pastor's words a
sentence of their own.

Known limits: a reference spoken as words ("Ephesians chapter five, verse
twenty-five") is not recognised as a citation, and an unmarked paraphrase that
only talks about a verse is deliberately not judged.

## Retrieval and reranking

The chat route (`src/app/api/chatrestore/chat/route.ts`) does not call
`searchSermons` directly. It calls `retrieve()` (`src/lib/retrieval/`), which
runs three stages: gather a wide pool of candidates by cosine distance, rescore
them with a self-hosted cross-encoder reranker, and assemble the final
passages with a cap per sermon.

**Settings.** None is required. With nothing set the pipeline runs with the
reranking stage off.

- `RERANK_BASE_URL`: the reranker host root. Unset turns the stage off.
- `RERANK_MODEL`: the model id sent in the request body. A Text Embeddings
  Inference server serving one model ignores it. Default
  `BAAI/bge-reranker-base`, the companion to the `BAAI/bge-small-en-v1.5`
  embedding model.
- `RERANK_API_KEY`: sent as a bearer token. Omit it for a self-hosted server
  that needs no auth.
- `RERANK_TIMEOUT_MS`: how long to wait for the reranker. Default 2000.
- `RETRIEVAL_CANDIDATE_POOL`: candidates fetched. Default 20, clamped to
  `MAX_SEARCH_LIMIT` (50).
- `RETRIEVAL_FINAL_K`: passages returned. Default 6, clamped to the pool.
- `RETRIEVAL_PER_SERMON_CAP`: most passages one sermon may contribute while
  other sermons can fill the set. Default 2. It is a preference, not a limit:
  assembly makes two passes, the first honouring the cap, the second taking the
  skipped passages in their original order only if the first fell short of
  `RETRIEVAL_FINAL_K`. A church whose READY corpus is one sermon therefore
  still gets six passages, not two.

The numeric settings take positive integers; anything else falls back to the
default. The readers in `src/lib/retrieval/config.ts` look at `process.env` on
every call, so nothing inside the process caches a stale value.

The adapter calls `POST {RERANK_BASE_URL}/rerank`, the native Text Embeddings
Inference route, with `{ query, texts, model }`. It does not call an
OpenAI-style rerank endpoint.

**There is deliberately no vendor fallback.** With `RERANK_BASE_URL` unset the
stage is off and nothing is called; no path sends an unconfigured environment
to a third-party reranker. Sermon chunk text is `REGIONAL`
(`src/lib/residency/classification.ts`, line 396): a transcript names
identifiable people and describes their circumstances. A hosted reranker would
therefore be a new subprocessor and a cross-border transfer. Pointing
`RERANK_BASE_URL` at one is not a config change. It needs an entry in the
business associate ledger (the `BusinessAssociateAgreement` model, added by
migration `20260913010000_business_associate_ledger`) and a residency note
(`docs/data-residency.md`) first. This is the opposite of `clientFor` in
`src/lib/sermons/ai.ts`, which falls back to OpenAI for embeddings when
`EMBEDDINGS_BASE_URL` is unset; that shape was not copied.

**Turning it on is one variable, and so is turning it off.** Set
`RERANK_BASE_URL`; unset it to turn it off. Every reranker failure
(timeout, non-2xx, a malformed body, a wrong number of scores, a duplicate or
out-of-range index, a non-finite score) degrades to the first-stage cosine
order instead of failing the member's request. A failure logs one line,
`[retrieval] rerank degraded to first-stage order: <class>`, where the class is
`timeout`, `http`, `shape` or `error`. A malformed or non-finite score from the
reranker is logged as `shape`. (A `non-finite` class also exists, but only an
adapter injected in tests can reach it.) It never logs the query or passage
text. The reranker has never been run against a live server from this
repository; its tests use fakes.

**The stage-off path is not the previous behaviour.** Even with no reranker
configured:

- The candidate pool widens to 20, and scripture screening now runs across all
  20 instead of across the final 6. Before, screening culled the final set with
  no backfill, so an answer could be thinned to two passages. It can now
  receive six. This is a deliberate fix, but it is a behaviour change that
  arrives before any reranker exists.
- Ordering is unchanged: cosine distance.
- The per-sermon cap does **not** apply while the stage is off. It applies only
  to a reranked result, so it also stops applying when a configured reranker
  is failing: a reranker that is up but degrading gives six passages with no
  cap, which is the fallback working, not the cap being broken. When it does
  apply, it never starves a small corpus: see `RETRIEVAL_PER_SERMON_CAP`.

**Confirming the stage is live.** An unset `RERANK_BASE_URL` produces no
error, because off is normal operation, so a missing or misspelt variable
cannot be told from a deliberate choice by the absence of errors. Read the
per-answer line instead (below). Other checks:

- Check the variable is present, spelled exactly, in the deployed environment.
- Reach the host's `/rerank` route directly from the app host and confirm it
  answers a POST with one `{ index, score }` per text.
- A configured but wrong or unreachable host is not silent: each request logs
  the degraded line above.

Each grounded answer logs one line from the chat route:
`[chat] retrieval reranked=<true|false> hits=<n>`. `reranked=true` means the
reranking stage ran and its scores were used for this answer. `reranked=false`
means it did not: the variable is unset, or the reranker failed and the answer
fell back to cosine order (a degraded request also logs the
`[retrieval] rerank degraded` line above). After setting `RERANK_BASE_URL`,
confirm `reranked=true` appears on live traffic; a deploy that still shows
`reranked=false` with no degraded lines has not picked the variable up. The
line carries a flag and a count only: never the member's words, passage text or
a sermon title. It is emitted once per answer that reached retrieval, and not
for a member in no church or a request that failed before retrieval.

**The HNSW index.** Migration `20261130120000_sermon_chunks_hnsw` replaces the
ivfflat index on `sermon_chunks.embedding`. ivfflat searched only
`ivfflat.probes` lists, and probes was never set, so every query scanned about
a hundredth of the corpus. HNSW searches far more of it, a real improvement
for the unfiltered ranking, with no per-query setting.

It does not fully lift the cap for per-church search. `searchSermons` filters
by church (and status, takedown and non-null embedding) *after* the index scan.
`hnsw.ef_search` (default 40) still bounds how many nearest neighbours the scan
fetches before filtering, so a church holding a small fraction of the corpus
can still get fewer candidates than the pipeline expects, possibly none.
ivfflat had the same flaw, so this is not a regression. The follow-up is to
confirm the installed pgvector version and, if it is 0.8 or later, consider
`hnsw.iterative_scan` set at database or role level, which needs no change to
`searchSermons`. Nothing sets it yet. The integration environment is already
known: pgvector 0.8.6 (see the verified-against list below), and CI pins
`pgvector/pgvector:pg16` in `.github/workflows/pipeline.yml`. The open question
is production only: confirm which version the production database runs.

**Deploy cost of that migration:** `DROP INDEX` takes an ACCESS EXCLUSIVE lock
and the rebuild is not concurrent, so reads and writes on `sermon_chunks` block
until it finishes. Run it in a quiet window.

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

- **No Azure Storage call has run.** There are no Azure credentials in this
  repository. `__tests__/storage-blob.test.ts` drives the real SDK (request
  signing, SAS generation, error parsing) against an in-process fake HTTP
  client, so request shapes are checked; the service's answers are not.
- **The Azure Function has never been deployed.** Its tests fake storage,
  OpenAI, HTTP and Postgres. No Function app or Event Grid subscription exists
  in `infra/`.
- **No OpenAI call has run.** Neither `whisper-1` nor `text-embedding-3-small`
  has been exercised against the live API from this subsystem.
- **`CRON_SECRET` is empty**, so `POST /api/cron/sermon-jobs` returns 401 to
  every caller including a legitimate scheduler. Nothing will process until it
  is set. The same is true of the escrow auto-release job.

What *is* verified, against a real PostgreSQL with pgvector 0.8.6: chunking,
attestation, the tenancy boundary, job claiming under contention, the full
text and audio pipelines with fakes, takedown purging, retry with backoff, and
the Azure webhook's authentication, isolation and scan gate
(`__tests__/azure-sermon-pipeline.integration.test.ts`).

## Operating it

```bash
# Process queued work. Any scheduler; nothing platform-specific.
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/sermon-jobs
```

Run it every minute or two. Concurrent invocations are safe — jobs are claimed
atomically, so two workers cannot process one sermon twice.

Without storage configured the route still embeds pasted transcripts; it
answers 503 only when audio transcription work is actually waiting. Its JSON
also reports the scripture sweep and the Azure pipeline (`azure.promoted`,
`azure.waiting`, `azure.stalled`).

Sermons stuck in a processing state are the quiet failure of this subsystem.
To find them:

```sql
SELECT id, title, status, "lastError" FROM sermons
WHERE status NOT IN ('READY', 'TAKEN_DOWN')
  AND "createdAt" < now() - interval '1 hour';
```
