/**
 * Who MyVow legally is, and how to reach it.
 *
 * One module, because the alternative is what this replaced: a registered
 * address invented on the contact page, a second invented address in the
 * footer, a `+1 (555) 123-4567` placeholder printed as a real phone number,
 * and `myvow.app` spread across nineteen call sites while the company owns
 * `myvow.online`. Every one of those is a statement a reader can act on, and
 * every one of them was wrong.
 *
 * Rules for this file:
 *
 * - Nothing here is a guess. Each value below was supplied by the company and
 *   is pinned by `__tests__/company.test.ts`, so an edit that quietly changes
 *   the registered address or the complaints mailbox fails the build rather
 *   than shipping.
 * - `siteOrigin` is the ONLY place the canonical origin is written down.
 *   Anything that needs the domain -- Open Graph metadata, the image
 *   allow-list in the CSP, absolute links -- derives it from here.
 * - Plain ASCII only. Non-ASCII characters are silently transliterated in this
 *   repository, and a transliterated address is a wrong address.
 *
 * What is deliberately NOT here: office hours, a support SLA, or any claim
 * about staffing. MyVow is a pre-launch MVP and nobody sits at a desk between
 * fixed hours. Surfaces that need to tell a visitor when to expect a reply
 * state a response target they can meet; they do not invent a front desk.
 */

/** Used when NEXT_PUBLIC_SITE_URL is unset or unparseable. The domain the company owns. */
const DEFAULT_SITE_ORIGIN = 'https://myvow.online'

/**
 * The canonical origin, without a trailing slash.
 *
 * NEXT_PUBLIC_SITE_URL wins so that a preview deployment, a staging host and
 * local development all describe themselves truthfully. It is read as a whole
 * member expression rather than destructured, because Next inlines
 * `process.env.NEXT_PUBLIC_*` textually at build time and a destructured read
 * is not inlined.
 *
 * An unparseable value falls back rather than throwing: a malformed
 * environment variable should not take down every page that renders a footer.
 */
function resolveSiteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (!configured) return DEFAULT_SITE_ORIGIN
  try {
    return new URL(configured).origin
  } catch {
    return DEFAULT_SITE_ORIGIN
  }
}

/** Hostname of the resolved origin, e.g. `myvow.online` or `localhost`. */
function resolveSiteHostname(origin: string): string {
  try {
    return new URL(origin).hostname
  } catch {
    return new URL(DEFAULT_SITE_ORIGIN).hostname
  }
}

const SITE_ORIGIN = resolveSiteOrigin()

export interface CompanyAddress {
  /** Street line, as it appears on the certificate of incorporation. */
  line1: string
  /** Suite line. Separate from line1 so structured markup can emit both. */
  line2: string
  city: string
  /** Two-letter state code. */
  region: string
  postalCode: string
  /** ISO 3166-1 alpha-2. */
  country: string
  /** Single-line form, for prose and for a page that has room for one line. */
  formatted: string
  /** Multi-line form. Built from the fields above, never typed out twice. */
  multiline: string
}

export interface CompanyPhone {
  /** E.164, for `tel:` links and for anything machine-readable. */
  e164: string
  /** Human form, for display. */
  display: string
}

export interface CompanyIdentity {
  /** Full registered name. */
  legalName: string
  /** What the product is called. */
  shortName: string
  /**
   * Entity type. A Delaware Public Benefit Corporation is mission-locked: the
   * board is required by statute to weigh the stated public benefit alongside
   * shareholder return. It is true of this company and may be stated.
   */
  entityType: string
  address: CompanyAddress
  phone: CompanyPhone
  /** General enquiries. */
  supportEmail: string
  /** Privacy complaints and breach reports. Named in the sealed NPP and BAA. */
  privacyEmail: string
  /** Canonical origin, no trailing slash. See resolveSiteOrigin. */
  siteOrigin: string
  /** Hostname of siteOrigin, for host allow-lists. */
  siteHostname: string
}

const ADDRESS_LINE_1 = '8 The Green'
const ADDRESS_LINE_2 = 'STE A'
const ADDRESS_CITY = 'Dover'
const ADDRESS_REGION = 'DE'
const ADDRESS_POSTAL_CODE = '19901'

export const COMPANY: Readonly<CompanyIdentity> = Object.freeze({
  legalName: 'MyVow Global Tech Corporation',
  shortName: 'MyVow',
  entityType: 'Delaware Public Benefit Corporation',
  address: Object.freeze({
    line1: ADDRESS_LINE_1,
    line2: ADDRESS_LINE_2,
    city: ADDRESS_CITY,
    region: ADDRESS_REGION,
    postalCode: ADDRESS_POSTAL_CODE,
    country: 'US',
    formatted: `${ADDRESS_LINE_1}, ${ADDRESS_LINE_2}, ${ADDRESS_CITY}, ${ADDRESS_REGION} ${ADDRESS_POSTAL_CODE}`,
    multiline: `${ADDRESS_LINE_1}, ${ADDRESS_LINE_2}\n${ADDRESS_CITY}, ${ADDRESS_REGION} ${ADDRESS_POSTAL_CODE}`,
  }),
  phone: Object.freeze({
    e164: '+15304471922',
    display: '+1 530 447 1922',
  }),
  supportEmail: 'support@myvow.online',
  privacyEmail: 'privacy@myvow.online',
  siteOrigin: SITE_ORIGIN,
  siteHostname: resolveSiteHostname(SITE_ORIGIN),
})

/** An absolute URL on the canonical origin. `companyUrl('/privacy-notice')`. */
export function companyUrl(path = '/'): string {
  return `${COMPANY.siteOrigin}${path.startsWith('/') ? path : `/${path}`}`
}
