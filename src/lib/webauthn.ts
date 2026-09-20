/**
 * WebAuthn relying-party settings.
 *
 * These have to be resolved per request, not once at boot, because the app is
 * served on more than one host: the main site, coach.<host> and
 * chatrestore.<host>. A browser rejects any ceremony whose RP ID is not the
 * effective domain of the page or a registrable domain suffix of it, so a
 * single hardcoded value cannot serve every host.
 *
 * WEBAUTHN_RP_ID / WEBAUTHN_ORIGIN still override everything, for deployments
 * that need to pin them.
 *
 * ---------------------------------------------------------------------------
 * MOVING THE SITE TO A DIFFERENT DOMAIN INVALIDATES EVERY PASSKEY.
 * ---------------------------------------------------------------------------
 * A credential is bound by the browser to the RP ID it was created under, and
 * the RP ID here is the registrable domain. A passkey enrolled on one domain
 * cannot be asserted on another: the browser will not offer it, and there is
 * no migration, no re-signing and no server-side fix. Passkeys are the only
 * way into MyVow, so on the day the domain changes every account that has
 * already enrolled one is locked out until its holder enrols again.
 *
 * Before any domain move, an operator must have a re-enrolment path in place
 * and must tell existing holders in advance. Nothing is live at the time of
 * writing, so the cost of the myvow.app -> myvow.online move is zero; that is
 * a fact about today, not a property of the change.
 */

const DEV_ORIGIN = 'http://localhost:3000'

export const RP_NAME = process.env.WEBAUTHN_RP_NAME ?? 'MyVow'

/** The configured site origin — the fallback when there is no request host. */
function configuredOrigin(): string {
  return process.env.WEBAUTHN_ORIGIN ?? process.env.NEXT_PUBLIC_SITE_URL ?? DEV_ORIGIN
}

/** Hostname of the configured origin, e.g. `myvow.online` or `localhost`. */
function configuredHostname(): string {
  try {
    return new URL(configuredOrigin()).hostname
  } catch {
    return 'localhost'
  }
}

/** Strip the port and normalise. `chatrestore.localhost:3000` → `chatrestore.localhost` */
function hostnameOf(host: string | null | undefined): string | null {
  if (!host) return null
  const name = host.split(':')[0]?.trim().toLowerCase()
  return name || null
}

/**
 * Only hosts under the configured site domain may act as a relying party.
 * Without this the Host header — which a client controls — would decide the
 * RP ID and the expected origin.
 */
function isAllowedHost(hostname: string): boolean {
  const base = configuredHostname()
  return hostname === base || hostname.endsWith(`.${base}`)
}

/**
 * The RP ID a ceremony on `host` must use.
 *
 * On a real domain this is the registrable base (`myvow.online`), which is a
 * valid RP ID for every subdomain — so one passkey works across the main site,
 * the coach subdomain and the AI subdomain.
 *
 * `localhost` is the exception: browsers do not accept `localhost` as the RP
 * ID for `chatrestore.localhost`, which surfaces as "The RP ID \"localhost\" is
 * invalid for this domain". There the RP ID has to be the full host, which
 * means passkeys enrolled in development are scoped per subdomain.
 */
export function getRpId(host?: string | null): string {
  if (process.env.WEBAUTHN_RP_ID) return process.env.WEBAUTHN_RP_ID

  const base = configuredHostname()
  const hostname = hostnameOf(host)

  if (!hostname || !isAllowedHost(hostname)) return base
  return base === 'localhost' ? hostname : base
}

/** The origin a ceremony on `host` must be verified against. */
export function getOrigin(host?: string | null, protocol?: string | null): string {
  if (process.env.WEBAUTHN_ORIGIN) return process.env.WEBAUTHN_ORIGIN

  const hostname = hostnameOf(host)
  if (!hostname || !isAllowedHost(hostname)) return configuredOrigin()

  // Keep the port: the browser reports `http://chatrestore.localhost:3000`.
  const scheme =
    protocol?.replace(':', '') ??
    (hostname === 'localhost' || hostname.endsWith('.localhost') ? 'http' : 'https')
  return `${scheme}://${host}`
}

/** Pull the host and forwarded protocol off an incoming request. */
export function rpContext(request: Request): { host: string | null; protocol: string | null } {
  return {
    host: request.headers.get('x-forwarded-host') ?? request.headers.get('host'),
    protocol: request.headers.get('x-forwarded-proto'),
  }
}
