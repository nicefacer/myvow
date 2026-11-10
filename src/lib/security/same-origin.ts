/**
 * The cross-site-request check for state-changing requests.
 *
 * The session credential is a cookie (src/lib/auth.ts), and a cookie is sent
 * by the browser on every request to this origin -- including one another
 * site caused. So "the caller holds a valid session" is not the same claim as
 * "the caller meant to send this request", and for a POST that moves money it
 * is the second claim that matters. Nothing in this app asserted it: the only
 * thing standing between a member's cookie and a form on someone else's page
 * was NextAuth's DEFAULT SameSite=Lax, never written down here, never tested,
 * and one `cookies:` override away from being gone without a word.
 *
 * This is the second line. `Origin` is set by the browser itself on every
 * unsafe-method request and cannot be forged or suppressed by page script --
 * it is a forbidden header name, so `fetch` and `XMLHttpRequest` may not
 * change it and no HTML form can set it. If it is present and names a host
 * that is not the one being asked, the request came from somewhere else and
 * is refused before any handler reads it.
 *
 * What this does NOT do, deliberately:
 *
 * - It does not require the header. Non-browser callers (curl in a runbook,
 *   a deploy script, a future mobile client) send no Origin at all, and
 *   refusing those would break the operational paths in deploy/ while adding
 *   nothing: the attack this exists to stop is one a browser carries out on a
 *   member's behalf, and a browser always sends the header. A missing Origin
 *   is therefore passed through to the handler's own credential check, which
 *   is where a request with no session was always going to be refused.
 *
 * - It does not stand in for the per-handler gate. Every endpoint still
 *   resolves its own caller; this only answers "did a different site cause
 *   this". Both layers, neither alone.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** Methods that cannot change state, so a cross-site one is not an attack. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Namespaces whose callers are machines, not browsers, and are expected to be
 * cross-origin.
 *
 * Each one authenticates with a credential the browser does not hold and
 * cannot be made to send, so CSRF does not apply to any of them:
 *
 *   /api/webhooks  Stripe, LiveKit and the Azure function. Stripe's signature
 *                  (constructEvent) and the HMAC in
 *                  src/lib/webhooks/signed-request.ts are the credential.
 *   /api/cron      The CRON_SECRET bearer token, compared in constant time
 *                  (isCronAuthorized in src/lib/course-builder/http.ts).
 *   /api/scim      A church's provisioning bearer token (guardScim). The
 *                  identity provider POSTs and PATCHes from its own origin.
 *   /api/auth      NextAuth's own routes, which already carry a double-submit
 *                  CSRF token of their own (the next-auth.csrf-token cookie,
 *                  checked on every POST it serves). Listing it here is a
 *                  statement that the protection is NextAuth's, not an
 *                  exemption from having any -- and it keeps an OAuth
 *                  provider's form_post callback working.
 *
 * A namespace belongs here only when its credential is NOT the session
 * cookie. Adding one that uses the cookie would hand back exactly the hole
 * this module closes.
 */
const MACHINE_PREFIXES = ['/api/webhooks', '/api/cron', '/api/scim', '/api/auth']

export function isMachineNamespace(pathname: string): boolean {
  return MACHINE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/**
 * The host this request was actually addressed to.
 *
 * `x-forwarded-host` is what a reverse proxy sets when it rewrites Host, and
 * the deployment in deploy/ runs behind one. Both spellings are accepted
 * because either can legitimately be the real name depending on the hop, and
 * accepting both costs nothing here: these are forbidden header names too, so
 * a page cannot set either of them to make a mismatch look like a match.
 */
function addressedHosts(headers: Headers): string[] {
  return [headers.get('x-forwarded-host'), headers.get('host')]
    .flatMap((value) => (value ? value.split(',') : []))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
}

/**
 * Whether this state-changing request came from a page on this same origin.
 *
 * True for a safe method, for a machine namespace, and when no Origin was
 * sent -- see the note above on each. False only when the header is present
 * and names something else, which includes the literal `null` a sandboxed
 * iframe or a privacy-stripped redirect sends: that is not this host, so it
 * is refused, which is the safe direction.
 */
export function isSameOriginRequest(request: {
  method: string
  headers: Headers
  nextUrl?: { pathname: string }
}): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true

  const pathname = request.nextUrl?.pathname ?? ''
  if (pathname && isMachineNamespace(pathname)) return true

  const origin = request.headers.get('origin')
  if (!origin) return true

  let originHost: string
  try {
    originHost = new URL(origin).host.toLowerCase()
  } catch {
    // A header that is not a URL at all ("null", or anything malformed) is not
    // this host.
    return false
  }
  if (!originHost) return false

  return addressedHosts(request.headers).includes(originHost)
}
