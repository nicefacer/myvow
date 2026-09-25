import { type Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { prismaElevated } from '@/lib/db-elevated'
import {
  PHI_KEY_VERSION,
  blindIndex,
  decryptFromBytes,
  encryptToBytes,
} from '@/lib/encryption'
import type { ContactAddress } from '@/lib/contact-address'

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
 * users_phi is a Phase-1 RLS table (Slice 7; see
 * prisma/migrations/20260925120000_postgres_rls_phase1). This module is the
 * one sanctioned reader/writer for it -- self-display, the register/SCIM
 * write path, staff/coach audited reveals (via `client`, defaulted to the
 * elevated `prisma` below and overridable to a caller's own transaction, see
 * `getIdentity`'s own note), erasure -- spanning both "a user reading their
 * own identity" and genuine cross-user system paths in one place. It stays
 * on the elevated client throughout rather than split by call site, so RLS
 * on users_phi is a second layer against anything that bypasses this module,
 * not a gate inside it.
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
  /**
   * Structured contact address (see src/lib/contact-address.ts), or null when
   * none is on file. Only ever comes from the sealed record -- the legacy
   * plaintext User.address was a free string with no structure, so it is not
   * surfaced here; a member without a sealed address is simply asked for one.
   */
  address: ContactAddress | null
  /** True when this came from users_phi rather than the legacy plaintext columns. */
  sealed: boolean
}

/** Splits a stored full name back into the two columns the app still uses. */
function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/)
  if (parts.length <= 1) return { firstName: full.trim(), lastName: '' }
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') }
}

/** Decrypts the sealed JSON contact address, or null when none is stored. */
function decodeAddress(bytes: Uint8Array | null | undefined): ContactAddress | null {
  if (!bytes) return null
  return JSON.parse(decryptFromBytes(bytes as Buffer)) as ContactAddress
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
      address: decodeAddress(user.phi.encryptedAddress),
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
    address: null,
    sealed: false,
  }
}

/**
 * Reads many identities at once, for the list and dashboard views that show a
 * column of names.
 *
 * A Prisma `include: { user: { select: { firstName: true } } }` cannot survive
 * the plaintext drop -- the name will live only in the sealed `users_phi` row,
 * which decrypts in application code, not in a join. So those views fetch their
 * rows, collect the user ids, and resolve the names through here.
 *
 * Returns a Map keyed by userId. A userId with no row is simply absent from the
 * map; callers render a placeholder rather than crashing on a deleted account.
 * The same sealed-preferred, plaintext-fallback rule as getIdentity, so it is
 * correct throughout the dual-read window and after it.
 */
export async function getIdentities(
  userIds: string[],
  client: Prisma.TransactionClient = prisma
): Promise<Map<string, Identity>> {
  const out = new Map<string, Identity>()
  const unique = [...new Set(userIds)].filter(Boolean)
  if (unique.length === 0) return out

  const users = await client.user.findMany({
    where: { id: { in: unique } },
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

  for (const user of users) {
    if (user.phi) {
      const { firstName, lastName } = splitName(decryptFromBytes(user.phi.encryptedRealName))
      out.set(user.id, {
        userId: user.id,
        subjectId: user.subjectId,
        firstName,
        lastName,
        email: decryptFromBytes(user.phi.encryptedEmailAddress),
        phone: user.phi.encryptedPhoneNumber
          ? decryptFromBytes(user.phi.encryptedPhoneNumber)
          : null,
        address: decodeAddress(user.phi.encryptedAddress),
        sealed: true,
      })
    } else {
      out.set(user.id, {
        userId: user.id,
        subjectId: user.subjectId,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
        address: null,
        sealed: false,
      })
    }
  }

  return out
}

/**
 * Finds a user by email without a plaintext comparison.
 *
 * Uses the blind index, so this keeps working after the plaintext `User.email`
 * column is dropped. Falls back to the plaintext column while rows remain
 * un-backfilled.
 */
export async function findUserIdByEmail(email: string): Promise<string | null> {
  const sealed = await prismaElevated.userPhi.findUnique({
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
  /**
   * The contact address, already validated by the caller
   * (src/lib/contact-address.ts). `undefined` leaves any address already on
   * file untouched -- so re-sealing a name does not wipe an address; pass
   * `null` to clear it explicitly.
   */
  address?: ContactAddress | null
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
    // Only touched when the caller passes an address: undefined omits it (so a
    // name re-seal keeps the address on file), null clears it, a value seals it.
    ...(input.address !== undefined
      ? { encryptedAddress: input.address ? encryptToBytes(JSON.stringify(input.address)) : null }
      : {}),
  }

  await prismaElevated.userPhi.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, ...payload },
    update: payload,
  })
}

/**
 * Whether a sealed contact address is on file for a user.
 *
 * A presence check only -- it never opens the address. Used by the auth gate to
 * decide whether to send a member to their profile to add one, so it must not
 * decrypt anything or need the encryption key at token-mint time.
 */
export async function userHasContactAddress(
  userId: string,
  client: Prisma.TransactionClient = prisma
): Promise<boolean> {
  const row = await client.userPhi.findUnique({
    where: { userId },
    select: { encryptedAddress: true },
  })
  return Boolean(row?.encryptedAddress)
}

/**
 * Whether BOTH a sealed contact address and a phone number are on file.
 *
 * A presence check only -- it never opens either value, so it needs no
 * encryption key. This is the precondition the paid/role actions enforce
 * (checkout, ambassador/coach applications, staff onboarding): those users must
 * be reachable, so both fields must be present before they cross that line.
 */
export async function hasContactDetails(
  userId: string,
  client: Prisma.TransactionClient = prisma
): Promise<boolean> {
  const row = await client.userPhi.findUnique({
    where: { userId },
    select: { encryptedAddress: true, encryptedPhoneNumber: true },
  })
  return Boolean(row?.encryptedAddress && row?.encryptedPhoneNumber)
}

/**
 * Saves a user's contact details (address and/or phone), keeping the rest of the
 * sealed identity intact. `undefined` on either field leaves whatever is on file
 * untouched, so a partial edit from Settings never wipes the other value; `null`
 * on phone clears it. The address must already be validated by the caller.
 */
export async function setContactDetails(
  userId: string,
  { address, phone }: { address?: ContactAddress; phone?: string | null }
): Promise<boolean> {
  const identity = await getIdentity(userId)
  if (!identity) return false
  await sealIdentity({
    userId,
    firstName: identity.firstName,
    lastName: identity.lastName,
    email: identity.email,
    phone: phone === undefined ? identity.phone : phone,
    address,
  })
  return true
}

/**
 * Saves (or replaces) a user's sealed contact address, keeping the rest of the
 * sealed identity intact.
 *
 * Reads the current identity for the name/email the seal needs, then reseals
 * with the new address. The address must already be validated by the caller
 * (src/lib/contact-address.ts). Returns false when there is no identity to
 * attach it to.
 */
export async function setContactAddress(
  userId: string,
  address: ContactAddress
): Promise<boolean> {
  const identity = await getIdentity(userId)
  if (!identity) return false
  await sealIdentity({
    userId,
    firstName: identity.firstName,
    lastName: identity.lastName,
    email: identity.email,
    phone: identity.phone,
    address,
  })
  return true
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
  await prismaElevated.userPhi.deleteMany({ where: { userId } })
}
