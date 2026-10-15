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

/**
 * Origin of the coach site (coach.<host>), where coach profiles live. The main
 * domain 404s /coach/* marketing paths, so links to a coach's public profile
 * must be absolute. NEXT_PUBLIC_COACH_URL overrides the derived origin.
 */
export function coachSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_COACH_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')
  const main = new URL(mainSiteUrl())
  const host = main.hostname.startsWith('www.') ? main.hostname.slice(4) : main.hostname
  return `${main.protocol}//coach.${host}${main.port ? `:${main.port}` : ''}`
}

/** An absolute coach-site URL, e.g. coachSiteHref('/meet-your-coach/jane-doe'). */
export function coachSiteHref(path: string): string {
  return `${coachSiteUrl()}${path.startsWith('/') ? path : `/${path}`}`
}

/**
 * Origin of the ChatRestore site (chatrestore.<host>). Derived from the main
 * site's origin the same way as the coach site, so a dev server on any port
 * links to itself. NEXT_PUBLIC_CHATRESTORE_URL overrides the derived origin.
 */
export function chatrestoreSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_CHATRESTORE_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')
  const main = new URL(mainSiteUrl())
  const host = main.hostname.startsWith('www.') ? main.hostname.slice(4) : main.hostname
  return `${main.protocol}//chatrestore.${host}${main.port ? `:${main.port}` : ''}`
}

/** An absolute ChatRestore-site URL, e.g. chatrestoreSiteHref('/app'). */
export function chatrestoreSiteHref(path: string): string {
  return `${chatrestoreSiteUrl()}${path.startsWith('/') ? path : `/${path}`}`
}
