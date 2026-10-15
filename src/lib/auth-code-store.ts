/**
 * Issuing and redeeming verification codes.
 *
 * The database is the only authority on whether a factor is satisfied. The
 * client is never told anything it could use to satisfy one, and nothing here
 * trusts a caller's claim about who they are -- every query is scoped by the
 * userId the session already established.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { CODE_TTL_MS, MAX_ATTEMPTS, codeMatches, generateCode, hashCode } from '@/lib/auth-code'

export type CodePurpose = 'LOGIN' | 'STEP_UP'

/** How far back verifyCode looks to recognise a code that was since replaced. */
const RECENT_ROWS = 10

export type VerifyResult =
  | { ok: true }
  /**
   * Why a redemption failed. The member is told which of these it was,
   * because a member told only "that did not work" retries a correct code
   * against a superseded row and concludes the product is broken. None of
   * these distinguish whether an ACCOUNT exists -- that is the request
   * endpoint's job, and it refuses to.
   */
  | { ok: false; reason: 'no_code' | 'superseded' | 'expired' | 'mismatch' | 'locked_out' }

/**
 * Issue a code, or `null` when this account may not have one.
 *
 * Returns the plaintext exactly once, to its one caller, which hands it to the
 * delivery module and then drops it. It is never persisted, logged or returned
 * over the wire.
 *
 * Issuing invalidates any earlier unconsumed code of the same purpose, so only
 * one code per purpose is ever live: a member with two tabs open cannot be
 * holding two codes that both work, and an attacker who induced a resend
 * cannot keep an older one alive.
 */
export async function issueCode(
  userId: string,
  purpose: CodePurpose,
  channels: string[],
  now: Date = new Date()
): Promise<{ code: string; expiresAt: Date } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true },
  })
  if (!user || !user.isActive) return null

  const code = generateCode()
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS)

  await prisma.$transaction([
    // Consumed rather than deleted: the row is the record that a code was
    // sent, which is what a support question actually asks about.
    prisma.authCode.updateMany({
      where: { userId, purpose, consumedAt: null },
      data: { consumedAt: now },
    }),
    prisma.authCode.create({
      data: {
        userId,
        purpose,
        codeHash: hashCode(code),
        channels: channels.join(','),
        expiresAt,
      },
    }),
  ])

  return { code, expiresAt }
}

/**
 * Redeem a code and, on success, stamp the timestamp its purpose owns.
 *
 * A STEP_UP success stamps loginVerifiedAt too. Reopening a conversation
 * implies being signed in, and a member who has just proved the stronger thing
 * should not then be asked for the weaker one. The reverse never holds: a
 * LOGIN code leaves stepUpVerifiedAt untouched, so a panic still costs a fresh
 * verification.
 */
export async function verifyCode(
  userId: string,
  purpose: CodePurpose,
  raw: string,
  now: Date = new Date()
): Promise<VerifyResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isActive: true },
  })
  // An account deactivated between issue and redemption is answered as though
  // it had no code, which is true of any code it could still redeem.
  if (!user || !user.isActive) return { ok: false, reason: 'no_code' }

  // The newest few rows of this purpose, newest first. Only the newest can be
  // live: issuing consumes every earlier one. The rest are the member's
  // history, which is what lets us tell "that code was replaced" from "that
  // code is wrong".
  const recent = await prisma.authCode.findMany({
    where: { userId, purpose },
    orderBy: { createdAt: 'desc' },
    take: RECENT_ROWS,
    select: { id: true, codeHash: true, expiresAt: true, attempts: true, consumedAt: true },
  })
  const newest = recent[0]
  if (!newest) return { ok: false, reason: 'no_code' }

  // A code we really did send, replaced since by a newer one. The member is
  // told so rather than "wrong", and it costs no attempt: it can only ever
  // match a dead code, so it is no use to someone guessing the live one.
  const matchesReplacedCode = () =>
    recent.slice(1).some((row) => codeMatches(raw, row.codeHash))

  if (newest.consumedAt) {
    // Nothing is live. The newest row was spent: by a success (a replay), or
    // burned at the attempt cap -- the latter is told apart by its attempts.
    if (codeMatches(raw, newest.codeHash)) {
      return {
        ok: false,
        reason: newest.attempts >= MAX_ATTEMPTS ? 'locked_out' : 'no_code',
      }
    }
    return { ok: false, reason: matchesReplacedCode() ? 'superseded' : 'no_code' }
  }

  const live = newest

  if (live.attempts >= MAX_ATTEMPTS) {
    await prisma.authCode.update({ where: { id: live.id }, data: { consumedAt: now } })
    return { ok: false, reason: 'locked_out' }
  }

  if (live.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: 'expired' }
  }

  if (!codeMatches(raw, live.codeHash)) {
    if (matchesReplacedCode()) return { ok: false, reason: 'superseded' }

    const after = await prisma.authCode.update({
      where: { id: live.id },
      data: { attempts: { increment: 1 } },
      select: { attempts: true },
    })
    // The guess that reaches the cap burns the code, rather than leaving one
    // more redemption available to whoever guesses next.
    if (after.attempts >= MAX_ATTEMPTS) {
      await prisma.authCode.update({ where: { id: live.id }, data: { consumedAt: now } })
      return { ok: false, reason: 'locked_out' }
    }
    return { ok: false, reason: 'mismatch' }
  }

  // Claim the row and stamp the user together. The claim is conditional on the
  // row still being unconsumed, so two simultaneous redemptions of one code
  // cannot both succeed: whichever loses sees a count of zero.
  return prisma.$transaction(async (tx): Promise<VerifyResult> => {
    const claimed = await tx.authCode.updateMany({
      where: { id: live.id, consumedAt: null },
      data: { consumedAt: now },
    })
    if (claimed.count !== 1) return { ok: false, reason: 'no_code' }

    await tx.user.update({
      where: { id: userId },
      data:
        purpose === 'STEP_UP'
          ? { stepUpVerifiedAt: now, loginVerifiedAt: now }
          : { loginVerifiedAt: now },
    })
    return { ok: true }
  })
}
