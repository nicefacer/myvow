/**
 * Remembering a browser, so login is low-friction without being unlocked.
 *
 * A trusted device satisfies the LOGIN factor and nothing else. It never
 * satisfies the step-up that reopens counseling a panic or a safety lock
 * closed -- that is exactly why User's one verification timestamp was split in
 * two, because a device that could do both would mean fleeing a screen cost
 * the member nothing on the browser she fled it on.
 *
 * Only the hash of the cookie token is stored, so a database reader cannot
 * mint a cookie. The token rotates on every use, so a cookie copied off a
 * machine stops working the next time the real browser calls in.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { createHash, randomBytes } from 'crypto'
import { prisma } from '@/lib/prisma'

/** The cookie's name. Prefixed so it is obviously ours in a browser's list. */
export const TRUSTED_DEVICE_COOKIE = 'myvow_device'

const DEFAULT_TRUST_DAYS = 30

/**
 * The longest window accepted. Beyond this the expiry date arithmetic can
 * overflow to an Invalid Date, which Prisma rejects inside the login path, so a
 * config typo would break sign-in. Ten years is far past any sane policy.
 */
const MAX_TRUST_DAYS = 3650

/**
 * How many days a device stays trusted.
 *
 * `0` switches device trust off entirely and restores a code on every single
 * login, so the stricter policy is one environment variable away and needs no
 * code change. A malformed value falls back to the default rather than being
 * read as zero: a typo should not silently relax or tighten the policy.
 */
function trustDays(): number {
  const raw = process.env.AUTH_TRUSTED_DEVICE_DAYS?.trim()
  if (raw === undefined || raw === '') return DEFAULT_TRUST_DAYS
  // Digits only. parseInt alone would read "0abc" as 0 and so silently switch
  // trust off, and "1e3" as 1.
  if (!/^\d+$/.test(raw)) return DEFAULT_TRUST_DAYS
  const parsed = Number.parseInt(raw, 10)
  if (parsed > MAX_TRUST_DAYS) return DEFAULT_TRUST_DAYS
  return parsed
}

/**
 * The configured window in whole days, `0` meaning trust is off. For the
 * sign-in pages, which are server components and so can tell the form the truth
 * about what ticking its box does, instead of the form hardcoding a number that
 * this variable can contradict.
 */
export function trustWindowDays(): number {
  return trustDays()
}

export function trustEnabled(): boolean {
  return trustDays() > 0
}

export function trustWindowMs(): number {
  return trustDays() * 24 * 60 * 60 * 1000
}

/** Attributes for the device cookie. */
export function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true as const,
    // Secure everywhere but local development, where there is no TLS to be
    // had and a Secure cookie would simply never be set.
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/' as const,
    maxAge: Math.floor(maxAgeMs / 1000),
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function newToken(): string {
  return randomBytes(32).toString('hex')
}

/**
 * Trust this browser, returning the token to put in the cookie.
 *
 * `null` when trust is switched off, so the caller sets no cookie and writes
 * no row.
 */
export async function mintTrustedDevice(
  userId: string,
  label: string | null,
  now: Date = new Date()
): Promise<string | null> {
  if (!trustEnabled()) return null

  const token = newToken()
  await prisma.trustedDevice.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      label,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + trustWindowMs()),
    },
  })
  return token
}

/**
 * Whether this token trusts this browser for this member, and the token that
 * replaces it.
 *
 * Scoped by userId as well as by token hash. A token alone would mean a cookie
 * trusted for one account satisfied the factor for whichever account the
 * session happened to hold -- and the lookup must not disturb the row when the
 * member does not match, so a probe cannot revoke someone else's trust.
 *
 * Satisfies the LOGIN factor only: this function must never write
 * stepUpVerifiedAt, however it is changed.
 */
export async function checkTrustedDevice(
  userId: string,
  token: string | null | undefined,
  now: Date = new Date()
): Promise<{ trusted: boolean; rotated: string | null }> {
  if (!trustEnabled() || !token) return { trusted: false, rotated: null }

  const oldHash = hashToken(token)
  const rotated = newToken()

  // Rotate by claiming the row, not by reading it and then writing. The claim
  // is conditional on the row still carrying the hash we were shown, so two
  // simultaneous presentations of one token cannot both succeed: whichever
  // loses finds the hash already replaced and matches nothing. A plain
  // read-then-update would let a copied cookie used at the same instant as the
  // real browser be trusted twice, which is the one thing rotation exists to
  // prevent. The same predicate re-checks revocation and expiry, so a device
  // revoked between the read and the write is not honoured either.
  //
  // Like verifyCode's claim, this depends on READ COMMITTED, Postgres's
  // default: the loser's UPDATE waits on the winner's row lock, re-evaluates
  // its WHERE, and matches nothing. Do not raise the isolation level.
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.trustedDevice.updateMany({
      where: {
        userId,
        tokenHash: oldHash,
        revokedAt: null,
        expiresAt: { gt: now },
        // An account deactivated between trusting a browser and presenting it
        // is refused, as verifyCode refuses one deactivated between issue and
        // redemption: the device path must not be weaker than the code path.
        user: { isActive: true },
      },
      data: {
        tokenHash: hashToken(rotated),
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + trustWindowMs()),
      },
    })
    if (claimed.count !== 1) return { trusted: false, rotated: null }

    // The login factor only. Never stepUpVerifiedAt.
    await tx.user.update({ where: { id: userId }, data: { loginVerifiedAt: now } })
    return { trusted: true, rotated }
  })
}

/**
 * Untrust every device for a member.
 *
 * Called when the password changes and when the account is deleted: a
 * password reset exists because the old one may be in someone else's hands,
 * and leaving their browser trusted would make the reset cosmetic.
 */
export async function revokeTrustedDevices(userId: string, now: Date = new Date()): Promise<number> {
  const result = await prisma.trustedDevice.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  })
  return result.count
}

/**
 * A label the member might recognise in their own device list.
 *
 * Coarse on purpose: a browser and a platform, not a fingerprint. The point is
 * for someone to spot a device that is not theirs, not for us to identify
 * machines.
 */
export function deviceLabel(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null

  // Order matters: Edge and Opera user-agents also contain Chrome/ and Safari/,
  // and Chrome's contains Safari/, so the most specific token is tested first.
  const browser =
    /Edg\//.test(userAgent) ? 'Edge'
    : /OPR\//.test(userAgent) ? 'Opera'
    : /Chrome\//.test(userAgent) ? 'Chrome'
    : /Firefox\//.test(userAgent) ? 'Firefox'
    : /Safari\//.test(userAgent) ? 'Safari'
    : null

  // Likewise an iPhone says "like Mac OS X" and Android says "Linux".
  const platform =
    /Windows/.test(userAgent) ? 'Windows'
    : /Android/.test(userAgent) ? 'Android'
    : /iPhone|iPad|iOS/.test(userAgent) ? 'iOS'
    : /Mac OS X|Macintosh/.test(userAgent) ? 'macOS'
    : /Linux/.test(userAgent) ? 'Linux'
    : null

  if (!browser && !platform) return null
  if (browser && platform) return `${browser} on ${platform}`
  return browser ?? platform
}
