/**
 * The HTTPS origin browsers reach the object store at, for the Content
 * Security Policy. Kept apart from object-store.ts so the edge middleware can
 * import it without pulling in the AWS SDK.
 *
 * Derived from the same env the store uses, so the CSP can never drift from
 * where uploads and presigned reads actually go:
 *   - OBJECT_STORE_ENDPOINT set  -> that endpoint's origin, with the bucket as a
 *     subdomain unless OBJECT_STORE_FORCE_PATH_STYLE=true;
 *   - otherwise AWS S3            -> https://<bucket>.s3.<region>.amazonaws.com
 * Returns null when storage is not configured, so nothing is added.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function objectStoreOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  const bucket = env.OBJECT_STORE_BUCKET?.trim()
  const region = env.OBJECT_STORE_REGION?.trim()
  if (!bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) return null
  const endpoint = env.OBJECT_STORE_ENDPOINT?.trim()
  if (endpoint) {
    let url: URL
    try {
      url = new URL(endpoint)
    } catch {
      return null
    }
    if (url.protocol !== 'https:') return null
    return env.OBJECT_STORE_FORCE_PATH_STYLE === 'true' ? url.origin : `https://${bucket}.${url.host}`
  }
  if (!region || !/^[a-z0-9-]+$/.test(region)) return null
  return `https://${bucket}.s3.${region}.amazonaws.com`
}
