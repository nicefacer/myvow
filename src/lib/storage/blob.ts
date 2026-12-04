/**
 * Blob storage, wrapped: Azure Blob Storage.
 *
 * Everything goes through this file so no route ever holds a credential or
 * imports a storage SDK, and so the rules below are enforced in one place
 * rather than trusted at every call site.
 *
 * Authentication. The app runs on a Contabo host, outside Azure, so Managed
 * Identity is not available to it. Two methods work from there:
 *   - a service principal with a client certificate (AZURE_TENANT_ID,
 *     AZURE_CLIENT_ID, AZURE_CLIENT_CERTIFICATE_PATH) -- the same identity the
 *     Key Vault KEK uses. Preferred: its role assignment can be scoped to the
 *     one container, and it cannot change account settings.
 *   - the account's shared key (AZURE_STORAGE_ACCOUNT_KEY). Simpler, but it is
 *     the whole account's master key.
 * When both are set the shared key wins, because it is the one an operator set
 * on purpose for this file (the service principal variables exist for Key
 * Vault anyway).
 *
 * Rules enforced here, whatever the caller does:
 *   - Only keys of the two layouts below are accepted -- the church-scoped
 *     sermon layout and the denomination-scoped knowledge layout -- with UUID
 *     ids throughout, so no key can name another tenant's prefix by traversal
 *     or by a crafted id. The layout written before the move to Azure resolves
 *     to the current one. A key in neither layout is never sent to storage.
 *   - What may be uploaded is decided per layout (allowedContentTypesFor), so
 *     widening one namespace cannot widen the other.
 *   - Uploads are size- and type-limited, served as attachments, and can never
 *     overwrite an existing object.
 *   - The container is checked to be private before it is used; a container
 *     that allows anonymous reads is refused.
 *   - Signed URLs are read-only, HTTPS-only, one blob, and short-lived.
 *   - No SDK error leaves this file. Those errors carry the request, and the
 *     request can carry a SAS signature; what is thrown instead names only the
 *     operation and the service's status and error code.
 *
 * NOTE: not verified against a live storage account (this repo has no Azure
 * credentials). The tests drive the real SDK -- real request signing, real
 * SAS generation, real error parsing -- against an in-process fake HTTP
 * client, so the request shapes are checked; the service's answers are not.
 */
import {
  BlobServiceClient,
  StorageSharedKeyCredential,
  generateBlobSASQueryParameters,
  BlobSASPermissions,
  SASProtocol,
  type ContainerClient,
  type StoragePipelineOptions,
} from '@azure/storage-blob'
import type { TokenCredential } from '@azure/core-auth'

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
/**
 * The knowledge-corpus layout, a second namespace in the same container.
 *
 * `denominations/{denominationId}/contributors/{contributorId}/resources/{resourceId}/{file}`
 *
 * A separate prefix rather than a wider sermon key, because the two corpora
 * have opposite promises attached to them (a church's sermons are private to
 * that church; a contributed resource was given to a denomination-wide
 * library), and a storage lifecycle rule, role assignment or Event Grid filter
 * has to be able to name one without naming the other. Three ids rather than
 * two so the prefix answers "whose material is this" at every level: a
 * denomination's objects, one contributor's objects inside it, one resource's.
 */
const KNOWLEDGE_KEY = new RegExp(
  `^denominations/(${UUID})/contributors/(${UUID})/resources/(${UUID})/(${FILENAME})$`
)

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
 * The church prefix comes first so a role assignment, lifecycle rule or Event
 * Grid filter can be scoped per church, and the Azure Functions pipeline reads
 * the church and sermon from exactly this shape.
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
 * The key an object is stored under in Azure.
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
// Knowledge corpus keys
// ---------------------------------------------------------------------------

export interface KnowledgeKeyParts {
  denominationId: string
  contributorId: string
  resourceId: string
  filename: string
}

/**
 * Where a contributed resource's file lives.
 *
 * The three ids must be UUIDs because they are path segments: an id of "../x"
 * would otherwise move the object under another denomination. The filename
 * comes from an upload form and is reduced to a safe basename by the same
 * function the sermon keys use.
 */
export function objectKeyForResource(input: {
  denominationId: string
  contributorId: string
  resourceId: string
  filename: string
}): string {
  const denominationId = input.denominationId.toLowerCase()
  const contributorId = input.contributorId.toLowerCase()
  const resourceId = input.resourceId.toLowerCase()
  if (
    !UUID_RE.test(denominationId) ||
    !UUID_RE.test(contributorId) ||
    !UUID_RE.test(resourceId)
  ) {
    throw new Error('Denomination, contributor and resource ids must be UUIDs.')
  }
  const key =
    `denominations/${denominationId}/contributors/${contributorId}` +
    `/resources/${resourceId}/${safeFilename(input.filename)}`
  // Belt and braces, as with objectKeyFor: whatever this builds must pass the
  // same check every storage call applies.
  if (!KNOWLEDGE_KEY.test(key)) throw new Error('Refusing to build an invalid object key.')
  return key
}

/** Splits a stored key, or returns null if it is not a knowledge key. */
export function parseKnowledgeKey(key: string): KnowledgeKeyParts | null {
  const m = KNOWLEDGE_KEY.exec(key)
  if (!m || m[4].includes('..')) return null
  return { denominationId: m[1], contributorId: m[2], resourceId: m[3], filename: m[4] }
}

/**
 * True when a stored key belongs to this contributor's resource.
 *
 * The same reasoning as keyBelongsTo: one credential can reach every object in
 * the container, so isolation is this check. A key whose denomination or
 * contributor does not match the row that names it must never be read or
 * deleted on that row's behalf, because a corrupted or tampered key is exactly
 * how one tenant's material would be served as another's.
 */
export function knowledgeKeyBelongsTo(
  key: string,
  owner: { denominationId: string; contributorId: string; resourceId: string }
): boolean {
  const parts = parseKnowledgeKey(key)
  return Boolean(
    parts &&
      parts.denominationId === owner.denominationId.toLowerCase() &&
      parts.contributorId === owner.contributorId.toLowerCase() &&
      parts.resourceId === owner.resourceId.toLowerCase()
  )
}

/**
 * The canonical key for anything this store will touch, from either namespace.
 *
 * Every storage call goes through this rather than through one namespace's
 * parser, so an unparseable key is still never sent to storage -- the property
 * canonicalSermonKey was written to hold, now holding for two shapes instead
 * of one. A key in neither namespace throws, which is what makes a third
 * namespace a deliberate edit here rather than something that starts working
 * by itself.
 */
export function canonicalStoredKey(key: string): string {
  if (parseKnowledgeKey(key)) return key
  return canonicalSermonKey(key)
}

/**
 * The content types allowed for a contributed resource.
 *
 * Audio, because a congregation's archive is mostly recordings, plus plain
 * text and Markdown, which the intake can read without a parser. PDF and DOCX
 * are deliberately absent: accepting them means shipping a document parser,
 * which is a dependency decision and not a storage one. See
 * docs/knowledge-acquisition.md.
 */
export const KNOWLEDGE_CONTENT_TYPES: ReadonlySet<string> = new Set([
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/webm',
  'audio/ogg',
  'text/plain',
  'text/markdown',
])

/**
 * The content types allowed for one key, by the namespace it is in.
 *
 * Kept as a function of the key rather than a union of both sets, so that
 * widening what a contributor may upload can never widen what may be stored
 * under a church's sermon prefix.
 */
export function allowedContentTypesFor(key: string): ReadonlySet<string> {
  return parseKnowledgeKey(key) ? KNOWLEDGE_CONTENT_TYPES : ALLOWED_CONTENT_TYPES
}

// ---------------------------------------------------------------------------
// Upload limits
// ---------------------------------------------------------------------------

/** Whisper's ceiling, and so the largest object the pipeline can use. */
export const MAX_BLOB_BYTES = 25 * 1024 * 1024

/**
 * The content types a SERMON object may have. All audio; see the sermons route.
 *
 * The knowledge corpus has its own set (KNOWLEDGE_CONTENT_TYPES); use
 * allowedContentTypesFor(key) rather than either set directly.
 */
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
/** Tolerates a client clock slightly behind the service's. */
const SAS_CLOCK_SKEW_MS = 60_000

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * The only error this module throws for a storage failure.
 *
 * Deliberately carries no cause: an Azure RestError holds the request, whose
 * URL can hold a SAS signature and whose headers can hold an authorization
 * value. Status and service error code are enough to act on.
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
  const e = err as { statusCode?: unknown; code?: unknown; details?: { errorCode?: unknown } }
  const status = typeof e?.statusCode === 'number' ? e.statusCode : undefined
  const code =
    typeof e?.details?.errorCode === 'string'
      ? e.details.errorCode
      : typeof e?.code === 'string'
        ? e.code
        : undefined
  return new BlobStorageError(operation, status, code)
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export type BlobAuth =
  | { kind: 'shared-key'; accountKey: string }
  | { kind: 'service-principal'; tenantId: string; clientId: string; certificatePath: string }

export interface BlobConfig {
  accountName: string
  containerName: string
  auth: BlobAuth
}

/** Azure's own naming rules; a wrong name fails here rather than as a 400. */
const ACCOUNT_NAME = /^[a-z0-9]{3,24}$/
// Lowercase letters, digits and single hyphens, 3-63, starting and ending
// alphanumeric. Excludes `$web` (public static website) and `$root`.
const CONTAINER_NAME = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){2,62}$/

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
  const accountName = env.AZURE_STORAGE_ACCOUNT_NAME ?? ''
  const containerName = env.AZURE_STORAGE_CONTAINER_NAME ?? ''
  if (!ACCOUNT_NAME.test(accountName)) {
    problems.push('AZURE_STORAGE_ACCOUNT_NAME is missing or not a valid account name')
  }
  if (!CONTAINER_NAME.test(containerName)) {
    problems.push('AZURE_STORAGE_CONTAINER_NAME is missing or not a valid container name')
  }

  let auth: BlobAuth | null = null
  if (env.AZURE_STORAGE_ACCOUNT_KEY) {
    auth = { kind: 'shared-key', accountKey: env.AZURE_STORAGE_ACCOUNT_KEY }
  } else if (env.AZURE_TENANT_ID && env.AZURE_CLIENT_ID && env.AZURE_CLIENT_CERTIFICATE_PATH) {
    auth = {
      kind: 'service-principal',
      tenantId: env.AZURE_TENANT_ID,
      clientId: env.AZURE_CLIENT_ID,
      certificatePath: env.AZURE_CLIENT_CERTIFICATE_PATH,
    }
  } else {
    problems.push(
      'no credential: set AZURE_STORAGE_ACCOUNT_KEY, or AZURE_TENANT_ID + AZURE_CLIENT_ID + AZURE_CLIENT_CERTIFICATE_PATH'
    )
  }

  if (problems.length > 0 || !auth) return { config: null, problems }
  return { config: { accountName, containerName, auth }, problems: [] }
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
  /** Test seam: the SDK's HTTP client. Never set in production. */
  httpClient?: StoragePipelineOptions['httpClient']
  /** Test seam: replaces the certificate credential. */
  tokenCredential?: TokenCredential
  now?: () => number
}

export function createBlobStore(config: BlobConfig, opts: BlobStoreOptions = {}): BlobStore {
  const now = opts.now ?? Date.now
  const pipelineOptions: StoragePipelineOptions = {
    ...(opts.httpClient ? { httpClient: opts.httpClient } : {}),
  }
  const url = `https://${config.accountName}.blob.core.windows.net`

  let servicePromise: Promise<{
    service: BlobServiceClient
    sharedKey: StorageSharedKeyCredential | null
  }> | null = null

  function service() {
    if (!servicePromise) {
      servicePromise = (async () => {
        if (config.auth.kind === 'shared-key') {
          const sharedKey = new StorageSharedKeyCredential(
            config.accountName,
            config.auth.accountKey
          )
          return { service: new BlobServiceClient(url, sharedKey, pipelineOptions), sharedKey }
        }
        let credential = opts.tokenCredential
        if (!credential) {
          // Imported lazily so the identity stack only loads when it is used.
          const { ClientCertificateCredential } = await import('@azure/identity')
          credential = new ClientCertificateCredential(
            config.auth.tenantId,
            config.auth.clientId,
            config.auth.certificatePath
          )
        }
        return {
          service: new BlobServiceClient(url, credential, pipelineOptions),
          sharedKey: null,
        }
      })().catch((err) => {
        servicePromise = null
        throw toStorageError('connect', err)
      })
    }
    return servicePromise
  }

  // Checked once per store, and again after any failure. A container that
  // allows anonymous access would make every sermon publicly readable to
  // anyone who learns a key, so nothing is written to or read from it.
  let privacyChecked: Promise<void> | null = null
  async function privateContainer(): Promise<ContainerClient> {
    const { service: svc } = await service()
    const container = svc.getContainerClient(config.containerName)
    if (!privacyChecked) {
      privacyChecked = (async () => {
        let access: string | undefined
        try {
          access = (await container.getProperties()).blobPublicAccess
        } catch (err) {
          throw toStorageError('check container', err)
        }
        if (access) {
          throw new BlobStorageError('check container', undefined, 'ContainerAllowsPublicAccess')
        }
      })().catch((err) => {
        privacyChecked = null
        throw err
      })
    }
    await privacyChecked
    return container
  }

  return {
    async putObject(key, body, contentType) {
      const canonical = canonicalStoredKey(key)
      if (!Buffer.isBuffer(body) || body.byteLength === 0) {
        throw new BlobStorageError('upload', undefined, 'EmptyBody')
      }
      if (body.byteLength > MAX_BLOB_BYTES) {
        throw new BlobStorageError('upload', undefined, 'TooLarge')
      }
      if (!allowedContentTypesFor(canonical).has(contentType)) {
        throw new BlobStorageError('upload', undefined, 'ContentTypeNotAllowed')
      }
      const container = await privateContainer()
      try {
        await container.getBlockBlobClient(canonical).uploadData(body, {
          blobHTTPHeaders: {
            blobContentType: contentType,
            // A signed URL opened in a browser downloads rather than renders,
            // so a mislabelled object can never execute as a page.
            blobContentDisposition: 'attachment',
          },
          // Never overwrite. Each key carries a fresh sermon or resource id,
          // so an existing object means something is wrong, not a retry.
          conditions: { ifNoneMatch: '*' },
          // One request: 25 MB is well under the single-shot limit, and a
          // single Put Blob is what the conditional applies to atomically.
          maxSingleShotSize: MAX_BLOB_BYTES,
        })
      } catch (err) {
        throw toStorageError('upload', err)
      }
    },

    async getObject(key) {
      const canonical = canonicalStoredKey(key)
      const container = await privateContainer()
      try {
        const res = await container.getBlobClient(canonical).download(0)
        const stream = res.readableStreamBody as
          | (NodeJS.ReadableStream & { destroy?: (e?: Error) => void })
          | undefined
        // A stream left unread keeps retrying in the background and later
        // emits 'error' with no listener, which takes the whole process down.
        // So every early exit discards it, with a listener attached first.
        const discard = () => {
          if (!stream) return
          stream.on('error', () => undefined)
          stream.destroy?.()
        }
        if (typeof res.contentLength === 'number' && res.contentLength > MAX_BLOB_BYTES) {
          discard()
          throw new BlobStorageError('download', undefined, 'TooLarge')
        }
        if (!stream) throw new BlobStorageError('download', undefined, 'NoBody')
        const parts: Buffer[] = []
        let total = 0
        for await (const chunk of stream) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as unknown as Uint8Array)
          total += buf.byteLength
          // Enforced while reading, not only from the header, so an object
          // larger than advertised cannot exhaust memory.
          if (total > MAX_BLOB_BYTES) {
            discard()
            throw new BlobStorageError('download', undefined, 'TooLarge')
          }
          parts.push(buf)
        }
        return Buffer.concat(parts)
      } catch (err) {
        throw toStorageError('download', err)
      }
    },

    async deleteObject(key) {
      const canonical = canonicalStoredKey(key)
      const container = await privateContainer()
      try {
        // Snapshots go too: a takedown that left a snapshot behind would not
        // be the removal that was promised.
        await container.getBlobClient(canonical).deleteIfExists({ deleteSnapshots: 'include' })
      } catch (err) {
        throw toStorageError('delete', err)
      }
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
      const container = await privateContainer()
      const { service: svc, sharedKey } = await service()
      const t = now()
      const startsOn = new Date(t - SAS_CLOCK_SKEW_MS)
      const expiresOn = new Date(t + ttl * 1000)
      const values = {
        containerName: config.containerName,
        blobName: canonical,
        // Read only. No list, write, delete or tag permission.
        permissions: BlobSASPermissions.parse('r'),
        protocol: SASProtocol.Https,
        startsOn,
        expiresOn,
        contentDisposition: 'attachment',
      }
      try {
        const sas = sharedKey
          ? generateBlobSASQueryParameters(values, sharedKey)
          : generateBlobSASQueryParameters(
              values,
              (await svc.getUserDelegationKey(startsOn, expiresOn)),
              config.accountName
            )
        return `${container.getBlobClient(canonical).url}?${sas.toString()}`
      } catch (err) {
        throw toStorageError('sign', err)
      }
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
  // Rebuilt when the configuration changes (a rotated key), reused otherwise
  // so a token credential's cache survives between calls.
  const signature = JSON.stringify(config)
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
export const azureBlob: BlobPort = { putObject, getObject, deleteObject }
