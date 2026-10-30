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

/** A bare `YYYY-MM-DD`, which is what `<input type="date">` submits. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Turns the expiry an admin typed into the instant access actually ends.
 *
 * `<input type="date">` on the Access Grants form submits a bare
 * `YYYY-MM-DD`, and `new Date('2026-10-30')` is midnight UTC -- the FIRST
 * instant of that day, not the last. Since `grantIsUsable` rejects
 * `expiresAt <= now`, a grant dated today was already expired when it was
 * minted, and the unlock page answered with the one message it gives a
 * stranger guessing: "That password is not valid." Picking tomorrow bought
 * less than a day. A grant was issued, handed over and bounced before anyone
 * worked out it was the date field and not the password.
 *
 * A date names a day, and the form's own table prints it as the day access
 * ends, so a date-only value resolves to that day's last millisecond. A full
 * ISO timestamp already names an instant and is passed through unchanged.
 *
 * UTC rather than the admin's zone, because the browser sends no zone with a
 * date and the server cannot infer one. The error is at most a few hours on
 * the generous side for anyone west of UTC, which is the right direction for
 * a field whose whole failure mode was expiring too early.
 *
 * Returns null for anything unparseable, so the caller can refuse it rather
 * than storing an Invalid Date.
 */
export function parseGrantExpiry(input: string): Date | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  if (DATE_ONLY.test(trimmed)) {
    const endOfDay = new Date(`${trimmed}T23:59:59.999Z`)
    if (Number.isNaN(endOfDay.getTime())) return null
    // A day that does not exist does not throw: V8 rolls it forward, so
    // 2026-02-31 parses happily as 3 March. Comparing the calendar date back
    // is what catches a typo, and a silently shifted expiry on a credential
    // is worse than a refused form.
    return endOfDay.toISOString().slice(0, 10) === trimmed ? endOfDay : null
  }

  // A full timestamp names an instant and is taken at its word. The same
  // rollover applies to it, but the round-trip check above cannot: an offset
  // like +05:00 legitimately moves the UTC date off the one in the string.
  // Only a direct API caller can reach this branch -- the form always sends a
  // bare date -- and it is answering for the instant it chose.
  const parsed = new Date(trimmed)
  return Number.isNaN(parsed.getTime()) ? null : parsed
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
