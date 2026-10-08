import { EgressClient, S3Upload } from 'livekit-server-sdk'
import { isLiveKitConfigured } from '@/lib/livekit/livekit'
import { objectStoreConfigFromEnv, objectStoreConfigured } from '@/lib/storage/object-store'

/**
 * Shared LiveKit egress helpers (extracted from the Slice 18c testimonial
 * egress so Slice 16b prayer-circle recording can reuse them). Recording is
 * graceful-disabled: it needs BOTH LiveKit and the object store, and when
 * either is missing the live session simply runs unrecorded.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function isEgressConfigured(): boolean {
  return isLiveKitConfigured() && objectStoreConfigured()
}

/**
 * The egress S3 destination, built from the object-store env. S3Upload names
 * its credentials accessKey/secret (not accessKeyId/secretAccessKey). Throws
 * ObjectStoreNotConfiguredError when the object store is not configured, so
 * callers must gate on isEgressConfigured().
 */
export function egressS3Upload(): S3Upload {
  const cfg = objectStoreConfigFromEnv()
  return new S3Upload({
    accessKey: cfg.accessKeyId,
    secret: cfg.secretAccessKey,
    bucket: cfg.bucket,
    region: cfg.region,
    endpoint: cfg.endpoint ?? '',
    forcePathStyle: cfg.forcePathStyle,
  })
}

export function egressClient(): EgressClient {
  return new EgressClient(process.env.LIVEKIT_URL!, process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!)
}
