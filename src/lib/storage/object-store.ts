/**
 * The app's object store for user and course media: any S3-compatible
 * service (AWS S3, Supabase Storage's S3 endpoint, Cloudflare R2, MinIO).
 *
 * Browsers never send file bytes through the Next.js server. The flow is:
 *   1. the app records a PENDING MediaObject and hands the browser a
 *      short-lived presigned PUT, bound to the exact content type and length;
 *   2. the browser uploads straight to storage;
 *   3. the app HEADs the object to confirm the type and size really match,
 *      then marks it READY;
 *   4. reads go through /api/media/objects/[id], which checks access and
 *      redirects to a short-lived presigned GET.
 *
 * Configuration is read lazily from env, never at import, and a missing
 * variable fails the call by name. No credential or signed URL is ever
 * logged; errors thrown from here carry only the operation and status.
 *
 *   OBJECT_STORE_BUCKET             required
 *   OBJECT_STORE_REGION             required (use "auto" for R2)
 *   OBJECT_STORE_ACCESS_KEY_ID      required
 *   OBJECT_STORE_SECRET_ACCESS_KEY  required
 *   OBJECT_STORE_ENDPOINT           optional, for non-AWS providers
 *   OBJECT_STORE_FORCE_PATH_STYLE   optional, "true" for MinIO/Supabase
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export type ObjectStoreConfig = {
  bucket: string
  region: string
  accessKeyId: string
  secretAccessKey: string
  endpoint?: string
  forcePathStyle: boolean
}

export class ObjectStoreError extends Error {
  readonly operation: string
  readonly statusCode?: number
  constructor(operation: string, statusCode?: number) {
    super(`Object storage ${operation} failed${statusCode ? ` (HTTP ${statusCode})` : ''}.`)
    this.name = 'ObjectStoreError'
    this.operation = operation
    this.statusCode = statusCode
  }
}

export class ObjectStoreNotConfiguredError extends Error {
  constructor(missing: string[]) {
    super(`Object storage is not configured: set ${missing.join(', ')}.`)
    this.name = 'ObjectStoreNotConfiguredError'
  }
}

const BUCKET_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

export function objectStoreConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ObjectStoreConfig {
  const missing: string[] = []
  const bucket = env.OBJECT_STORE_BUCKET?.trim() ?? ''
  const region = env.OBJECT_STORE_REGION?.trim() ?? ''
  const accessKeyId = env.OBJECT_STORE_ACCESS_KEY_ID?.trim() ?? ''
  const secretAccessKey = env.OBJECT_STORE_SECRET_ACCESS_KEY?.trim() ?? ''
  if (!BUCKET_RE.test(bucket)) missing.push('OBJECT_STORE_BUCKET')
  if (!region) missing.push('OBJECT_STORE_REGION')
  if (!accessKeyId) missing.push('OBJECT_STORE_ACCESS_KEY_ID')
  if (!secretAccessKey) missing.push('OBJECT_STORE_SECRET_ACCESS_KEY')
  const endpoint = env.OBJECT_STORE_ENDPOINT?.trim() || undefined
  if (endpoint && !/^https:\/\//.test(endpoint)) missing.push('OBJECT_STORE_ENDPOINT (must be https)')
  if (missing.length > 0) throw new ObjectStoreNotConfiguredError(missing)
  return {
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
    endpoint,
    forcePathStyle: env.OBJECT_STORE_FORCE_PATH_STYLE === 'true',
  }
}

export function objectStoreConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    objectStoreConfigFromEnv(env)
    return true
  } catch {
    return false
  }
}

/** Signed URLs live briefly: long enough to start an upload or a stream. */
export const PUT_URL_SECONDS = 10 * 60
export const GET_URL_SECONDS = 5 * 60

export interface ObjectStore {
  presignPut(input: { key: string; contentType: string; contentLength: number }): Promise<string>
  presignGet(input: { key: string; downloadName?: string; expiresInSeconds?: number }): Promise<string>
  head(key: string): Promise<{ contentType: string | null; contentLength: number } | null>
  getBytes(key: string): Promise<Uint8Array>
  /** Server-side upload of bytes the server itself produced (never user-supplied URLs). */
  putBytes(input: { key: string; contentType: string; bytes: Uint8Array }): Promise<void>
  delete(key: string): Promise<void>
}

function statusOf(err: unknown): number | undefined {
  const meta = (err as { $metadata?: { httpStatusCode?: unknown } })?.$metadata
  return typeof meta?.httpStatusCode === 'number' ? meta.httpStatusCode : undefined
}

export function createObjectStore(config: ObjectStoreConfig, client?: S3Client): ObjectStore {
  const s3 =
    client ??
    new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    })

  return {
    async presignPut({ key, contentType, contentLength }) {
      try {
        // ContentLength and ContentType become signed headers: the browser
        // must send exactly these or storage rejects the upload.
        return await getSignedUrl(
          s3,
          new PutObjectCommand({
            Bucket: config.bucket,
            Key: key,
            ContentType: contentType,
            ContentLength: contentLength,
          }),
          { expiresIn: PUT_URL_SECONDS, signableHeaders: new Set(['content-type', 'content-length']) }
        )
      } catch (err) {
        throw new ObjectStoreError('presign upload', statusOf(err))
      }
    },

    async presignGet({ key, downloadName, expiresInSeconds }) {
      const expiresIn = Math.min(Math.max(expiresInSeconds ?? GET_URL_SECONDS, 30), 15 * 60)
      try {
        return await getSignedUrl(
          s3,
          new GetObjectCommand({
            Bucket: config.bucket,
            Key: key,
            ...(downloadName
              ? { ResponseContentDisposition: `attachment; filename="${downloadName.replace(/[^A-Za-z0-9._-]/g, '_')}"` }
              : {}),
          }),
          { expiresIn }
        )
      } catch (err) {
        throw new ObjectStoreError('presign download', statusOf(err))
      }
    },

    async head(key) {
      try {
        const res = await s3.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }))
        return { contentType: res.ContentType ?? null, contentLength: Number(res.ContentLength ?? 0) }
      } catch (err) {
        const status = statusOf(err)
        if (status === 404) return null
        throw new ObjectStoreError('head', status)
      }
    },

    async getBytes(key) {
      try {
        const res = await s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }))
        if (!res.Body) throw new ObjectStoreError('read')
        return await res.Body.transformToByteArray()
      } catch (err) {
        if (err instanceof ObjectStoreError) throw err
        throw new ObjectStoreError('read', statusOf(err))
      }
    },

    async putBytes({ key, contentType, bytes }) {
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket: config.bucket,
            Key: key,
            ContentType: contentType,
            ContentLength: bytes.byteLength,
            Body: bytes,
          })
        )
      } catch (err) {
        throw new ObjectStoreError('upload', statusOf(err))
      }
    },

    async delete(key) {
      try {
        await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }))
      } catch (err) {
        throw new ObjectStoreError('delete', statusOf(err))
      }
    },
  }
}

let singleton: ObjectStore | null = null

/** The configured store. Throws ObjectStoreNotConfiguredError when env is missing. */
export function objectStore(): ObjectStore {
  if (!singleton) singleton = createObjectStore(objectStoreConfigFromEnv())
  return singleton
}

/** Test seam. */
export function __setObjectStoreForTests(store: ObjectStore | null): void {
  singleton = store
}
