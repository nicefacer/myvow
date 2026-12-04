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
  Function: chunk (a port of chunking.ts) -> embed -> write document_chunks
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

**What the Function may touch.** It writes only `document_chunks`, in one
transaction that locks the sermon row and checks church, status (EMBEDDING)
and ownership (no in-app job) in the database first. Give it its own role:

Its INSERT names `("id", "documentId", "churchId", "ordinal", "content",
"embedding")` and deliberately not `"ownerId"`. That column is set by the
`document_chunks_owner_derived` trigger from the chunk's own sermon, so the
Function needs no knowledge of libraries and cannot file a passage under one
that is not its sermon's. A writer added later gets the same treatment without
having to know it exists.

```sql
CREATE ROLE sermon_ingest LOGIN PASSWORD '<generated>';
GRANT CONNECT ON DATABASE myvow TO sermon_ingest;
GRANT USAGE ON SCHEMA public TO sermon_ingest;
-- "ownerId" is read by the document_chunks_owner_derived trigger, which runs
-- with this role's rights (SECURITY INVOKER) when the Function inserts a
-- chunk. Without it every insert fails with a permission error on sermons.
GRANT SELECT ("id", "churchId", "ownerId", "status", "sourceType") ON knowledge_documents TO sermon_ingest;
-- SELECT ... FOR UPDATE requires UPDATE privilege; the Function updates nothing.
GRANT UPDATE ("status") ON knowledge_documents TO sermon_ingest;
GRANT SELECT ("sermonId", "kind") ON sermon_jobs TO sermon_ingest;
GRANT SELECT ("documentId"), INSERT, DELETE ON document_chunks TO sermon_ingest;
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

`DocumentChunk.churchId` is denormalised deliberately so the tenancy filter never
depends on a join being written correctly at a call site. `searchSermons`
filters on it *and* re-checks `KnowledgeDocument.churchId` in the join condition — if the
denormalised value were ever wrong, the join catches it, and a single wrong row
is a cross-church leak.

The regression test in `__tests__/sermon-search.integration.test.ts` constructs
church B's chunk to be the **nearer** vector match to church A's query, so a
leak would rank B first and unmistakably. Verified by mutation: removing the
filters fails three tests immediately.

The isolation is logical, not physical: every church's passages live in the one
`document_chunks` table and index, and every search is filtered by church. The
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
SELECT id, title, status, "lastError" FROM knowledge_documents
WHERE status NOT IN ('READY', 'TAKEN_DOWN')
  AND "createdAt" < now() - interval '1 hour';
```

## A note on names

The tables are `knowledge_documents` and `document_chunks`, renamed in
`20261122140000_rename_to_knowledge_documents` when a library stopped holding
only sermons. `sermon_jobs` and `sermon_attestations` kept their names: the
attestation is rewritten as a rights grant rather than renamed, and the job
queue belongs to this pipeline.

This document still says "sermon" throughout, and that is correct. It
describes the sermon pipeline: a church uploading its own preaching, a
preacher attributed in an answer, the structure a sermon has that a book does
not. A library holds books now; a sermon is still a sermon.
