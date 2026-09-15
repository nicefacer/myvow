import { type Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  PHI_KEY_VERSION,
  blindIndex,
  decryptFromBytes,
  encryptToBytes,
} from '@/lib/encryption'

/**
 * Identity access — the one place that reads or writes a person's real name,
 * email and phone.
 *
 * The plaintext columns on `User` and the sealed columns on `users_phi` both
 * exist right now, on purpose. This is the dual-read window: `users_phi` is
 * authoritative, `User` is the fallback for any row not yet backfilled, and
 * every write updates both. Once `npm run phi:backfill` reports zero remaining
 * rows and every caller goes through this module, the plaintext columns can be
 * dropped (see prisma/migrations/DROP_PLAINTEXT_PII.sql).
 *
 * Callers should not select firstName/lastName/phone/address off `User`
 * directly. That is what keeps the identity layer segregated from activity.
 */

export interface Identity {
  userId: string
  /** Pseudonymous token. Safe to put on clinical rows; never show it to a client. */
  subjectId: string
  firstName: string
  lastName: string
  email: string
  phone: string | null
  /** True when this came from users_phi rather than the legacy plaintext columns. */
  sealed: boolean
}

/** Splits a stored full name back into the two columns the app still uses. */
function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/)
  if (parts.length <= 1) return { firstName: full.trim(), lastName: '' }
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') }
}

/**
 * Reads one person's identity, preferring the sealed record.
 *
 * A decryption failure is not silently swallowed into the plaintext fallback:
 * if a sealed row exists but will not open, that is a key problem worth
 * surfacing, not something to paper over by quietly serving the copy we are in
 * the middle of retiring.
 *
 * `client` defaults to the singleton and exists so a caller inside a
 * transaction can run this read on that transaction rather than beside it. The
 * audited reveal in src/lib/reviews/reveal.ts is the case: it writes the access
 * log and then reads the name, and a read on the singleton would survive a
 * rollback of the log row written next to it -- a name handed over with no
 * surviving record that it was. Keeping the parameter here rather than letting
 * that caller write its own query is what keeps this module the only place that
 * opens a sealed identity.
 */
export async function getIdentity(
  userId: string,
  client: Prisma.TransactionClient = prisma
): Promise<Identity | null> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      subjectId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      phi: true,
    },
  })
  if (!user) return null

  if (user.phi) {
    const { firstName, lastName } = splitName(decryptFromBytes(user.phi.encryptedRealName))
    return {
      userId: user.id,
      subjectId: user.subjectId,
      firstName,
      lastName,
      email: decryptFromBytes(user.phi.encryptedEmailAddress),
      phone: user.phi.encryptedPhoneNumber
        ? decryptFromBytes(user.phi.encryptedPhoneNumber)
        : null,
      sealed: true,
    }
  }

  return {
    userId: user.id,
    subjectId: user.subjectId,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    sealed: false,
  }
}

/**
 * Finds a user by email without a plaintext comparison.
 *
 * Uses the blind index, so this keeps working after the plaintext `User.email`
 * column is dropped. Falls back to the plaintext column while rows remain
 * un-backfilled.
 */
export async function findUserIdByEmail(email: string): Promise<string | null> {
  const sealed = await prisma.userPhi.findUnique({
    where: { emailHmac: blindIndex(email) },
    select: { userId: true },
  })
  if (sealed) return sealed.userId

  const legacy = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { id: true },
  })
  return legacy?.id ?? null
}

/**
 * Writes (or rewrites) the sealed identity record for a user.
 *
 * Idempotent, so the backfill and the live signup path can both call it. The
 * caller is responsible for the plaintext columns during the dual-read window.
 */
export async function sealIdentity(input: {
  userId: string
  firstName: string
  lastName: string
  email: string
  phone?: string | null
}): Promise<void> {
  const fullName = `${input.firstName ?? ''} ${input.lastName ?? ''}`.trim()
  const email = input.email.trim().toLowerCase()
  const phone = input.phone?.trim() || null

  const payload = {
    encryptedRealName: encryptToBytes(fullName),
    encryptedEmailAddress: encryptToBytes(email),
    encryptedPhoneNumber: phone ? encryptToBytes(phone) : null,
    emailHmac: blindIndex(email),
    phoneHmac: phone ? blindIndex(phone) : null,
    keyVersion: PHI_KEY_VERSION,
  }

  await prisma.userPhi.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, ...payload },
    update: payload,
  })
}

/**
 * Removes the sealed identity for a user.
 *
 * This is what makes erasure work under the new architecture: counseling
 * records key off `subjectId` and hold no name, so dropping this row (together
 * with anonymising `User`) de-identifies clinical history that the ministry is
 * otherwise required to retain, instead of forcing a choice between breaking
 * retention law and breaking erasure law.
 */
export async function unsealIdentity(userId: string): Promise<void> {
  await prisma.userPhi.deleteMany({ where: { userId } })
}
