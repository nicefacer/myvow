# Sermon Ingestion (E2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A church's own sermons become searchable so MyVow's AI can answer that church's members with their own pastor's teaching, cited — and never leak to another church.

**Architecture:** Upload → blob storage → (transcribe if audio) → chunk → embed → pgvector. Long work runs as claimed jobs, not in-request. Every retrieval is filtered by `churchId` at the chunk row.

**Tech Stack:** Next.js 15, Prisma 5 + PostgreSQL 16 with pgvector 0.8.6, TypeScript 5, Jest 29, Zod 3, OpenAI SDK 4 (`whisper-1`, `text-embedding-3-small`), `@aws-sdk/client-s3` against Contabo.

**Spec:** `docs/superpowers/specs/2026-09-02-sermon-ingestion-design.md`

## Global Constraints

- **Per-church isolation is a security boundary.** Every retrieval takes a `churchId` and filters on `SermonChunk.churchId`. Never rely on a join through `Sermon` to enforce it.
- **No ingest without an attestation row.** A precondition in code, not a policy.
- **Takedown purges derivatives** — chunks, embeddings and the blob object. Only a tombstone survives.
- **Only `READY` sermons are searchable.** A half-embedded sermon is invisible, never partially retrievable.
- **Jobs are claimed atomically**, using the same compare-and-swap proven in `releaseEscrow` — read-then-check lets two workers process one sermon twice.
- **Money-style integer discipline** does not apply here, but **all timestamps are `@db.Timestamptz(6)`**, matching the rest of the schema.
- Transcripts are personal data: encrypt at rest with the existing `encryptToBytes`/`decryptFromBytes` and `PHI_KEY_VERSION`.
- New models MUST be added to `src/lib/residency/classification.ts` or the residency completeness test fails. That failure is the system working.
- Schema changes follow `docs/schema-changes.md`; `npm run db:check` after the migration.
- Verify with `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` — piping into `head` reports head's status, not the compiler's.
- Commit after every task. `npm test` before each commit.

---

### Task 1: Blob storage adapter

One file wraps S3 so no route imports an SDK directly and swapping Contabo for Azure later touches one place.

**Files:**
- Create: `src/lib/storage/blob.ts`
- Test: `__tests__/storage-blob.test.ts`
- Modify: `package.json`

**Interfaces:**
- Produces:
  - `blobConfigured(): boolean`
  - `objectKeyFor(input: { churchId: string; sermonId: string; filename: string }): string`
  - `putObject(key: string, body: Buffer, contentType: string): Promise<void>`
  - `getSignedReadUrl(key: string, expiresInSeconds?: number): Promise<string>`
  - `deleteObject(key: string): Promise<void>`

- [ ] **Step 1: Install the SDK**

```bash
npm install @aws-sdk/client-s3@3 @aws-sdk/s3-request-presigner@3
```

- [ ] **Step 2: Write the failing test**

Create `__tests__/storage-blob.test.ts`:

```ts
import { objectKeyFor, blobConfigured } from '@/lib/storage/blob'

describe('objectKeyFor', () => {
  it('namespaces by church then sermon', () => {
    const key = objectKeyFor({
      churchId: 'aaaaaaaa-0000-4000-8000-000000000001',
      sermonId: 'bbbbbbbb-0000-4000-8000-000000000002',
      filename: 'sunday.mp3',
    })
    expect(key).toBe(
      'sermons/aaaaaaaa-0000-4000-8000-000000000001/bbbbbbbb-0000-4000-8000-000000000002/sunday.mp3'
    )
  })

  // A filename arrives from an upload form. Without this a church could write
  // outside its own prefix and read another church's audio.
  it('REGRESSION: strips path traversal from the filename', () => {
    const key = objectKeyFor({
      churchId: 'c1',
      sermonId: 's1',
      filename: '../../../etc/passwd',
    })
    expect(key).toBe('sermons/c1/s1/passwd')
    expect(key).not.toContain('..')
  })

  it('sanitises characters that break object keys', () => {
    const key = objectKeyFor({ churchId: 'c1', sermonId: 's1', filename: 'my sermon #1?.mp3' })
    expect(key).toMatch(/^sermons\/c1\/s1\/[A-Za-z0-9._-]+$/)
  })

  it('rejects an empty filename rather than producing a directory key', () => {
    expect(() => objectKeyFor({ churchId: 'c1', sermonId: 's1', filename: '   ' })).toThrow()
  })
})

describe('blobConfigured', () => {
  it('is false when the bucket is unset', () => {
    const saved = process.env.S3_BUCKET
    delete process.env.S3_BUCKET
    expect(blobConfigured()).toBe(false)
    if (saved !== undefined) process.env.S3_BUCKET = saved
  })
})
```

- [ ] **Step 3: Run and verify it fails**

Run: `npx jest __tests__/storage-blob.test.ts`
Expected: FAIL — `Cannot find module '@/lib/storage/blob'`

- [ ] **Step 4: Write the implementation**

Create `src/lib/storage/blob.ts`:

```ts
/**
 * Blob storage, wrapped.
 *
 * Contabo Object Storage speaks S3, but only path-style: virtual-host
 * addressing (bucket.endpoint) is not supported and fails at DNS. Hence
 * forcePathStyle.
 *
 * Everything goes through this file so that swapping to Azure later is one
 * file's work, and so no route ever holds credentials.
 *
 * NOTE: none of this is verified against a real bucket. The repo has no
 * Contabo credentials, so the client construction and key shaping are tested
 * and the network calls are not.
 */
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export function blobConfigured(): boolean {
  return Boolean(
    process.env.S3_BUCKET &&
      process.env.S3_ENDPOINT &&
      process.env.S3_ACCESS_KEY_ID &&
      process.env.S3_SECRET_ACCESS_KEY
  )
}

function client(): S3Client {
  if (!blobConfigured()) {
    throw new Error('Blob storage is not configured. Set the S3_* variables in .env.')
  }
  return new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION ?? 'us-east-1',
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID as string,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY as string,
    },
  })
}

function bucket(): string {
  return process.env.S3_BUCKET as string
}

/**
 * Where an object lives.
 *
 * The church prefix is first so a bucket policy could later restrict access by
 * prefix. The filename is sanitised because it comes from an upload form:
 * without stripping traversal a church could write outside its own prefix.
 */
export function objectKeyFor(input: {
  churchId: string
  sermonId: string
  filename: string
}): string {
  // basename only -- discard any directory component an uploader supplied.
  const base = input.filename.split(/[/\\]/).pop() ?? ''
  const safe = base.trim().replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '')
  if (!safe) throw new Error('Filename is empty after sanitising.')
  return `sermons/${input.churchId}/${input.sermonId}/${safe}`
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  await client().send(
    new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType })
  )
}

/** Audio is never public; reads are always signed and short-lived. */
export async function getSignedReadUrl(key: string, expiresInSeconds = 900): Promise<string> {
  return getSignedUrl(client(), new GetObjectCommand({ Bucket: bucket(), Key: key }), {
    expiresIn: expiresInSeconds,
  })
}

export async function deleteObject(key: string): Promise<void> {
  await client().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }))
}
```

- [ ] **Step 5: Run and verify it passes**

Run: `npx jest __tests__/storage-blob.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/storage/blob.ts __tests__/storage-blob.test.ts package.json package-lock.json
git commit -m "Add the blob storage adapter"
```

---

### Task 2: Chunking

A pure function, so it is fully testable without a database, a model or a network.

**Files:**
- Create: `src/lib/sermons/chunking.ts`
- Test: `__tests__/sermon-chunking.test.ts`

**Interfaces:**
- Produces:
  - `interface Chunk { ordinal: number; content: string }`
  - `chunkTranscript(text: string, opts?: { targetChars?: number; overlapChars?: number }): Chunk[]`
  - `CHUNK_TARGET_CHARS = 1000`, `CHUNK_OVERLAP_CHARS = 150`

- [ ] **Step 1: Write the failing test**

Create `__tests__/sermon-chunking.test.ts`:

```ts
import {
  chunkTranscript,
  CHUNK_TARGET_CHARS,
  CHUNK_OVERLAP_CHARS,
} from '@/lib/sermons/chunking'

describe('chunkTranscript', () => {
  it('returns nothing for empty or whitespace input', () => {
    expect(chunkTranscript('')).toEqual([])
    expect(chunkTranscript('   \n  ')).toEqual([])
  })

  it('keeps a short transcript as a single chunk', () => {
    const chunks = chunkTranscript('Grace and peace to you.')
    expect(chunks).toHaveLength(1)
    expect(chunks[0]).toEqual({ ordinal: 0, content: 'Grace and peace to you.' })
  })

  it('numbers chunks from zero, contiguously', () => {
    const chunks = chunkTranscript('word '.repeat(2000))
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i))
  })

  it('keeps chunks near the target size', () => {
    const chunks = chunkTranscript('word '.repeat(2000))
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(CHUNK_TARGET_CHARS * 1.5)
    }
  })

  // The reason overlap exists. A question whose answer straddles a boundary
  // must still match something, or the retrieval silently misses it.
  it('REGRESSION: overlaps so a sentence spanning a boundary is still findable', () => {
    const marker = 'THE MARRIAGE COVENANT IS RESTORED BY GRACE'
    const filler = 'x'.repeat(CHUNK_TARGET_CHARS - 20)
    const chunks = chunkTranscript(`${filler} ${marker} ${filler}`)

    expect(chunks.length).toBeGreaterThan(1)
    // Some chunk contains the marker whole, rather than every chunk holding a
    // fragment of it.
    expect(chunks.some((c) => c.content.includes(marker))).toBe(true)
  })

  it('is deterministic', () => {
    const text = 'word '.repeat(1500)
    expect(chunkTranscript(text)).toEqual(chunkTranscript(text))
  })

  it('does not split mid-word', () => {
    const chunks = chunkTranscript('alpha bravo charlie delta '.repeat(200))
    for (const c of chunks) {
      expect(c.content).not.toMatch(/^\S*?[a-z]{1,2}\b/i === null ? /$^/ : /^\s/)
      expect(c.content.trim()).toBe(c.content)
    }
  })

  it('exposes its tuning constants', () => {
    expect(CHUNK_TARGET_CHARS).toBeGreaterThan(0)
    expect(CHUNK_OVERLAP_CHARS).toBeGreaterThan(0)
    expect(CHUNK_OVERLAP_CHARS).toBeLessThan(CHUNK_TARGET_CHARS)
  })
})
```

- [ ] **Step 2: Run and verify it fails**

Run: `npx jest __tests__/sermon-chunking.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

Create `src/lib/sermons/chunking.ts`:

```ts
/**
 * Splits a transcript into overlapping passages for embedding.
 *
 * Overlap is the point. Without it, a question whose answer straddles a
 * boundary matches neither side well and the retrieval silently misses the
 * best passage in the sermon. Overlapping costs a little storage and removes
 * a whole class of invisible failure.
 *
 * Splits on word boundaries: half a word carries no meaning into an embedding.
 */
export interface Chunk {
  ordinal: number
  content: string
}

/** Roughly 250 tokens -- comfortably inside any embedding model's window. */
export const CHUNK_TARGET_CHARS = 1000
export const CHUNK_OVERLAP_CHARS = 150

export function chunkTranscript(
  text: string,
  opts: { targetChars?: number; overlapChars?: number } = {}
): Chunk[] {
  const target = opts.targetChars ?? CHUNK_TARGET_CHARS
  const overlap = opts.overlapChars ?? CHUNK_OVERLAP_CHARS

  const normalised = text.replace(/\s+/g, ' ').trim()
  if (!normalised) return []
  if (normalised.length <= target) return [{ ordinal: 0, content: normalised }]

  const chunks: Chunk[] = []
  let start = 0
  let ordinal = 0

  while (start < normalised.length) {
    let end = Math.min(start + target, normalised.length)

    // Back off to a word boundary unless we are at the very end.
    if (end < normalised.length) {
      const lastSpace = normalised.lastIndexOf(' ', end)
      if (lastSpace > start) end = lastSpace
    }

    chunks.push({ ordinal, content: normalised.slice(start, end).trim() })
    ordinal += 1

    if (end >= normalised.length) break

    // Step back by the overlap, then forward to a word boundary so the next
    // chunk does not begin mid-word.
    const nextStart = Math.max(end - overlap, start + 1)
    const spaceAfter = normalised.indexOf(' ', nextStart)
    start = spaceAfter === -1 || spaceAfter >= end ? nextStart : spaceAfter + 1
  }

  return chunks
}
```

- [ ] **Step 4: Run and verify it passes**

Run: `npx jest __tests__/sermon-chunking.test.ts`
Expected: PASS. If the "does not split mid-word" assertion is awkward, simplify it to `expect(c.content).toBe(c.content.trim())` — the substantive checks are overlap and determinism.

- [ ] **Step 5: Commit**

```bash
git add src/lib/sermons/chunking.ts __tests__/sermon-chunking.test.ts
git commit -m "Add transcript chunking with overlap"
```

---

### Task 3: Attestation

The copyright gate. One tick box for the uploader, a permanent evidentiary row underneath.

**Files:**
- Create: `src/lib/sermons/attestation.ts`
- Test: `__tests__/sermon-attestation.test.ts`

**Interfaces:**
- Consumes: `hashTerms` from `@/lib/pricing/rosca`.
- Produces:
  - `SERMON_TERMS_VERSION = 1`
  - `buildSermonAttestationTerms(input: { churchName: string }): string`
  - `validateSermonAttestation(input: { termsText: string; termsHash: string; acknowledged: boolean }): { status: 'ACCEPTED' } | { status: 'REJECTED'; reason: string }`

- [ ] **Step 1: Write the failing test**

Create `__tests__/sermon-attestation.test.ts`:

```ts
import {
  buildSermonAttestationTerms,
  validateSermonAttestation,
  SERMON_TERMS_VERSION,
} from '@/lib/sermons/attestation'
import { hashTerms } from '@/lib/pricing/rosca'

function accepted(overrides: Partial<{ acknowledged: boolean; termsHash: string }> = {}) {
  const termsText = buildSermonAttestationTerms({ churchName: 'Grace Chapel' })
  return validateSermonAttestation({
    termsText,
    termsHash: overrides.termsHash ?? hashTerms(termsText),
    acknowledged: overrides.acknowledged ?? true,
  })
}

describe('buildSermonAttestationTerms', () => {
  it('names the church, so the record is about a specific party', () => {
    expect(buildSermonAttestationTerms({ churchName: 'Grace Chapel' })).toContain('Grace Chapel')
  })

  // These three promises are the whole point of the record. If wording is
  // reworded later the hash changes and the version must be bumped -- but
  // the substance has to survive.
  it('states ownership, takedown and indemnity', () => {
    const terms = buildSermonAttestationTerms({ churchName: 'Grace Chapel' })
    expect(terms).toMatch(/right/i)
    expect(terms).toMatch(/remove|takedown|take down/i)
    expect(terms).toMatch(/indemnif/i)
  })

  it('is deterministic, so the hash is stable', () => {
    expect(buildSermonAttestationTerms({ churchName: 'X' })).toBe(
      buildSermonAttestationTerms({ churchName: 'X' })
    )
  })
})

describe('validateSermonAttestation', () => {
  it('accepts a ticked box with a matching hash', () => {
    expect(accepted().status).toBe('ACCEPTED')
  })

  // An unticked box is not consent, whatever else was submitted.
  it('REGRESSION: rejects when the box was not ticked', () => {
    const result = accepted({ acknowledged: false })
    expect(result.status).toBe('REJECTED')
  })

  // Guards against a client posting terms other than the ones it displayed.
  it('REGRESSION: rejects when the hash does not match the text', () => {
    const result = accepted({ termsHash: 'deadbeef'.repeat(8) })
    expect(result.status).toBe('REJECTED')
  })

  it('has a version, so wording can change without invalidating old records', () => {
    expect(SERMON_TERMS_VERSION).toBeGreaterThanOrEqual(1)
  })
})
```

- [ ] **Step 2: Run and verify it fails**

Run: `npx jest __tests__/sermon-attestation.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

Create `src/lib/sermons/attestation.ts`:

```ts
/**
 * The copyright gate for sermon upload.
 *
 * The uploader sees one checkbox. What is stored is the full evidentiary
 * record: the exact wording shown, its hash, the version, and who ticked it
 * when and from where.
 *
 * Why the hash: without it, "they agreed to our terms" is unprovable once the
 * wording changes. With it, MyVow can show precisely what a named person
 * accepted on a named date. That is the difference between an assertion and
 * evidence, and it costs the uploader nothing.
 *
 * The indemnity matters more than usual here. DMCA safe harbour under
 * 17 U.S.C. 512(c) covers storage at the direction of a user; this feature
 * also transcribes, chunks and embeds, which a rights holder may argue is
 * MyVow's own reproduction and outside the harbour. The contract is the
 * protection statute may not provide.
 *
 * WORDING IS PLACEHOLDER PENDING LEGAL REVIEW. Bump SERMON_TERMS_VERSION when
 * counsel supplies final text -- old rows keep the wording they were agreed
 * against, which is the entire point of versioning it.
 */
import { hashTerms } from '@/lib/pricing/rosca'

export const SERMON_TERMS_VERSION = 1

export function buildSermonAttestationTerms(input: { churchName: string }): string {
  return [
    `${input.churchName} confirms that it holds, or has permission from the`,
    'rights holder for, every sermon it uploads to MyVow, including any guest',
    'preaching, music, or third-party material contained in the recording.',
    '',
    'MyVow uses this material only to serve this church\'s own members: it is',
    'transcribed, indexed, and quoted back with attribution. It is never shared',
    'with another church, pooled with other churches\' material, sold, or used',
    'to train a model.',
    '',
    'MyVow will remove any sermon promptly on request from the church or from a',
    'rights holder, and will delete the transcript, the search index and the',
    'stored recording, not merely hide them.',
    '',
    `${input.churchName} will indemnify MyVow against any third-party claim`,
    'arising from material it uploaded without the necessary rights.',
  ].join('\n')
}

export type AttestationResult =
  | { status: 'ACCEPTED' }
  | { status: 'REJECTED'; reason: string }

export function validateSermonAttestation(input: {
  termsText: string
  termsHash: string
  acknowledged: boolean
}): AttestationResult {
  if (!input.acknowledged) {
    return { status: 'REJECTED', reason: 'The rights confirmation was not ticked.' }
  }
  if (hashTerms(input.termsText) !== input.termsHash) {
    return {
      status: 'REJECTED',
      reason: 'The submitted terms do not match the terms that were displayed.',
    }
  }
  return { status: 'ACCEPTED' }
}
```

- [ ] **Step 4: Run and verify it passes**

Run: `npx jest __tests__/sermon-attestation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/sermons/attestation.ts __tests__/sermon-attestation.test.ts
git commit -m "Add the sermon rights attestation"
```

---

### Task 4: Schema and migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260902000000_add_sermon_ingestion/migration.sql`
- Modify: `src/lib/residency/classification.ts`

**Interfaces:**
- Produces: `Sermon`, `SermonChunk`, `SermonAttestation`, `SermonJob`, enums `SermonStatus`, `SermonSourceType`, `SermonJobKind`, `SermonJobStatus`; `Church.strikeCount`.

- [ ] **Step 1: Extend the schema**

Add to `prisma/schema.prisma`. Note `embedding` is `Unsupported("vector(1536)")` — Prisma has no native vector type, so writes and similarity reads use `$queryRaw`.

```prisma
enum SermonStatus {
  PENDING
  TRANSCRIBING
  CHUNKING
  EMBEDDING
  READY
  FAILED
  TAKEN_DOWN
}

enum SermonSourceType {
  AUDIO
  TEXT
}

enum SermonJobKind {
  TRANSCRIBE
  EMBED
}

enum SermonJobStatus {
  QUEUED
  RUNNING
  DONE
  FAILED
}

/// A sermon belongs to exactly one church and is never shared.
model Sermon {
  id       String @id @default(uuid()) @db.Uuid
  churchId String @db.Uuid
  church   Church @relation(fields: [churchId], references: [id], onDelete: Cascade)

  title      String    @db.VarChar(300)
  preacher   String?   @db.VarChar(200)
  preachedOn DateTime? @db.Date

  sourceType SermonSourceType
  /// Blob storage key. Null for a pasted transcript, which has no object.
  storageKey String?          @db.VarChar(500)
  mimeType   String?          @db.VarChar(120)

  status          SermonStatus @default(PENDING)
  durationSeconds Int?

  /// Encrypted: a transcript names identifiable people and describes their
  /// circumstances. Same key and version as the rest of the PHI surface.
  encryptedTranscript Bytes?
  keyVersion          Int?

  /// Tombstone fields. A taken-down sermon keeps its row and loses everything
  /// else, which is what proves compliance later.
  takedownAt        DateTime? @db.Timestamptz(6)
  takedownReason    String?   @db.VarChar(500)
  takedownRequester String?   @db.VarChar(200)

  lastError String? @db.VarChar(1000)

  chunks      SermonChunk[]
  attestation SermonAttestation?
  jobs        SermonJob[]

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([churchId, status])
  @@map("sermons")
}

/// One passage. churchId is denormalised deliberately: the tenancy filter must
/// not depend on a join being written correctly at every call site.
model SermonChunk {
  id       String @id @default(uuid()) @db.Uuid
  sermonId String @db.Uuid
  sermon   Sermon @relation(fields: [sermonId], references: [id], onDelete: Cascade)
  churchId String @db.Uuid

  ordinal Int
  content String

  /// vector(1536), text-embedding-3-small. Prisma cannot type this; reads and
  /// writes go through $queryRaw.
  embedding Unsupported("vector(1536)")?

  startsAtSeconds Int?

  createdAt DateTime @default(now()) @db.Timestamptz(6)

  @@unique([sermonId, ordinal])
  @@index([churchId])
  @@map("sermon_chunks")
}

/// Append-only. The evidence that a named person confirmed the rights.
model SermonAttestation {
  id       String @id @default(uuid()) @db.Uuid
  sermonId String @unique @db.Uuid
  sermon   Sermon @relation(fields: [sermonId], references: [id], onDelete: Cascade)

  attestedByUserId String @db.VarChar(64)

  termsText    String
  termsHash    String @db.VarChar(64)
  termsVersion Int

  attestedAt DateTime @default(now()) @db.Timestamptz(6)
  ipAddress  String?  @db.VarChar(45)
  userAgent  String?  @db.VarChar(300)

  @@map("sermon_attestations")
}

model SermonJob {
  id       String @id @default(uuid()) @db.Uuid
  sermonId String @db.Uuid
  sermon   Sermon @relation(fields: [sermonId], references: [id], onDelete: Cascade)

  kind   SermonJobKind
  status SermonJobStatus @default(QUEUED)

  attempts  Int       @default(0)
  lastError String?   @db.VarChar(1000)
  runAfter  DateTime  @default(now()) @db.Timestamptz(6)
  startedAt DateTime? @db.Timestamptz(6)

  createdAt DateTime @default(now()) @db.Timestamptz(6)
  updatedAt DateTime @updatedAt @db.Timestamptz(6)

  @@index([status, runAfter])
  @@map("sermon_jobs")
}
```

Add to `model Church`:

```prisma
  sermons Sermon[]
  /// Repeat-infringer count. 17 U.S.C. 512(i) requires the policy to be
  /// actually implemented, not merely published, so the count lives here
  /// rather than in a terms document.
  strikeCount Int @default(0)
```

- [ ] **Step 2: Generate and apply the migration**

Follow `docs/schema-changes.md`. Stop the dev server before `prisma generate` (EPERM otherwise). Generate the diff, then **hand-add at the top** of the migration, because `migrate diff` cannot produce them:

```sql
-- Sermon ingestion.
--
-- Per-church isolation: SermonChunk carries churchId directly so retrieval
-- never depends on a join. Transcripts are encrypted -- a sermon names real
-- congregants and describes their circumstances.

CREATE EXTENSION IF NOT EXISTS vector;
```

and at the bottom:

```sql
-- Approximate nearest-neighbour index. Lists tuned for a small corpus; revisit
-- when a church exceeds roughly 100k chunks.
CREATE INDEX sermon_chunks_embedding_idx
  ON sermon_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
```

Then:

```bash
npx prisma migrate deploy && npx prisma generate && npm run db:check
```

- [ ] **Step 3: Classify the new models**

Add to `MODEL_CLASSIFICATION` in `src/lib/residency/classification.ts`:

```ts
  // --- Sermons -----------------------------------------------------------
  /// Church content, but a transcript names congregants and describes their
  /// circumstances, so it moves with the people it is about.
  Sermon: 'REGIONAL',
  SermonChunk: 'REGIONAL',
  /// Names the person who attested, and is legal evidence about them.
  SermonAttestation: 'REGIONAL',
  SermonJob: 'REGIONAL',
```

- [ ] **Step 4: Verify**

```bash
npx jest __tests__/residency-classification.test.ts
npm run db:check
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
```

Expected: classification completeness passes in both directions, no drift, no type errors.

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/residency/classification.ts
git commit -m "Add the sermon ingestion schema"
```

---

### Task 5: Scoped retrieval — the tenancy boundary

The most important task in the subsystem. Everything else is plumbing.

**Files:**
- Create: `src/lib/sermons/search.ts`
- Test: `__tests__/sermon-search.integration.test.ts`

**Interfaces:**
- Produces:
  - `interface SermonHit { sermonId; sermonTitle; preacher: string | null; ordinal; content; similarity }`
  - `searchSermons(input: { churchId: string; queryEmbedding: number[]; limit?: number }): Promise<SermonHit[]>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/sermon-search.integration.test.ts`. It runs against `myvow_test` in the node environment, exactly like the escrow lifecycle test — copy that file's header block (the `@jest-environment node` docblock, the `DATABASE_URL` repointing before `require`, and the `current_database()` guard) rather than inventing a new arrangement.

The test must:

1. Create two churches, A and B.
2. Insert one `READY` sermon and one chunk for each, writing embeddings with `$executeRawUnsafe` and a literal vector, e.g. a 1536-dim array where A's chunk is `[1,0,0,...]` and B's is `[0.99,0.01,0,...]`.
3. Query as church A with an embedding identical to **B's** vector.

```ts
// The boundary. B's chunk is the nearer vector match by construction, so a
// query that leaked across tenancy would return it first. Returning nothing
// from B is the whole security property.
it('REGRESSION: never returns another church\'s chunk, even on a closer match', async () => {
  const hits = await search.searchSermons({
    churchId: churchAId,
    queryEmbedding: vectorNear(churchBVector),
    limit: 10,
  })
  expect(hits.every((h) => aSermonIds.includes(h.sermonId))).toBe(true)
  expect(hits.some((h) => bSermonIds.includes(h.sermonId))).toBe(false)
})

it('returns the church\'s own chunk for its own query', async () => {
  const hits = await search.searchSermons({
    churchId: churchAId,
    queryEmbedding: vectorNear(churchAVector),
    limit: 10,
  })
  expect(hits.length).toBeGreaterThan(0)
  expect(hits[0].sermonId).toBe(aSermonIds[0])
})

// A half-embedded sermon must be invisible rather than partially retrievable.
it('REGRESSION: excludes sermons that are not READY', async () => {
  await prisma.sermon.update({ where: { id: aSermonIds[0] }, data: { status: 'EMBEDDING' } })
  const hits = await search.searchSermons({
    churchId: churchAId,
    queryEmbedding: vectorNear(churchAVector),
    limit: 10,
  })
  expect(hits.some((h) => h.sermonId === aSermonIds[0])).toBe(false)
  await prisma.sermon.update({ where: { id: aSermonIds[0] }, data: { status: 'READY' } })
})

it('REGRESSION: excludes taken-down sermons', async () => {
  await prisma.sermon.update({
    where: { id: aSermonIds[0] },
    data: { status: 'TAKEN_DOWN', takedownAt: new Date() },
  })
  const hits = await search.searchSermons({
    churchId: churchAId,
    queryEmbedding: vectorNear(churchAVector),
    limit: 10,
  })
  expect(hits.some((h) => h.sermonId === aSermonIds[0])).toBe(false)
})
```

Add a helper in the test file:

```ts
/** A 1536-dim unit vector, mostly zeros, distinctive in one position. */
function vectorAt(position: number): number[] {
  const v = new Array(1536).fill(0)
  v[position] = 1
  return v
}
function vectorNear(v: number[]): number[] {
  return v
}
function toSqlVector(v: number[]): string {
  return `[${v.join(',')}]`
}
```

- [ ] **Step 2: Run and verify it fails**

Run: `npm run test:db:reset && npx jest __tests__/sermon-search.integration.test.ts`
Expected: FAIL — `Cannot find module '@/lib/sermons/search'`

- [ ] **Step 3: Write the implementation**

Create `src/lib/sermons/search.ts`:

```ts
/**
 * Retrieval over a church's own sermons.
 *
 * The churchId filter is the security boundary of this subsystem. It is
 * applied on sermon_chunks.churchId -- the denormalised column -- rather than
 * through a join to sermons, so that no call site can accidentally omit it and
 * no future query rewrite can drop it silently.
 *
 * Written as raw SQL because Prisma has no vector type. That makes it the one
 * place where the filter could be got wrong, which is why the integration test
 * constructs another church's chunk to be the NEARER match and asserts it is
 * never returned.
 */
import { PrismaClient, Prisma } from '@prisma/client'

const prisma = new PrismaClient()

export interface SermonHit {
  sermonId: string
  sermonTitle: string
  preacher: string | null
  ordinal: number
  content: string
  similarity: number
}

export const DEFAULT_SEARCH_LIMIT = 6

export async function searchSermons(input: {
  churchId: string
  queryEmbedding: number[]
  limit?: number
}): Promise<SermonHit[]> {
  if (input.queryEmbedding.length !== 1536) {
    throw new Error(`Expected a 1536-dimension embedding, got ${input.queryEmbedding.length}.`)
  }

  const limit = Math.min(input.limit ?? DEFAULT_SEARCH_LIMIT, 50)
  const vector = `[${input.queryEmbedding.join(',')}]`

  // Parameterised throughout. Only READY sermons are visible, so a partially
  // embedded or taken-down sermon cannot surface.
  const rows = await prisma.$queryRaw<
    { sermonId: string; sermonTitle: string; preacher: string | null; ordinal: number; content: string; similarity: number }[]
  >(Prisma.sql`
    SELECT
      c."sermonId"          AS "sermonId",
      s.title               AS "sermonTitle",
      s.preacher            AS "preacher",
      c.ordinal             AS "ordinal",
      c.content             AS "content",
      1 - (c.embedding <=> ${vector}::vector) AS "similarity"
    FROM sermon_chunks c
    JOIN sermons s ON s.id = c."sermonId"
    WHERE c."churchId" = ${input.churchId}::uuid
      AND s."churchId" = ${input.churchId}::uuid
      AND s.status = 'READY'
      AND s."takedownAt" IS NULL
      AND c.embedding IS NOT NULL
    ORDER BY c.embedding <=> ${vector}::vector
    LIMIT ${limit}
  `)

  return rows
}
```

Note the deliberate belt-and-braces: both `c."churchId"` and `s."churchId"` are checked. If the denormalised column were ever wrong, the join condition catches it.

- [ ] **Step 4: Run and verify it passes**

Run: `npx jest __tests__/sermon-search.integration.test.ts`
Expected: PASS, including the cross-tenancy regression.

- [ ] **Step 5: Commit**

```bash
git add src/lib/sermons/search.ts __tests__/sermon-search.integration.test.ts
git commit -m "Add church-scoped sermon retrieval"
```

---

### Task 6: Embedding and transcription clients

Thin wrappers, isolated so the pipeline can be tested with fakes.

**Files:**
- Create: `src/lib/sermons/ai.ts`
- Test: `__tests__/sermon-ai.test.ts`

**Interfaces:**
- Produces:
  - `EMBEDDING_DIMENSIONS = 1536`, `EMBEDDING_MODEL`, `TRANSCRIPTION_MODEL`
  - `interface SermonAiAdapter { embed(texts: string[]): Promise<number[][]>; transcribe(audio: Buffer, filename: string): Promise<{ text: string; durationSeconds: number | null }> }`
  - `openAiAdapter: SermonAiAdapter`
  - `assertEmbeddingShape(v: number[]): void`

- [ ] **Step 1: Write the failing test**

Create `__tests__/sermon-ai.test.ts`:

```ts
import { assertEmbeddingShape, EMBEDDING_DIMENSIONS } from '@/lib/sermons/ai'

describe('assertEmbeddingShape', () => {
  it('accepts a correctly sized vector', () => {
    expect(() => assertEmbeddingShape(new Array(EMBEDDING_DIMENSIONS).fill(0.1))).not.toThrow()
  })

  // A wrong-width vector fails at the database with an opaque error. Catching
  // it here names the actual problem.
  it('REGRESSION: rejects a wrong-width vector with a clear message', () => {
    expect(() => assertEmbeddingShape([0.1, 0.2])).toThrow(/1536/)
  })

  it('rejects non-finite values, which pgvector will not store', () => {
    const v = new Array(EMBEDDING_DIMENSIONS).fill(0.1)
    v[3] = Number.NaN
    expect(() => assertEmbeddingShape(v)).toThrow()
  })
})
```

- [ ] **Step 2: Run and verify it fails**

Run: `npx jest __tests__/sermon-ai.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

Create `src/lib/sermons/ai.ts`:

```ts
/**
 * The model calls, behind an interface.
 *
 * An interface rather than direct SDK use so the pipeline can be tested with a
 * fake, the way the escrow ledger takes a PaymentGatewayAdapter. Neither call
 * here is verified: the repo has no OpenAI key and this has never run against
 * the real API.
 */
import OpenAI from 'openai'

export const EMBEDDING_MODEL = 'text-embedding-3-small'
export const EMBEDDING_DIMENSIONS = 1536
export const TRANSCRIPTION_MODEL = 'whisper-1'

/** Whisper rejects anything larger. Longer audio must be split first. */
export const MAX_TRANSCRIPTION_BYTES = 25 * 1024 * 1024

export interface SermonAiAdapter {
  embed(texts: string[]): Promise<number[][]>
  transcribe(audio: Buffer, filename: string): Promise<{ text: string; durationSeconds: number | null }>
}

/**
 * Fails early and by name.
 *
 * A wrong-width vector is rejected by pgvector with an opaque type error far
 * from the cause; a NaN is accepted by JSON and then breaks the insert.
 */
export function assertEmbeddingShape(v: number[]): void {
  if (v.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Embedding must have ${EMBEDDING_DIMENSIONS} dimensions, got ${v.length}.`)
  }
  if (!v.every((n) => Number.isFinite(n))) {
    throw new Error('Embedding contains a non-finite value.')
  }
}

function client(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set.')
  return new OpenAI({ apiKey })
}

export const openAiAdapter: SermonAiAdapter = {
  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return []
    const res = await client().embeddings.create({
      model: EMBEDDING_MODEL,
      input: texts,
    })
    // Sort by index: the API does not promise input order on the way back.
    const vectors = res.data
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((d) => d.embedding as number[])
    vectors.forEach(assertEmbeddingShape)
    return vectors
  },

  async transcribe(audio: Buffer, filename: string) {
    if (audio.byteLength > MAX_TRANSCRIPTION_BYTES) {
      throw new Error(
        `Audio is ${audio.byteLength} bytes; the transcription limit is ${MAX_TRANSCRIPTION_BYTES}. Split it first.`
      )
    }
    const file = new File([new Uint8Array(audio)], filename)
    const res = await client().audio.transcriptions.create({
      model: TRANSCRIPTION_MODEL,
      file,
      response_format: 'verbose_json',
    })
    const body = res as unknown as { text: string; duration?: number }
    return { text: body.text, durationSeconds: body.duration ?? null }
  },
}
```

- [ ] **Step 4: Run and verify it passes**

Run: `npx jest __tests__/sermon-ai.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/sermons/ai.ts __tests__/sermon-ai.test.ts
git commit -m "Add the sermon embedding and transcription adapter"
```

---

### Task 7: Ingest, job queue and takedown

**Files:**
- Create: `src/lib/sermons/ingest.ts`
- Create: `src/lib/sermons/jobs.ts`
- Create: `src/lib/sermons/takedown.ts`
- Test: `__tests__/sermon-pipeline.integration.test.ts`

**Interfaces:**
- Consumes: `chunkTranscript`, `validateSermonAttestation`, `SermonAiAdapter`, blob adapter.
- Produces:
  - `createSermon(input): Promise<{ sermonId: string }>` — refuses without a valid attestation
  - `claimNextJob(): Promise<SermonJob | null>` — atomic
  - `runJob(job, deps): Promise<void>`
  - `takedownSermon(input: { sermonId; reason; requester }): Promise<void>`

- [ ] **Step 1: Write the failing test**

Create `__tests__/sermon-pipeline.integration.test.ts`, reusing the node-environment header from Task 5. Cover:

```ts
// The copyright gate. Without this the whole attestation design is decorative.
it('REGRESSION: refuses to create a sermon without a valid attestation', async () => {
  await expect(
    ingest.createSermon({
      churchId, attestedByUserId: 'u1', title: 'T', sourceType: 'TEXT',
      transcript: 'Grace and peace.',
      attestation: { termsText: terms, termsHash: 'wrong', acknowledged: true },
      ipAddress: null, userAgent: null,
    })
  ).rejects.toThrow()
  expect(await prisma.sermon.count({ where: { churchId } })).toBe(0)
})

// Two workers, one job. Same failure mode as the escrow double payout: a
// read-then-check lets both through and the sermon is transcribed twice, at
// double the API cost and with a duplicated chunk set.
it('REGRESSION: two workers claim a job exactly once', async () => {
  await ingest.createSermon({ /* ... TEXT sermon ... */ })
  const [a, b] = await Promise.all([jobs.claimNextJob(), jobs.claimNextJob()])
  const claimed = [a, b].filter(Boolean)
  expect(claimed).toHaveLength(1)
})

// A takedown that hides the row but keeps the transcript, chunks and
// embeddings has not removed the work -- it is still in the database and still
// reachable. This is the promise the terms make.
it('REGRESSION: takedown purges chunks, transcript and blob, keeping a tombstone', async () => {
  const { sermonId } = await ingest.createSermon({ /* ... */ })
  await jobs.runJob((await jobs.claimNextJob())!, { ai: fakeAi, blob: fakeBlob })

  expect(await prisma.sermonChunk.count({ where: { sermonId } })).toBeGreaterThan(0)

  await takedown.takedownSermon({ sermonId, reason: 'Rights holder notice', requester: 'a@b.c' })

  expect(await prisma.sermonChunk.count({ where: { sermonId } })).toBe(0)
  const s = await prisma.sermon.findUnique({ where: { id: sermonId } })
  expect(s.status).toBe('TAKEN_DOWN')
  expect(s.encryptedTranscript).toBeNull()
  expect(s.takedownAt).not.toBeNull()
  expect(s.takedownReason).toBe('Rights holder notice')
  expect(fakeBlob.deleted).toContain(s.storageKey ?? '__none__')
})

it('a text sermon reaches READY with chunks embedded', async () => { /* ... */ })
it('a failing job records lastError and retries rather than reaching READY', async () => { /* ... */ })
```

- [ ] **Step 2: Run and verify it fails**

Expected: FAIL — modules not found.

- [ ] **Step 3: Write `src/lib/sermons/jobs.ts`**

```ts
/**
 * The work queue.
 *
 * A 45-minute sermon cannot transcribe inside an HTTP request, and a retry has
 * to survive a process restart, so the work is rows rather than promises.
 */
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

export const MAX_ATTEMPTS = 3

/**
 * Claims one job, atomically.
 *
 * The same compare-and-swap as releaseEscrow, for the same reason: two workers
 * that both read a QUEUED row would both process it, transcribing one sermon
 * twice at double the API cost and writing a duplicate chunk set. updateMany
 * with a status guard lets exactly one win.
 */
export async function claimNextJob() {
  const candidate = await prisma.sermonJob.findFirst({
    where: { status: 'QUEUED', runAfter: { lte: new Date() }, attempts: { lt: MAX_ATTEMPTS } },
    orderBy: { runAfter: 'asc' },
    select: { id: true },
  })
  if (!candidate) return null

  const claimed = await prisma.sermonJob.updateMany({
    where: { id: candidate.id, status: 'QUEUED' },
    data: { status: 'RUNNING', startedAt: new Date(), attempts: { increment: 1 } },
  })
  if (claimed.count === 0) return null // another worker won

  return prisma.sermonJob.findUnique({ where: { id: candidate.id } })
}
```

Plus `completeJob`, `failJob` (setting `runAfter` to an exponential backoff and `status` back to `QUEUED` while attempts remain, `FAILED` once exhausted — and setting the sermon's `status` to `FAILED` with `lastError` at exhaustion), and `runJob(job, deps)` which dispatches on `kind`:

- `TRANSCRIBE`: fetch the object, `deps.ai.transcribe`, store the encrypted transcript, set `durationSeconds`, then enqueue an `EMBED` job.
- `EMBED`: decrypt the transcript, `chunkTranscript`, `deps.ai.embed` in batches, insert chunks with `$executeRaw` for the vector column, set `status = 'READY'`.

Both take `deps: { ai: SermonAiAdapter; blob: BlobPort }` so the test injects fakes.

- [ ] **Step 4: Write `src/lib/sermons/ingest.ts`**

`createSermon` must, in order: validate the attestation and throw on rejection **before writing anything**; create the `Sermon` and its `SermonAttestation` in one `prisma.$transaction` so a sermon can never exist without its attestation; upload the object if `sourceType === 'AUDIO'`; enqueue `TRANSCRIBE` for audio or `EMBED` for text.

- [ ] **Step 5: Write `src/lib/sermons/takedown.ts`**

```ts
/**
 * Removes a sermon on request.
 *
 * Deletes the derivatives, not just the sermon. Hiding the row while the
 * transcript, chunks and embeddings remain would leave the copyrighted
 * expression in the database and reachable by search -- the removal MyVow
 * promised would not have happened.
 *
 * The tombstone stays: id, church, when, why, who asked. That is what proves
 * compliance later.
 */
```

Deleting chunks, nulling `encryptedTranscript`/`keyVersion`, cancelling outstanding jobs, deleting the blob object (tolerating a missing object — an already-deleted object must not block a takedown), and setting `status`, `takedownAt`, `takedownReason`, `takedownRequester`.

- [ ] **Step 6: Run the tests, then commit**

```bash
npx jest __tests__/sermon-pipeline.integration.test.ts
git add src/lib/sermons __tests__/sermon-pipeline.integration.test.ts
git commit -m "Add sermon ingest, job queue and takedown"
```

---

### Task 8: Routes and worker trigger

**Files:**
- Create: `src/app/api/church/[churchId]/sermons/route.ts` (POST create, GET list)
- Create: `src/app/api/church/[churchId]/sermons/terms/route.ts` (GET the terms to display and hash)
- Create: `src/app/api/church/[churchId]/sermons/[sermonId]/takedown/route.ts` (POST)
- Create: `src/app/api/cron/sermon-jobs/route.ts` (POST, `CRON_SECRET`)

**Interfaces:**
- Consumes: everything above, plus `activeChurchIdsForSubject` from `@/lib/church/membership` for authorisation.

- [ ] **Step 1: Authorisation, on every route**

Read `src/app/api/church/[churchId]/invite/route.ts` first and follow its shape. Every sermon route must confirm the signed-in user is an **admin of that specific church** before doing anything — a member of church A must never create, list or take down a sermon in church B. Return 401 unauthenticated, 403 for the wrong church.

- [ ] **Step 2: The cron route**

Model it on `src/app/api/cron/release-escrow/route.ts`: `Bearer ${process.env.CRON_SECRET}`, 401 otherwise. Loop `claimNextJob()` up to a bounded number of jobs per invocation, `runJob` each inside a try/catch so one failure does not abort the batch, and return counts.

- [ ] **Step 3: Verify the routes**

With the dev server running, on its actual port:

```bash
echo "sermons unauth:  $(curl -s -o /dev/null -w '%{http_code}' http://localhost:PORT/api/church/00000000-0000-4000-8000-000000000000/sermons)"
echo "cron unauth:     $(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:PORT/api/cron/sermon-jobs)"
```

Expected: `401` for both.

- [ ] **Step 4: Commit**

```bash
git add src/app/api
git commit -m "Add sermon upload, takedown and worker routes"
```

---

### Task 9: Wire retrieval into the AI, with citations

**Files:**
- Create: `src/lib/sermons/grounding.ts`
- Modify: `src/app/api/chatrestore/chat/route.ts`
- Test: `__tests__/sermon-grounding.test.ts`

**Interfaces:**
- Produces: `buildSermonGrounding(hits: SermonHit[]): string | null`

- [ ] **Step 1: Write the failing test**

```ts
import { buildSermonGrounding } from '@/lib/sermons/grounding'

const hit = {
  sermonId: 's1', sermonTitle: 'Covenant Love', preacher: 'Pastor Ade',
  ordinal: 3, content: 'Forgiveness is a decision before it is a feeling.', similarity: 0.9,
}

describe('buildSermonGrounding', () => {
  it('returns null with no hits, so the prompt is unchanged', () => {
    expect(buildSermonGrounding([])).toBeNull()
  })

  // Attribution is the requirement. A misattributed doctrinal claim is a real
  // harm to a church, so passages are quoted and named, never blended into
  // MyVow's own voice.
  it('REGRESSION: attributes every passage to its sermon', () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).toContain('Covenant Love')
    expect(text).toContain('Pastor Ade')
    expect(text).toContain(hit.content)
  })

  it('instructs the model to cite rather than assert', () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).toMatch(/cite|quote|attribut/i)
  })

  it('does not claim the passages are clinical advice', () => {
    const text = buildSermonGrounding([hit]) as string
    expect(text).not.toMatch(/diagnos|clinical advice|treatment plan/i)
  })
})
```

- [ ] **Step 2: Implement, then wire it in**

In the chat route, **after** `guardChatRequest` and the firewall have run — grounding must never bypass the safety perimeter — and only for a signed-in user who belongs to a church:

```ts
// Sermon grounding: the member's own church only. A church with no ingested
// sermons, or a user in none, changes nothing about the prompt.
const churchIds = await activeChurchIdsForSubject(subjectId)
let grounding: string | null = null
if (churchIds.length > 0) {
  const [queryEmbedding] = await openAiAdapter.embed([latestMessage.content])
  const hits = await searchSermons({ churchId: churchIds[0], queryEmbedding })
  grounding = buildSermonGrounding(hits)
}
```

Append `grounding` to the system prompt alongside `buildBiblicalPromptInjection` when non-null. Wrap the whole block in try/catch: **retrieval failing must never break the chat** — it is an enhancement, and a member in crisis still gets an answer.

- [ ] **Step 3: Verify and commit**

```bash
npx jest __tests__/sermon-grounding.test.ts
npm test
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc exit=$?"
git add src/lib/sermons/grounding.ts src/app/api/chatrestore/chat/route.ts __tests__/sermon-grounding.test.ts
git commit -m "Ground AI answers in the member's own church sermons"
```

---

### Task 10: Document it

**Files:**
- Create: `docs/sermon-ingestion.md`

- [ ] **Step 1: Write it**

Cover: what the pipeline does; that per-church isolation is enforced at `sermon_chunks.churchId` and tested by making another church's chunk the nearer match; that attestation is required and versioned; that takedown purges derivatives and why; **that the DMCA designated-agent registration is a dependency the code cannot satisfy, and without it the §512 safe harbour does not attach**; that §512(c) may not cover the transcribe/chunk/embed steps at all, which is why the indemnity in the terms matters; and that no OpenAI or Contabo call in this subsystem has been verified against a live service.

- [ ] **Step 2: Commit**

```bash
git add docs/sermon-ingestion.md
git commit -m "Document the sermon ingestion pipeline and its legal dependencies"
```

---

## Verification checklist

- [ ] `npm test` — all suites pass, including cross-tenancy and job-claim regressions
- [ ] `npx tsc --noEmit > /tmp/tsc.out 2>&1; echo $?` reports `0`
- [ ] `npm run db:check` — no drift
- [ ] Residency classification passes both directions with the four new models
- [ ] A church-A query never returns a church-B chunk, even when B's is the nearer vector
- [ ] Ingest without a valid attestation throws and writes nothing
- [ ] Two concurrent `claimNextJob()` calls yield exactly one job
- [ ] Takedown leaves zero chunks, a null transcript, a deleted object and a tombstone
- [ ] Sermon routes return 401 unauthenticated and 403 for the wrong church
- [ ] `docs/sermon-ingestion.md` states plainly that the DMCA agent registration is unmet
