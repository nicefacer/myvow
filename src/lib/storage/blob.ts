/**
 * Blob storage, wrapped: Supabase Storage.
 *
 * Slice 8 (docs/superpowers/specs/2026-09-25-slice-8-supabase-migration.md)
 * replaces Azure Blob Storage with Supabase Storage behind this SAME
 * interface (putObject/getObject/deleteObject/getSignedReadUrl,
 * BlobPort/BlobStore) so nothing downstream (src/lib/sermons/*) changed.
 *
 * Everything goes through this file so no route ever holds a credential or
 * imports the storage SDK directly, and so the rules below are enforced in
 * one place rather than trusted at every call site.
 *
 * Authentication. Always the Supabase **service_role** key -- the app talks
 * to one shared, private bucket on behalf of whichever church/coach is
 * acting, exactly like the single Azure account key did before. This is
 * deliberate, not a shortcut: per-user Storage RLS (auth.uid()-scoped
 * policies) is for buckets where an end user's own Supabase session should
 * reach their OWN objects directly (`user-files`, `payslips` -- see the
 * spec's bucket layout); the sermon pipeline is server-orchestrated only,
 * so it is the service-role client, with this file's own key-shape and
 * ownership checks standing in for what RLS would otherwise enforce.
 *
 * Rules enforced here, whatever the caller does:
 *   - Only keys of the church-scoped sermon layout are accepted, with UUID
 *     church and sermon ids, so no key can name another church's prefix by
 *     traversal or by a crafted id. The layout written before the move to
 *     Azure resolves to the current one.
 *   - Uploads are size- and type-limited, served as attachments, and can never
 *     overwrite an existing object.
 *   - The bucket is checked to be private before it is used; a bucket that
 *     allows public reads is refused.
 *   - Signed URLs are read-only, one object, short-lived, and forced to
 *     download rather than render inline.
 *   - No SDK error leaves this file. Supabase's storage errors can carry
 *     request detail; what is thrown instead names only the operation and
 *     the service's status and error code.
 *
 * NOTE: not verified against a live Supabase project (this repo has no
 * Supabase credentials -- see src/lib/supabase/env.ts, guarded throughout).
 * blobConfigured() returning false is exactly what every environment sees
 * until the owner's live cutover; the sermon routes already handle that
 * (see src/app/api/church/[churchId]/sermons/route.ts).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// ---------------------------------------------------------------------------
// Key layout
// ---------------------------------------------------------------------------

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const UUID_RE = new RegExp(`^${UUID}$`)
/** Starts with a safe character; dots allowed inside but never two together. */
const FILENAME = '[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}'
const CANONICAL_KEY = new RegExp(`^churches/(${UUID})/sermons/(${UUID})/(${FILENAME})$`)
/** The Contabo-era layout. Still resolvable; see canonicalSermonKey. */
const LEGACY_KEY = new RegExp(`^sermons/(${UUID})/(${UUID})/(${FILENAME})$`)

export const MAX_FILENAME_CHARS = 200

export interface SermonKeyParts {
  churchId: string
  sermonId: string
  filename: string
  /** True when the key was written in the pre-Azure `sermons/...` layout. */
  legacy: boolean
}

/**
 * Where an object lives: `churches/{churchId}/sermons/{sermonId}/{file}`.
 *
 * The church prefix comes first so a Storage RLS policy (for a bucket that
 * ever needs one) or a lifecycle rule can be scoped per church, and the
 * transcription pipeline reads the church and sermon from exactly this
 * shape.
 *
 * The ids must be UUIDs because they are path segments: an id of "../x" or
 * "a/b" would otherwise move the key under another church. The filename comes
 * from an upload form and is reduced to a safe basename.
 */
export function objectKeyFor(input: {
  churchId: string
  sermonId: string
  filename: string
}): string {
  const churchId = input.churchId.toLowerCase()
  const sermonId = input.sermonId.toLowerCase()
  if (!UUID_RE.test(churchId) || !UUID_RE.test(sermonId)) {
    throw new Error('Church and sermon ids must be UUIDs.')
  }
  const key = `churches/${churchId}/sermons/${sermonId}/${safeFilename(input.filename)}`
  // Belt and braces: whatever objectKeyFor builds must pass the same check
  // every storage call applies.
  if (!CANONICAL_KEY.test(key)) throw new Error('Refusing to build an invalid object key.')
  return key
}

function safeFilename(filename: string): string {
  // Percent-decoding first means an encoded separator (%2F, %5C) is treated as
  // the separator it stands for rather than surviving as literal text.
  let decoded = filename
  try {
    decoded = decodeURIComponent(filename)
  } catch {
    // Malformed escapes: keep the raw text; the character filter removes '%'.
  }
  // Basename only -- discard any directory component, POSIX or Windows.
  const base = decoded.split(/[/\\]/).pop() ?? ''
  let safe = base
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '_')
    // No ".." anywhere, so nothing downstream can read one as a parent step.
    .replace(/\.{2,}/g, '.')
    // A leading dot would produce a hidden or relative-looking key.
    .replace(/^\.+/, '')
  if (!safe || /^_*$/.test(safe)) throw new Error('Filename is empty after sanitising.')
  if (safe.length > MAX_FILENAME_CHARS) {
    // Keep the extension: the transcription service picks the decoder by it.
    const dot = safe.lastIndexOf('.')
    const ext = dot > 0 && safe.length - dot <= 10 ? safe.slice(dot) : ''
    safe = safe.slice(0, MAX_FILENAME_CHARS - ext.length) + ext
  }
  return safe
}

/** Splits a stored key, or returns null if it is not a sermon key. */
export function parseSermonKey(key: string): SermonKeyParts | null {
  const canonical = CANONICAL_KEY.exec(key)
  const legacy = canonical ? null : LEGACY_KEY.exec(key)
  const m = canonical ?? legacy
  if (!m || m[3].includes('..')) return null
  return { churchId: m[1], sermonId: m[2], filename: m[3], legacy: Boolean(legacy) }
}

/**
 * The key an object is stored under in Supabase Storage.
 *
 * A key written before the move (`sermons/{church}/{sermon}/{file}`) maps to
 * the church-scoped layout; migration 20260916230100 rewrites stored rows the
 * same way, so this only matters for a row that migration has not reached.
 * Anything else throws: an unparseable key is never sent to storage.
 */
export function canonicalSermonKey(key: string): string {
  const parts = parseSermonKey(key)
  if (!parts) throw new BlobStorageError('validate key', undefined, 'InvalidKey')
  return `churches/${parts.churchId}/sermons/${parts.sermonId}/${parts.filename}`
}

/**
 * True when a stored key belongs to this church's sermon.
 *
 * The storage credential can reach every church's objects, so isolation is
 * this check: a row whose key names another church or sermon (corrupted, or
 * written by a bug) must never be read, signed or deleted on this one's
 * behalf.
 */
export function keyBelongsTo(key: string, owner: { churchId: string; sermonId: string }): boolean {
  const parts = parseSermonKey(key)
  return Boolean(
    parts &&
      parts.churchId === owner.churchId.toLowerCase() &&
      parts.sermonId === owner.sermonId.toLowerCase()
  )
}

// ---------------------------------------------------------------------------
// Upload limits
// ---------------------------------------------------------------------------

/** Whisper's ceiling, and so the largest object the pipeline can use. */
export const MAX_BLOB_BYTES = 25 * 1024 * 1024

/** The only content types this store accepts. All audio; see sermons route. */
export const ALLOWED_CONTENT_TYPES: ReadonlySet<string> = new Set([
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/webm',
  'audio/ogg',
])

// ---------------------------------------------------------------------------
// Signed URLs
// ---------------------------------------------------------------------------

export const DEFAULT_SIGNED_URL_SECONDS = 300
export const MAX_SIGNED_URL_SECONDS = 900

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * The only error this module throws for a storage failure.
 *
 * Deliberately carries no cause: a Supabase StorageError can hold the
 * request/response detail, which is not something a caller several layers
 * up should be handed. Status and service error code are enough to act on.
 */
export class BlobStorageError extends Error {
  readonly operation: string
  readonly statusCode?: number
  readonly code?: string

  constructor(operation: string, statusCode?: number, code?: string) {
    const safeCode = code && /^[A-Za-z]{1,64}$/.test(code) ? code : undefined
    const detail = [statusCode ? `HTTP ${statusCode}` : null, safeCode ?? null]
      .filter(Boolean)
      .join(' ')
    super(`Blob storage ${operation} failed${detail ? ` (${detail})` : ''}.`)
    this.name = 'BlobStorageError'
    this.operation = operation
    this.statusCode = statusCode
    this.code = safeCode
  }
}

function toStorageError(operation: string, err: unknown): BlobStorageError {
  if (err instanceof BlobStorageError) return err
  // supabase-js's StorageApiError/StorageUnknownError shapes: `message`,
  // `name` (often the error code, e.g. 'Duplicate', 'NotFound'), and
  // sometimes a numeric-as-string `statusCode`.
  const e = err as { name?: unknown; statusCode?: unknown; status?: unknown; message?: unknown }
  const statusRaw = e?.statusCode ?? e?.status
  const status =
    typeof statusRaw === 'number'
      ? statusRaw
      : typeof statusRaw === 'string' && /^\d+$/.test(statusRaw)
        ? Number(statusRaw)
        : undefined
  const code =
    typeof e?.name === 'string' && e.name !== 'StorageApiError' && e.name !== 'StorageUnknownError'
      ? e.name
      : undefined
  return new BlobStorageError(operation, status, code)
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface BlobConfig {
  supabaseUrl: string
  serviceRoleKey: string
  bucketName: string
}

/**
 * Reads the configuration, or returns null when it is absent or invalid.
 *
 * Returns reasons rather than values: the reasons are safe to log, the values
 * include a secret.
 */
export function blobConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env
): { config: BlobConfig; problems: [] } | { config: null; problems: string[] } {
  const problems: string[] = []
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL ?? ''
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY ?? ''
  const bucketName = env.SUPABASE_STORAGE_BUCKET_SERMONS || 'sermons'

  if (!supabaseUrl) problems.push('NEXT_PUBLIC_SUPABASE_URL is missing')
  if (!serviceRoleKey) problems.push('SUPABASE_SERVICE_ROLE_KEY is missing')

  if (problems.length > 0) return { config: null, problems }
  return { config: { supabaseUrl, serviceRoleKey, bucketName }, problems: [] }
}

export function blobConfigured(): boolean {
  return blobConfigFromEnv().config !== null
}

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

/** What the pipeline needs from storage. Lets tests inject a fake. */
export interface BlobPort {
  putObject(key: string, body: Buffer, contentType: string): Promise<void>
  getObject(key: string): Promise<Buffer>
  deleteObject(key: string): Promise<void>
}

export interface BlobStore extends BlobPort {
  /**
   * A read-only URL for one blob, for handing to a browser.
   *
   * Takes the owning church and sermon so a caller cannot sign a key that is
   * not theirs, even by passing a stored key that was tampered with.
   */
  getSignedReadUrl(input: {
    key: string
    churchId: string
    sermonId: string
    expiresInSeconds?: number
  }): Promise<string>
}

export interface BlobStoreOptions {
  /** Test seam: an already-constructed Supabase client. Never set in production. */
  client?: SupabaseClient
  now?: () => number
}

export function createBlobStore(config: BlobConfig, opts: BlobStoreOptions = {}): BlobStore {
  const client =
    opts.client ??
    createClient(config.supabaseUrl, config.serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  const bucket = client.storage.from(config.bucketName)

  // Checked once per store, and again after any failure. A bucket that
  // allows public access would make every sermon publicly readable to
  // anyone who learns a key, so nothing is written to or read from it.
  let privacyChecked: Promise<void> | null = null
  async function privateBucket(): Promise<void> {
    if (!privacyChecked) {
      privacyChecked = (async () => {
        const { data, error } = await client.storage.getBucket(config.bucketName)
        if (error) throw toStorageError('check bucket', error)
        if (!data || data.public) {
          throw new BlobStorageError('check bucket', undefined, 'BucketAllowsPublicAccess')
        }
      })().catch((err) => {
        privacyChecked = null
        throw err
      })
    }
    await privacyChecked
  }

  return {
    async putObject(key, body, contentType) {
      const canonical = canonicalSermonKey(key)
      if (!Buffer.isBuffer(body) || body.byteLength === 0) {
        throw new BlobStorageError('upload', undefined, 'EmptyBody')
      }
      if (body.byteLength > MAX_BLOB_BYTES) {
        throw new BlobStorageError('upload', undefined, 'TooLarge')
      }
      if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
        throw new BlobStorageError('upload', undefined, 'ContentTypeNotAllowed')
      }
      await privateBucket()
      const { error } = await bucket.upload(canonical, body, {
        contentType,
        // Never overwrite. Each key carries a fresh sermon id, so an
        // existing object means something is wrong, not a retry.
        upsert: false,
      })
      if (error) throw toStorageError('upload', error)
    },

    async getObject(key) {
      const canonical = canonicalSermonKey(key)
      await privateBucket()
      const { data, error } = await bucket.download(canonical)
      if (error) throw toStorageError('download', error)
      if (!data) throw new BlobStorageError('download', undefined, 'NoBody')
      if (data.size > MAX_BLOB_BYTES) {
        throw new BlobStorageError('download', undefined, 'TooLarge')
      }
      const buf = Buffer.from(await data.arrayBuffer())
      // Enforced again on the materialised buffer, not only the reported
      // size, so a mismatched Content-Length cannot exhaust memory.
      if (buf.byteLength > MAX_BLOB_BYTES) {
        throw new BlobStorageError('download', undefined, 'TooLarge')
      }
      return buf
    },

    async deleteObject(key) {
      const canonical = canonicalSermonKey(key)
      await privateBucket()
      const { error } = await bucket.remove([canonical])
      if (error) throw toStorageError('delete', error)
    },

    async getSignedReadUrl({ key, churchId, sermonId, expiresInSeconds }) {
      if (!keyBelongsTo(key, { churchId, sermonId })) {
        throw new BlobStorageError('sign', undefined, 'KeyNotOwned')
      }
      const canonical = canonicalSermonKey(key)
      const ttl = expiresInSeconds ?? DEFAULT_SIGNED_URL_SECONDS
      if (!Number.isInteger(ttl) || ttl < 1 || ttl > MAX_SIGNED_URL_SECONDS) {
        throw new BlobStorageError('sign', undefined, 'InvalidExpiry')
      }
      await privateBucket()
      // `download: true` forces the response to attach rather than render --
      // the same "opened in a browser downloads, never executes" guarantee
      // the Azure implementation got from blobContentDisposition.
      const { data, error } = await bucket.createSignedUrl(canonical, ttl, { download: true })
      if (error) throw toStorageError('sign', error)
      if (!data?.signedUrl) throw new BlobStorageError('sign', undefined, 'NoSignedUrl')
      return data.signedUrl
    },
  }
}

// ---------------------------------------------------------------------------
// The process-wide store, built from the environment
// ---------------------------------------------------------------------------

let envStore: { signature: string; store: BlobStore } | null = null

function storeFromEnv(): BlobStore {
  const { config, problems } = blobConfigFromEnv()
  if (!config) {
    // Names the variables, never their values.
    throw new Error(`Blob storage is not configured: ${problems.join('; ')}.`)
  }
  // Rebuilt when the configuration changes (a rotated key), reused otherwise.
  const signature = `${config.supabaseUrl}:${config.bucketName}:${config.serviceRoleKey}`
  if (!envStore || envStore.signature !== signature) {
    envStore = { signature, store: createBlobStore(config) }
  }
  return envStore.store
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  return storeFromEnv().putObject(key, body, contentType)
}

export async function getObject(key: string): Promise<Buffer> {
  return storeFromEnv().getObject(key)
}

export async function deleteObject(key: string): Promise<void> {
  return storeFromEnv().deleteObject(key)
}

/** Audio is never public; reads are always signed, scoped and short-lived. */
export async function getSignedReadUrl(input: {
  key: string
  churchId: string
  sermonId: string
  expiresInSeconds?: number
}): Promise<string> {
  return storeFromEnv().getSignedReadUrl(input)
}

/** The real implementation, bundled for injection. */
export const blobStore: BlobPort = { putObject, getObject, deleteObject }
