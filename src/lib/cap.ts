import { createHash } from 'crypto'
import { prisma } from '@/lib/prisma'

/**
 * Cap — self-hosted, open-source proof-of-work CAPTCHA (https://trycap.dev).
 *
 * We run Cap in "Core" mode: the challenge/redeem endpoints live in this app
 * (see /api/cap/*), so there is no second service to deploy and no third-party
 * script calling out to a tracker.
 *
 * State lives in the `cap_keys` table. Postgres' primary-key constraint gives
 * us the atomic set-if-not-exists that Cap requires for replay protection —
 * a duplicate insert throws P2002, which we translate into "already used".
 *
 * Configuration:
 *   CAP_SECRET  — 32+ random bytes, server-side only. Never sent to a browser.
 */

/** Shared scope string; must match between challenge generation and redeem. */
export const CAP_SCOPE = 'myvow'

const P2002_UNIQUE_VIOLATION = 'P2002'

export function isCapConfigured(): boolean {
  return Boolean(process.env.CAP_SECRET && process.env.CAP_SECRET.length >= 32)
}

/**
 * Returns the signing secret, or throws. Callers that must stay usable without
 * Cap configured should check `isCapConfigured()` first.
 */
export function getCapSecret(): string {
  const secret = process.env.CAP_SECRET
  if (!secret || secret.length < 32) {
    throw new Error('CAP_SECRET is not set, or is shorter than 32 characters.')
  }
  return secret
}

/* ---------------------------------------------------------------------------
   Key store
   --------------------------------------------------------------------------- */

/**
 * Atomically claim a key. Returns true when this call created it, false when
 * it already existed — which is exactly the semantics Cap's `consumeNonce`
 * needs to reject a replayed solution.
 */
export async function claimKey(key: string, ttlMs: number): Promise<boolean> {
  const expiresAt = new Date(Date.now() + Math.max(ttlMs, 1000))

  try {
    await prisma.capKey.create({ data: { key, expiresAt } })
    return true
  } catch (err: any) {
    if (err?.code === P2002_UNIQUE_VIOLATION) {
      // Key exists. If it has already expired, take it over — otherwise this
      // is a genuine replay.
      const existing = await prisma.capKey.findUnique({ where: { key } })
      if (existing && existing.expiresAt.getTime() < Date.now()) {
        await prisma.capKey.update({ where: { key }, data: { expiresAt } })
        return true
      }
      return false
    }
    throw err
  }
}

/**
 * Read-and-delete. Returns true when the key existed and had not expired.
 * Tokens are single-use, so verification always consumes.
 */
export async function consumeKey(key: string): Promise<boolean> {
  try {
    const row = await prisma.capKey.delete({ where: { key } })
    return row.expiresAt.getTime() >= Date.now()
  } catch {
    return false
  }
}

/** Opportunistic cleanup of expired rows; cheap and index-backed. */
export async function pruneExpiredKeys(): Promise<void> {
  try {
    await prisma.capKey.deleteMany({ where: { expiresAt: { lt: new Date() } } })
  } catch (err) {
    console.error('[cap] prune failed', err)
  }
}

/* ---------------------------------------------------------------------------
   Verification
   --------------------------------------------------------------------------- */

export interface CapVerifyResult {
  success: boolean
  error?: string
}

/**
 * Verify a `cap-token` submitted with a protected form.
 *
 * The token was already validated cryptographically at /api/cap/redeem, which
 * stored its key. Verification here is the single-use consumption of that key,
 * so a token can never be replayed across two submissions.
 *
 * Fails closed: an unconfigured secret in production is treated as a failure
 * rather than silently waved through. In development, where no secret is set,
 * verification is skipped so the auth flows stay usable — and says so loudly.
 */
export async function verifyCapToken(token: string | undefined | null): Promise<CapVerifyResult> {
  if (!isCapConfigured()) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[cap] CAP_SECRET is not configured — refusing the request.')
      return { success: false, error: 'Captcha is not configured on this server.' }
    }
    console.warn('[cap] CAP_SECRET not set — skipping captcha verification (development only).')
    return { success: true }
  }

  if (!token) {
    return { success: false, error: 'Please complete the captcha challenge.' }
  }

  const ok = await consumeKey(tokenKeyFor(token))
  if (!ok) {
    return { success: false, error: 'Captcha expired or already used. Please try again.' }
  }

  return { success: true }
}

/**
 * The storage key for a redeemed token.
 *
 * cap-core issues tokens as `<id>:<verifier>` and derives the storage key as
 * `<id>:<sha256(verifier)>`. Mirroring that derivation here lets the verify
 * path rebuild the key from the submitted token alone, while the raw verifier
 * is never what we persist.
 */
export function tokenKeyFor(token: string): string {
  const separator = token.indexOf(':')
  if (separator === -1) return `cap:token:invalid:${token}`

  const id = token.slice(0, separator)
  const verifier = token.slice(separator + 1)
  const verifierHash = createHash('sha256').update(verifier).digest('hex')

  return `cap:token:${id}:${verifierHash}`
}

/** Storage key for a challenge nonce signature. */
export function nonceKeyFor(signatureHex: string): string {
  return `cap:nonce:${signatureHex}`
}
