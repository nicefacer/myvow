/**
 * Where the browser is allowed to load images from -- the CSP `img-src` list
 * -- and the check that a stored image URL is one of them.
 *
 * One source of truth for both sides: src/middleware.ts builds `img-src` from
 * imgSrcHostList(), and anything that lets a user SAVE an image address (the
 * coach storefront avatar/cover) validates with isLoadableImageUrl(). So what
 * a coach can save is exactly what a visitor's browser will show; an address
 * on any other host would be stored and then silently blocked.
 *
 * Edge-safe (imported by the middleware): no Node APIs, no Prisma, no AWS SDK.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { COMPANY } from '@/lib/company'
import { objectStoreOrigin } from '@/lib/storage/object-store-origin'

/**
 * Unsplash serves the blog and marketing imagery. It is a third party that
 * sees a visitor's IP and referring page, so it is allowed for images only.
 */
export const UNSPLASH_IMAGES = 'https://images.unsplash.com'

/**
 * MyVow's own subdomains, as a CSP wildcard (`https://*.myvow.online`).
 *
 * The registrable domain is taken as the last two labels. That is right for
 * `myvow.online` and any subdomain of it; it would be wrong under a multi-part
 * public suffix such as `.co.uk`, which MyVow does not use. A single-label
 * host -- `localhost` in development -- has no subdomains, so it gives null.
 */
export function ownSubdomainWildcard(siteHostname: string = COMPANY.siteHostname): string | null {
  const labels = siteHostname.split('.')
  if (labels.length < 2) return null
  return `https://*.${labels.slice(-2).join('.')}`
}

/** The external origins in `img-src`, after 'self' data: blob:. */
export function imgSrcHostList(env: NodeJS.ProcessEnv = process.env): string[] {
  const storage = objectStoreOrigin(env)
  return [ownSubdomainWildcard(), UNSPLASH_IMAGES, storage].filter((v): v is string => Boolean(v))
}

/** A MyVow media read path, e.g. `/api/media/objects/<uuid>`. */
export const MEDIA_OBJECT_PATH = /^\/api\/media\/objects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

/**
 * Would the browser load this image under our CSP? True for a same-origin
 * media path, or an absolute https URL whose origin is in imgSrcHostList (a
 * `https://*.domain` entry matches any subdomain of it, not the bare domain,
 * exactly as CSP does).
 */
export function isLoadableImageUrl(value: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (MEDIA_OBJECT_PATH.test(value)) return true
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false
  return imgSrcHostList(env).some((source) => {
    if (source.startsWith('https://*.')) {
      const suffix = source.slice('https://*'.length) // ".myvow.online"
      return url.hostname.endsWith(suffix) && url.hostname.length > suffix.length && !url.port
    }
    return url.origin === source
  })
}
