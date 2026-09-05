/**
 * Absolute URLs for the main site.
 *
 * The product subdomains (coach.<host>, chatrestore.<host>) cannot reach main-site
 * pages with a relative href — their middleware rewrites unknown paths into
 * their own tree — so those links have to be absolute.
 *
 * NEXT_PUBLIC_APP_URL is the documented variable. NEXT_PUBLIC_MAIN_URL is
 * still honoured because earlier code reached for it, but it is not in
 * .env.example and was falling back to the wrong port.
 */

const DEV_MAIN_SITE = 'http://localhost:3000'

/** Origin of the main site, without a trailing slash. */
export function mainSiteUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_MAIN_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    DEV_MAIN_SITE
  return configured.replace(/\/+$/, '')
}

/** An absolute main-site URL for a path, e.g. mainSiteHref('/#pricing'). */
export function mainSiteHref(path: string): string {
  return `${mainSiteUrl()}${path.startsWith('/') ? path : `/${path}`}`
}
