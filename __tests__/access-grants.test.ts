import bcrypt from 'bcryptjs'
import {
  grantCoversScope,
  SCOPE_COOKIES,
  generatePassword,
  hashPassword,
  grantIsUsable,
  parseGrantExpiry,
  signGrantCookie,
  verifyGrantCookie,
  serialiseGrant,
  ROADMAP_COOKIE,
  activeGrantIdFromCookie,
} from '@/lib/access-grants'

const SECRET = 'test-secret-value'

describe('generatePassword', () => {
  it('is long enough to resist guessing', () => {
    expect(generatePassword().length).toBeGreaterThanOrEqual(16)
  })

  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 50 }, generatePassword))
    expect(seen.size).toBe(50)
  })

  // Ambiguous glyphs get misread when a password is dictated over the phone
  // or copied off a screenshot.
  it('avoids visually ambiguous characters', () => {
    const joined = Array.from({ length: 20 }, generatePassword).join('')
    expect(joined).not.toMatch(/[O0I1L]/)
  })
})

describe('hashPassword', () => {
  it('produces a verifiable bcrypt hash', async () => {
    const plain = generatePassword()
    expect(await bcrypt.compare(plain, await hashPassword(plain))).toBe(true)
  })

  it('never returns the plaintext', async () => {
    const plain = generatePassword()
    expect(await hashPassword(plain)).not.toContain(plain)
  })

  it('rejects a different password', async () => {
    const hash = await hashPassword(generatePassword())
    expect(await bcrypt.compare(generatePassword(), hash)).toBe(false)
  })
})

describe('grantIsUsable', () => {
  const now = new Date('2026-09-04T00:00:00Z')

  it('accepts a live grant with no expiry', () => {
    expect(grantIsUsable({ revokedAt: null, expiresAt: null }, now)).toBe(true)
  })

  it('rejects a revoked grant', () => {
    expect(grantIsUsable({ revokedAt: new Date('2026-01-01'), expiresAt: null }, now)).toBe(false)
  })

  it('rejects an expired grant', () => {
    expect(grantIsUsable({ revokedAt: null, expiresAt: new Date('2026-08-01') }, now)).toBe(false)
  })

  it('accepts a grant expiring in the future', () => {
    expect(grantIsUsable({ revokedAt: null, expiresAt: new Date('2026-12-01') }, now)).toBe(true)
  })

  it('rejects a grant expiring exactly now', () => {
    expect(grantIsUsable({ revokedAt: null, expiresAt: now }, now)).toBe(false)
  })

  it('rejects a revoked grant even if it has not expired', () => {
    expect(
      grantIsUsable({ revokedAt: new Date('2026-01-01'), expiresAt: new Date('2027-01-01') }, now)
    ).toBe(false)
  })
})

describe('grant cookie', () => {
  it('round-trips a grant id', () => {
    expect(verifyGrantCookie(signGrantCookie('grant-1', SECRET), SECRET)).toBe('grant-1')
  })

  it('rejects a tampered payload', () => {
    const signed = signGrantCookie('grant-1', SECRET)
    expect(verifyGrantCookie(signed.replace('grant-1', 'grant-2'), SECRET)).toBeNull()
  })

  it('rejects a signature made with another secret', () => {
    expect(verifyGrantCookie(signGrantCookie('grant-1', 'other'), SECRET)).toBeNull()
  })

  it('rejects malformed input rather than throwing', () => {
    expect(verifyGrantCookie('garbage', SECRET)).toBeNull()
    expect(verifyGrantCookie('', SECRET)).toBeNull()
    expect(verifyGrantCookie('.', SECRET)).toBeNull()
    expect(verifyGrantCookie('a.', SECRET)).toBeNull()
  })

  // timingSafeEqual throws on a length mismatch, so a short forged signature
  // must be rejected before it reaches the comparison.
  it('rejects a signature of the wrong length without throwing', () => {
    expect(() => verifyGrantCookie('grant-1.abc', SECRET)).not.toThrow()
    expect(verifyGrantCookie('grant-1.abc', SECRET)).toBeNull()
  })

  it('handles a grant id containing a dot', () => {
    const signed = signGrantCookie('grant.with.dots', SECRET)
    expect(verifyGrantCookie(signed, SECRET)).toBe('grant.with.dots')
  })
})

describe('activeGrantIdFromCookie', () => {
  const OLD = process.env.NEXTAUTH_SECRET
  beforeAll(() => {
    process.env.NEXTAUTH_SECRET = 'unit-test-secret'
  })
  afterAll(() => {
    process.env.NEXTAUTH_SECRET = OLD
  })

  it('names the cookie', () => {
    expect(ROADMAP_COOKIE).toBe('myvow_roadmap')
  })

  it('returns the grant id from a valid cookie', () => {
    expect(activeGrantIdFromCookie(signGrantCookie('grant-7', 'unit-test-secret'))).toBe('grant-7')
  })

  it('returns null when the cookie is absent', () => {
    expect(activeGrantIdFromCookie(undefined)).toBeNull()
  })

  it('returns null for a forged cookie', () => {
    expect(activeGrantIdFromCookie('grant-7.deadbeef')).toBeNull()
  })
})

describe('serialiseGrant', () => {
  const grant = {
    id: 'g1',
    label: 'Investor A',
    scopes: ['ROADMAP', 'MILESTONES'],
    passwordHash: '$2a$12$abcdefghijklmnopqrstuv',
    createdAt: new Date('2026-09-01'),
    expiresAt: null,
    revokedAt: null,
    lastViewedAt: null,
    viewCount: 0,
  }

  it('never leaks the password hash', () => {
    expect(JSON.stringify(serialiseGrant(grant))).not.toContain('$2a$')
  })

  it('keeps the fields an admin needs', () => {
    const out = serialiseGrant(grant)
    expect(out.label).toBe('Investor A')
    expect(out.viewCount).toBe(0)
    expect(out.revoked).toBe(false)
  })

  it('carries the scopes so an admin can see what a password opens', () => {
    expect(serialiseGrant(grant).scopes).toEqual(['ROADMAP', 'MILESTONES'])
  })

  it('reports a revoked grant as revoked', () => {
    expect(serialiseGrant({ ...grant, revokedAt: new Date() }).revoked).toBe(true)
  })
})

describe('scopes', () => {
  it('lets a grant open the roadmap only', () => {
    const g = { scopes: ['ROADMAP'] }
    expect(grantCoversScope(g, 'ROADMAP')).toBe(true)
    expect(grantCoversScope(g, 'MILESTONES')).toBe(false)
  })

  it('lets a grant open milestones only', () => {
    const g = { scopes: ['MILESTONES'] }
    expect(grantCoversScope(g, 'MILESTONES')).toBe(true)
    expect(grantCoversScope(g, 'ROADMAP')).toBe(false)
  })

  it('lets one grant open both, so an investor carries one password', () => {
    const g = { scopes: ['ROADMAP', 'MILESTONES'] }
    expect(grantCoversScope(g, 'ROADMAP')).toBe(true)
    expect(grantCoversScope(g, 'MILESTONES')).toBe(true)
  })

  it('opens nothing when a grant carries no scopes', () => {
    const g = { scopes: [] as string[] }
    expect(grantCoversScope(g, 'ROADMAP')).toBe(false)
    expect(grantCoversScope(g, 'MILESTONES')).toBe(false)
  })
})

describe('scope cookies', () => {
  it('uses a distinct cookie per scope, so one page never implies the other', () => {
    expect(SCOPE_COOKIES.ROADMAP.name).not.toBe(SCOPE_COOKIES.MILESTONES.name)
  })

  it('scopes the roadmap cookie tightly to its only path', () => {
    expect(SCOPE_COOKIES.ROADMAP.path).toBe('/roadmap')
  })

  // Middleware rewrites myvowai.<host>/milestones to /ai/milestones, and the
  // browser scopes a cookie by the path it requested. A narrow path would work
  // on one host and silently fail on the other.
  it('gives milestones a path that works on both hosts', () => {
    expect(SCOPE_COOKIES.MILESTONES.path).toBe('/')
  })
})

describe('parseGrantExpiry', () => {
  // The regression this function exists for. The Access Grants form submits
  // a bare YYYY-MM-DD from <input type="date">, new Date() read it as
  // midnight UTC, and grantIsUsable rejects expiresAt <= now -- so a grant
  // dated today was expired about twenty hours before it was created. The
  // viewer got "That password is not valid", the same message a stranger
  // guessing gets, and the field that caused it was never suspected.
  it('gives a grant dated today the rest of that day', () => {
    const noon = new Date('2026-10-30T12:00:00Z')
    const expiresAt = parseGrantExpiry('2026-10-30')
    expect(expiresAt).not.toBeNull()
    expect(grantIsUsable({ revokedAt: null, expiresAt }, noon)).toBe(true)
  })

  it('resolves a date to the last millisecond of that day, not the first', () => {
    expect(parseGrantExpiry('2026-10-30')?.toISOString()).toBe('2026-10-30T23:59:59.999Z')
  })

  // The day named in the form is the last day of access, so access ends when
  // that day does and not a moment earlier.
  it('ends access when the named day ends', () => {
    const expiresAt = parseGrantExpiry('2026-10-30')
    expect(grantIsUsable({ revokedAt: null, expiresAt }, new Date('2026-10-30T23:59:59.000Z'))).toBe(true)
    expect(grantIsUsable({ revokedAt: null, expiresAt }, new Date('2026-10-31T00:00:00Z'))).toBe(false)
  })

  // A full timestamp already names an instant; widening it to a whole day
  // would hand out access nobody asked to give.
  it('passes a full ISO timestamp through untouched', () => {
    expect(parseGrantExpiry('2026-10-30T08:30:00.000Z')?.toISOString()).toBe(
      '2026-10-30T08:30:00.000Z'
    )
  })

  it('returns null rather than an Invalid Date', () => {
    expect(parseGrantExpiry('not a date')).toBeNull()
    expect(parseGrantExpiry('')).toBeNull()
    expect(parseGrantExpiry('   ')).toBeNull()
  })

  // Shaped like a date but not one. Storing 3 March for a typed 31 February
  // would be a silently wrong expiry rather than a refused form.
  it('rejects a date that does not exist', () => {
    expect(parseGrantExpiry('2026-02-31')).toBeNull()
  })
})
