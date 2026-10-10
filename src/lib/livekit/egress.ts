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
 *
 * These credentials are handed to the LiveKit egress worker (they leave the
 * app server), so prefer a write-scoped, egress-only key when one is provided:
 * set EGRESS_S3_ACCESS_KEY_ID + EGRESS_S3_SECRET_ACCESS_KEY (least privilege --
 * ideally PutObject-only on the bucket). When those are unset we fall back to
 * the general object-store credentials, so existing deployments keep working.
 */
export function egressS3Upload(): S3Upload {
  const cfg = objectStoreConfigFromEnv()
  const egressKey = process.env.EGRESS_S3_ACCESS_KEY_ID?.trim()
  const egressSecret = process.env.EGRESS_S3_SECRET_ACCESS_KEY?.trim()
  const useScoped = Boolean(egressKey && egressSecret)
  return new S3Upload({
    accessKey: useScoped ? egressKey! : cfg.accessKeyId,
    secret: useScoped ? egressSecret! : cfg.secretAccessKey,
    bucket: cfg.bucket,
    region: cfg.region,
    endpoint: cfg.endpoint ?? '',
    forcePathStyle: cfg.forcePathStyle,
  })
}

export function egressClient(): EgressClient {
  return new EgressClient(process.env.LIVEKIT_URL!, process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!)
}
