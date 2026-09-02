/**
 * Blob storage, wrapped.
 *
 * Contabo Object Storage speaks S3, but only path-style: virtual-host
 * addressing (bucket.endpoint) is not supported and fails at DNS resolution.
 * Hence forcePathStyle, defaulted on.
 *
 * Everything goes through this file so that swapping to Azure later is one
 * file's work, and so no route ever holds credentials.
 *
 * NOTE: none of this is verified against a real bucket. The repo has no
 * Contabo credentials, so key shaping and configuration detection are tested
 * and the network calls are not.
 */
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'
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
 * The church prefix comes first so a bucket policy could later restrict access
 * by prefix. The filename is sanitised because it arrives from an upload form:
 * without discarding the directory component, a crafted name could write
 * outside the church's own prefix.
 */
export function objectKeyFor(input: {
  churchId: string
  sermonId: string
  filename: string
}): string {
  // basename only -- discard any directory component an uploader supplied,
  // POSIX or Windows.
  const base = input.filename.split(/[/\\]/).pop() ?? ''
  const safe = base
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '_')
    // A leading dot would produce a hidden or relative-looking key.
    .replace(/^\.+/, '')
  if (!safe) throw new Error('Filename is empty after sanitising.')
  return `sermons/${input.churchId}/${input.sermonId}/${safe}`
}

/** What the pipeline needs from storage. Lets tests inject a fake. */
export interface BlobPort {
  putObject(key: string, body: Buffer, contentType: string): Promise<void>
  getObject(key: string): Promise<Buffer>
  deleteObject(key: string): Promise<void>
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  await client().send(
    new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType })
  )
}

export async function getObject(key: string): Promise<Buffer> {
  const res = await client().send(new GetObjectCommand({ Bucket: bucket(), Key: key }))
  const bytes = await res.Body?.transformToByteArray()
  if (!bytes) throw new Error(`Object ${key} returned no body.`)
  return Buffer.from(bytes)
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

/** The real implementation, bundled for injection. */
export const s3Blob: BlobPort = { putObject, getObject, deleteObject }
