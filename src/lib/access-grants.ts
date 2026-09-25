import crypto from 'crypto'
import bcrypt from 'bcryptjs'

/**
 * Per-viewer access to the gated pages: the confidential roadmap and the
 * investor milestones record.
 *
 * bcrypt rather than argon2id: bcrypt is already a dependency here, and adding
 * a native module for one call site is not worth the build burden. Cost 12.
 */
const BCRYPT_ROUNDS = 12

/**
 * 20 characters from a 32-glyph alphabet -- about 100 bits.
 *
 * O/0 and I/1/L are omitted: these get dictated over the phone and copied off
 * screenshots, and a password nobody can read accurately is a support ticket.
 */
export function generatePassword(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  const bytes = crypto.randomBytes(20)
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS)
}

export function grantIsUsable(
  grant: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date = new Date()
): boolean {
  if (grant.revokedAt) return false
  if (grant.expiresAt && grant.expiresAt <= now) return false
  return true
}

/**
 * `<grantId>.<hmac>`.
 *
 * The cookie carries only the id, never an access decision. Every request
 * re-reads the grant row, so revoking a grant takes effect on the next page
 * load rather than whenever a self-describing token happens to expire.
 */
export function signGrantCookie(grantId: string, secret: string): string {
  const mac = crypto.createHmac('sha256', secret).update(grantId).digest('hex')
  return `${grantId}.${mac}`
}

export function verifyGrantCookie(value: string, secret: string): string | null {
  // lastIndexOf, not indexOf: a uuid contains no dots today, but splitting on
  // the first one would silently truncate any id that ever does.
  const index = value.lastIndexOf('.')
  if (index <= 0) return null

  const grantId = value.slice(0, index)
  const mac = value.slice(index + 1)
  if (!/^[0-9a-f]+$/.test(mac)) return null

  const expected = crypto.createHmac('sha256', secret).update(grantId).digest('hex')
  const given = Buffer.from(mac, 'hex')
  const want = Buffer.from(expected, 'hex')

  // Length check first: timingSafeEqual throws on a mismatch, and a thrown
  // error here would be a 500 rather than a rejected cookie.
  if (given.length !== want.length) return null
  if (!crypto.timingSafeEqual(given, want)) return null

  return grantId
}

export type AccessScope = 'ROADMAP' | 'MILESTONES'

/**
 * A cookie per scope, so opening one page never implies the other.
 *
 * Paths differ deliberately. /roadmap is only ever served from the main host,
 * so its cookie is scoped tightly to that path. Milestones is reachable both
 * as chatrestore.<host>/milestones and as <host>/ai/milestones -- middleware
 * rewrites the first into the second -- and the browser scopes a cookie by the
 * path *it* requested, so a narrow path would silently fail on one of the two.
 * The value is HMAC-signed and re-checked against the row on every request, so
 * the wider path costs nothing but extra cookie traffic.
 */
export const SCOPE_COOKIES: Record<AccessScope, { name: string; path: string }> = {
  ROADMAP: { name: 'myvow_roadmap', path: '/roadmap' },
  MILESTONES: { name: 'myvow_milestones', path: '/' },
}

/** @deprecated use SCOPE_COOKIES.ROADMAP.name */
export const ROADMAP_COOKIE = 'myvow_roadmap'

/** Whether a grant opens the page being asked for. */
export function grantCoversScope(
  grant: { scopes: string[] },
  scope: AccessScope
): boolean {
  return grant.scopes.includes(scope)
}

function roadmapSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('NEXTAUTH_SECRET is not set; roadmap access cannot be signed.')
  return secret
}

/**
 * Verified grant id, or null.
 *
 * Says nothing about whether the grant is still usable -- the caller must
 * re-read the row, which is what makes revocation immediate.
 */
export function activeGrantIdFromCookie(cookieValue: string | undefined): string | null {
  if (!cookieValue) return null
  return verifyGrantCookie(cookieValue, roadmapSecret())
}

export function issueRoadmapCookie(grantId: string): string {
  return signGrantCookie(grantId, roadmapSecret())
}

export interface GrantView {
  id: string
  label: string
  scopes: string[]
  createdAt: Date
  expiresAt: Date | null
  revoked: boolean
  lastViewedAt: Date | null
  viewCount: number
}

/**
 * Field allowlist for anything leaving the server.
 *
 * Written as a construction rather than a deletion: passwordHash is never
 * copied, so it cannot be leaked by someone adding a field to the model later.
 */
export function serialiseGrant(grant: {
  id: string
  label: string
  scopes: string[]
  createdAt: Date
  expiresAt: Date | null
  revokedAt: Date | null
  lastViewedAt: Date | null
  viewCount: number
}): GrantView {
  return {
    id: grant.id,
    label: grant.label,
    scopes: grant.scopes,
    createdAt: grant.createdAt,
    expiresAt: grant.expiresAt,
    revoked: grant.revokedAt !== null,
    lastViewedAt: grant.lastViewedAt,
    viewCount: grant.viewCount,
  }
}
