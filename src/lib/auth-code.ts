/**
 * The six-digit verification code: how one is made, read, hashed and checked.
 *
 * Pure functions only. No database, no mail, no request -- so the rules that
 * decide whether a code is correct can be tested exhaustively, and the store
 * and the routes above have nothing to reimplement.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { createHmac, randomInt, timingSafeEqual } from 'crypto'

/** Digits in a code. Six is the shape every mail client renders readably. */
export const CODE_LENGTH = 6

/** How long a code stays redeemable. */
export const CODE_TTL_MS = 5 * 60 * 1000

/**
 * Guesses allowed against one code before it is burned.
 *
 * Five against a six-digit code is a 1-in-200,000 chance of a hit, and it is
 * enough tries for a member who fat-fingers a digit twice.
 */
export const MAX_ATTEMPTS = 5

/** How long the entry page waits before offering to resend. */
export const RESEND_AFTER_MS = 60 * 1000

/**
 * The HMAC key under which codes are hashed.
 *
 * A pepper rather than a work factor, because the space is only 10^6: bcrypt
 * at any sane cost is still brute-forceable over a million candidates, while a
 * secret the database does not contain makes the stored hash useless on its
 * own. It lives in the environment, never in a row.
 *
 * AUTH_CODE_PEPPER is the documented variable. NEXTAUTH_SECRET is accepted so
 * development and the test database work with no extra configuration; in
 * production a missing pepper throws rather than silently hashing under a
 * guessable key.
 */
function pepper(): string {
  const configured = process.env.AUTH_CODE_PEPPER?.trim() || process.env.NEXTAUTH_SECRET?.trim()
  if (configured) return configured
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_CODE_PEPPER (or NEXTAUTH_SECRET) must be set to hash verification codes')
  }
  return 'development-only-auth-code-pepper'
}

/**
 * A fresh code.
 *
 * `randomInt` over the whole range and then padded, rather than six draws or a
 * modulo of a wider number: both of those skew the distribution, and a skewed
 * code space is a smaller one.
 */
export function generateCode(): string {
  return String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0')
}

/**
 * What the member actually typed or pasted, reduced to a code.
 *
 * Mail clients and the members reading them introduce spaces and hyphens, and
 * a correct code refused for its punctuation reads as a broken product. Only
 * digits survive, and only the first CODE_LENGTH of them, so a long paste
 * cannot carry a second code behind the first.
 */
export function normaliseCode(raw: string): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[^0-9]/g, '').slice(0, CODE_LENGTH)
}

/** The stored form of a code: a hex HMAC-SHA256 under the pepper. */
export function hashCode(code: string): string {
  return createHmac('sha256', pepper()).update(code).digest('hex')
}

/**
 * Whether raw input redeems a stored hash.
 *
 * Compared with timingSafeEqual over the digests, so the response time does
 * not leak how many leading digits were right. Both buffers are the same
 * length by construction (a hex SHA-256 digest), and a stored hash that is not
 * one refuses rather than throwing -- a throw here would answer 500 from the
 * verify route and so confirm that a row exists.
 */
export function codeMatches(raw: string, storedHash: string): boolean {
  const code = normaliseCode(raw)
  if (code.length !== CODE_LENGTH) return false

  const expected = Buffer.from(hashCode(code), 'hex')
  let actual: Buffer
  try {
    actual = Buffer.from(storedHash, 'hex')
  } catch {
    return false
  }
  if (actual.length !== expected.length) return false

  return timingSafeEqual(expected, actual)
}

/**
 * Text with every occurrence of `code` replaced by "[redacted]".
 *
 * The single thing that knows a code must never reach a log. A mail or SMS
 * provider that rejects a message can quote the body it rejected in its error,
 * and that body is the code, so any error message headed for a log line goes
 * through here first. Never throws: an empty or missing code returns the text
 * unchanged, and a non-string (or unprintable) input is coerced to a string.
 */
export function redactCode(text: unknown, code: string): string {
  let out: string
  try {
    out = typeof text === 'string' ? text : String(text)
  } catch {
    return ''
  }
  if (typeof code !== 'string' || code === '') return out
  return out.split(code).join('[redacted]')
}
