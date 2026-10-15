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
 * Issuing invalidates any earlier unconsumed code of the same purpose, so in
 * the ordinary case only one code per purpose is live: a member with two tabs
 * open is not holding two codes that both work, and an attacker who induced a
 * resend cannot keep an older one alive. The database does not enforce this --
 * two issues racing each leave a row unconsumed -- so verifyCode does not rely
 * on it.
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

  // The newest few rows of this purpose. Liveness is never inferred from
  // position: createdAt is millisecond-precision and taken at transaction
  // start, so two issues in the same millisecond tie, and two concurrent issues
  // can each leave a row unconsumed. The live row is simply an unconsumed one;
  // every other row is history, which is what lets us tell "that code was
  // replaced" from "that code is wrong".
  const recent = await prisma.authCode.findMany({
    where: { userId, purpose },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: RECENT_ROWS,
    select: { id: true, codeHash: true, expiresAt: true, attempts: true, consumedAt: true },
  })
  const live = recent.find((row) => !row.consumedAt)
  const history = recent.filter((row) => row !== live)

  // A code we really did send, replaced since by a newer one. The member is
  // told so rather than "wrong", and it costs no attempt: it can only ever
  // match a dead code, so it is no use to someone guessing the live one.
  const matchesHistory = () => history.some((row) => codeMatches(raw, row.codeHash))

  if (!live) {
    // Nothing is live. A code matching a spent row was either redeemed (a
    // replay), burned at the attempt cap (told apart by its attempts), or
    // replaced by a later issue.
    const hit = recent.find((row) => codeMatches(raw, row.codeHash))
    if (!hit) return { ok: false, reason: 'no_code' }
    if (hit.attempts >= MAX_ATTEMPTS) return { ok: false, reason: 'locked_out' }
    return { ok: false, reason: hit === recent[0] ? 'no_code' : 'superseded' }
  }

  if (live.attempts >= MAX_ATTEMPTS) {
    await prisma.authCode.updateMany({
      where: { id: live.id, consumedAt: null },
      data: { consumedAt: now },
    })
    return { ok: false, reason: 'locked_out' }
  }

  if (live.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: 'expired' }
  }

  if (!codeMatches(raw, live.codeHash)) {
    if (matchesHistory()) return { ok: false, reason: 'superseded' }

    // The increment is the gate, not the read above: `live.attempts` can be
    // stale by the time we get here, and N concurrent guesses would all have
    // passed the cap check. Only an increment that still finds the row under
    // the cap and unconsumed counts, so the database allows MAX_ATTEMPTS
    // guesses in total however many arrive at once.
    const counted = await prisma.authCode.updateMany({
      where: { id: live.id, consumedAt: null, attempts: { lt: MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    })
    if (counted.count !== 1) return { ok: false, reason: 'locked_out' }

    // The guess that reaches the cap burns the code, rather than leaving one
    // more redemption available to whoever guesses next. The burn is
    // conditional and idempotent, so concurrent callers cannot disagree.
    const after = await prisma.authCode.findUnique({
      where: { id: live.id },
      select: { attempts: true },
    })
    if (after && after.attempts >= MAX_ATTEMPTS) {
      await prisma.authCode.updateMany({
        where: { id: live.id, consumedAt: null },
        data: { consumedAt: now },
      })
      return { ok: false, reason: 'locked_out' }
    }
    return { ok: false, reason: 'mismatch' }
  }

  // Claim the row and stamp the user together. The claim is conditional on the
  // row still being unconsumed, so two simultaneous redemptions of one code
  // cannot both succeed: whichever loses sees a count of zero. It also
  // re-checks the cap and the expiry, because the reads above may be stale: a
  // flood that drove attempts to the cap, or a clock that passed expiresAt,
  // since we read must not be redeemable.
  //
  // This depends on READ COMMITTED, Postgres's default: the loser's UPDATE
  // waits on the winner's row lock, re-evaluates its WHERE, and matches nothing.
  // Under REPEATABLE READ or SERIALIZABLE the loser would instead raise a 40001
  // serialization failure, which escapes as an exception rather than a
  // VerifyResult -- so do not raise the isolation level here.
  return prisma.$transaction(async (tx): Promise<VerifyResult> => {
    const claimed = await tx.authCode.updateMany({
      where: {
        id: live.id,
        consumedAt: null,
        attempts: { lt: MAX_ATTEMPTS },
        expiresAt: { gt: now },
      },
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
