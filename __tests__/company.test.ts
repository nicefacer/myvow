/**
 * Pins the company's legal identity.
 *
 * These are not style choices. A registered address, a complaints mailbox and
 * a phone number are things a reader acts on, and all three were previously
 * invented on the contact page and in the footer. Each value below is pinned
 * as a literal so that changing one in src/lib/company.ts is a deliberate act
 * with a failing test attached, not a quiet edit.
 *
 * The origin is resolved from NEXT_PUBLIC_SITE_URL at import time, and
 * next/jest loads .env, which sets it to http://localhost:3000. Those cases
 * re-import the module under a controlled environment rather than asserting
 * against whatever the developer's .env happens to say.
 */
import { COMPANY, companyUrl } from '@/lib/company'

/** Re-imports src/lib/company.ts with NEXT_PUBLIC_SITE_URL set to `value` (or unset). */
function companyWithSiteUrl(value: string | undefined): typeof COMPANY {
  const previous = process.env.NEXT_PUBLIC_SITE_URL
  if (value === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
  else process.env.NEXT_PUBLIC_SITE_URL = value

  let reloaded: typeof COMPANY
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    reloaded = require('@/lib/company').COMPANY
  })

  if (previous === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
  else process.env.NEXT_PUBLIC_SITE_URL = previous
  return reloaded!
}

describe('COMPANY identity', () => {
  it('states the registered name and entity type', () => {
    expect(COMPANY.legalName).toBe('MyVow Global Tech Corporation')
    expect(COMPANY.shortName).toBe('MyVow')
    expect(COMPANY.entityType).toBe('Delaware Public Benefit Corporation')
  })

  it('pins the registered address, field by field', () => {
    expect(COMPANY.address.line1).toBe('8 The Green')
    expect(COMPANY.address.line2).toBe('STE A')
    expect(COMPANY.address.city).toBe('Dover')
    expect(COMPANY.address.region).toBe('DE')
    expect(COMPANY.address.postalCode).toBe('19901')
    expect(COMPANY.address.country).toBe('US')
  })

  it('formats the address on one line and on two', () => {
    expect(COMPANY.address.formatted).toBe('8 The Green, STE A, Dover, DE 19901')
    expect(COMPANY.address.multiline).toBe('8 The Green, STE A\nDover, DE 19901')
  })

  it('pins the phone number in both forms', () => {
    expect(COMPANY.phone.e164).toBe('+15304471922')
    expect(COMPANY.phone.display).toBe('+1 530 447 1922')
  })

  it('pins the two mailboxes, on the domain the company owns', () => {
    expect(COMPANY.supportEmail).toBe('support@myvow.online')
    expect(COMPANY.privacyEmail).toBe('privacy@myvow.online')
  })

  it('carries no placeholder that a reader could act on', () => {
    const everything = JSON.stringify(COMPANY)
    expect(everything).not.toMatch(/555/)
    expect(everything).not.toMatch(/myvow\.app/)
    expect(everything).not.toMatch(/Ministry Lane|Faith City|Faith Street|Grace City/)
  })

  it('is frozen, including the nested address and phone', () => {
    expect(Object.isFrozen(COMPANY)).toBe(true)
    expect(Object.isFrozen(COMPANY.address)).toBe(true)
    expect(Object.isFrozen(COMPANY.phone)).toBe(true)
  })

  it('is plain ASCII, so a transliterating write cannot alter it', () => {
    for (const char of JSON.stringify(COMPANY)) {
      expect(char.codePointAt(0)).toBeLessThan(128)
    }
  })
})

describe('COMPANY.siteOrigin', () => {
  it('defaults to the canonical domain when NEXT_PUBLIC_SITE_URL is unset', () => {
    const company = companyWithSiteUrl(undefined)
    expect(company.siteOrigin).toBe('https://myvow.online')
    expect(company.siteHostname).toBe('myvow.online')
  })

  it('defaults when NEXT_PUBLIC_SITE_URL is blank', () => {
    expect(companyWithSiteUrl('   ').siteOrigin).toBe('https://myvow.online')
  })

  it('takes NEXT_PUBLIC_SITE_URL when it is set', () => {
    const company = companyWithSiteUrl('https://staging.myvow.online')
    expect(company.siteOrigin).toBe('https://staging.myvow.online')
    expect(company.siteHostname).toBe('staging.myvow.online')
  })

  it('normalises to an origin, dropping any path or trailing slash', () => {
    expect(companyWithSiteUrl('https://myvow.online/').siteOrigin).toBe('https://myvow.online')
    expect(companyWithSiteUrl('https://myvow.online/app?x=1').siteOrigin).toBe('https://myvow.online')
  })

  it('keeps the port in development', () => {
    const company = companyWithSiteUrl('http://localhost:3000')
    expect(company.siteOrigin).toBe('http://localhost:3000')
    expect(company.siteHostname).toBe('localhost')
  })

  it('falls back rather than throwing on an unparseable value', () => {
    expect(companyWithSiteUrl('not a url').siteOrigin).toBe('https://myvow.online')
  })
})

describe('companyUrl', () => {
  it('builds an absolute URL on the resolved origin', () => {
    expect(companyUrl('/privacy-notice')).toBe(`${COMPANY.siteOrigin}/privacy-notice`)
  })

  it('tolerates a path without a leading slash, and defaults to the root', () => {
    expect(companyUrl('npp')).toBe(`${COMPANY.siteOrigin}/npp`)
    expect(companyUrl()).toBe(`${COMPANY.siteOrigin}/`)
  })
})
