/**
 * The claim thread (plan task B3, amendment M4).
 *
 * The owner asked for four surfaces on a dispute: the claim, a ticket, chat
 * and email. This is the chat, and it lives INSIDE the claim rather than in a
 * support ticket for two reasons. Agreement happens where the evidence is: a
 * buyer and a seller who can talk beside the figures usually settle without
 * anybody else. And when they cannot, the reviewer reads what the two of them
 * actually said to each other, in order, rather than a summary written
 * afterwards by whichever of them is better at writing.
 *
 * Three rules, and each exists because of how this can be abused:
 *
 *   ONLY THE TWO PARTIES AND STAFF CAN READ OR WRITE. A dispute thread is the
 *   most sensitive text in the money system; a stranger with a claim id learns
 *   nothing, not even that the claim exists.
 *
 *   THE THREAD CLOSES WHEN THE CLAIM DOES. Once a claim is resolved or
 *   withdrawn nobody can add to it -- not the loser arguing afterwards, and not
 *   a seller leaning on a buyer who has just been refunded. It stays readable,
 *   because it is the record.
 *
 *   THE AUTHOR'S ROLE IS DERIVED, NEVER PASSED IN. A caller cannot post as the
 *   other party or as staff by asking to.
 *
 * Encrypted with the claim's own treatment, and never decrypted in a log line.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { isOpen, type ClaimStatus } from '@/lib/disputes/claim-state'
import { claimParties } from '@/lib/disputes/surfaces'

const BODY_MIN = 1
const BODY_MAX = 4_000

export type DisputeRole = 'BUYER' | 'SELLER' | 'ADMIN'

export class DisputeThreadRefused extends Error {
  readonly status: number
  readonly code: 'NOT_FOUND' | 'NOT_YOURS' | 'CLOSED' | 'BAD_BODY'

  constructor(code: DisputeThreadRefused['code'], status: number, message: string) {
    super(message)
    this.name = 'DisputeThreadRefused'
    this.code = code
    this.status = status
  }
}

type Access = { role: DisputeRole; status: ClaimStatus; claimId: string }

/**
 * Which part this user plays in this claim, or a refusal.
 *
 * The buyer is reached through the escrow's subject, as everywhere else in
 * counseling. An administrator is allowed in because they may have to decide
 * the claim; a member of staff with no admin role is not, because a dispute
 * thread describes the counseling.
 */
async function access(claimId: string, userId: string): Promise<Access> {
  const claim = await prisma.disputeClaim.findUnique({
    where: { id: claimId },
    select: { id: true, status: true },
  })
  if (!claim) throw new DisputeThreadRefused('NOT_FOUND', 404, 'That claim is not one of yours.')

  // Through the surface adapter, so a thread on a course or a shop line is
  // authorised by exactly the same rule as one on a session.
  const [me, parties] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
    claimParties(claimId),
  ])
  if (!me || !parties) throw new DisputeThreadRefused('NOT_YOURS', 404, 'That claim is not one of yours.')

  const role: DisputeRole | null =
    parties.sellerUserId === userId
      ? 'SELLER'
      : parties.buyerUserId === userId
        ? 'BUYER'
        : me.role === 'ADMIN' || me.role === 'SUPER_ADMIN'
          ? 'ADMIN'
          : null
  if (!role) {
    // Deliberately the same answer as a claim that does not exist.
    throw new DisputeThreadRefused('NOT_YOURS', 404, 'That claim is not one of yours.')
  }
  return { role, status: claim.status as ClaimStatus, claimId: claim.id }
}

/** Adds a message to a claim thread. The role is derived from who is asking. */
export async function postMessage(input: {
  claimId: string
  authorUserId: string
  body: string
  now?: Date
}): Promise<{ messageId: string; authorRole: DisputeRole }> {
  const body = input.body.trim()
  if (body.length < BODY_MIN || body.length > BODY_MAX) {
    throw new DisputeThreadRefused('BAD_BODY', 400, `A message is between ${BODY_MIN} and ${BODY_MAX} characters.`)
  }
  const who = await access(input.claimId, input.authorUserId)
  if (!isOpen(who.status)) {
    throw new DisputeThreadRefused(
      'CLOSED',
      409,
      'This claim has been decided, so the thread is closed. You can still read it, and support can ' +
        'take anything further.'
    )
  }

  const row = await prisma.disputeMessage.create({
    data: {
      claimId: who.claimId,
      authorRole: who.role,
      authorUserId: input.authorUserId,
      encryptedBody: encryptToBytes(body),
      keyVersion: PHI_KEY_VERSION,
      ...(input.now ? { createdAt: input.now } : {}),
    },
    select: { id: true },
  })
  // No body, no identities: a dispute thread is not log material.
  console.info('[disputes] a message was added to a claim thread', { claimId: who.claimId, authorRole: who.role })
  return { messageId: row.id, authorRole: who.role }
}

export type ThreadMessage = {
  id: string
  authorRole: DisputeRole
  /** True for the person reading it, so an interface can side the thread. */
  mine: boolean
  body: string
  createdAt: Date
}

/**
 * The thread, oldest first, with each message decrypted for a reader who is
 * entitled to it.
 *
 * A message that cannot be decrypted is rendered as a plain marker rather than
 * throwing: one unreadable row must not hide the rest of the record from the
 * person deciding the money, which is exactly what /admin/disputes does with a
 * sealed statement it cannot open.
 */
export async function readThread(input: {
  claimId: string
  readerUserId: string
}): Promise<{ role: DisputeRole; open: boolean; messages: ThreadMessage[] }> {
  const who = await access(input.claimId, input.readerUserId)
  const rows = await prisma.disputeMessage.findMany({
    where: { claimId: who.claimId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, authorRole: true, authorUserId: true, encryptedBody: true, createdAt: true },
  })
  return {
    role: who.role,
    open: isOpen(who.status),
    messages: rows.map((r) => ({
      id: r.id,
      authorRole: r.authorRole as DisputeRole,
      mine: r.authorUserId === input.readerUserId,
      body: open(r.encryptedBody),
      createdAt: r.createdAt,
    })),
  }
}

function open(sealed: Uint8Array): string {
  try {
    return decryptFromBytes(Buffer.from(sealed))
  } catch {
    return '(this message could not be decrypted)'
  }
}

/**
 * How many messages each side has written, for the escalation brief.
 *
 * A reviewer wants to know whether the two of them actually talked before this
 * reached them -- a claim with no thread at all is a different situation from
 * one with twenty messages -- and the counts say that without anybody having
 * to read the thread first.
 */
export async function threadSummary(claimId: string): Promise<Record<DisputeRole, number>> {
  const rows = await prisma.disputeMessage.groupBy({
    by: ['authorRole'],
    where: { claimId },
    _count: { _all: true },
  })
  const counts: Record<DisputeRole, number> = { BUYER: 0, SELLER: 0, ADMIN: 0 }
  for (const r of rows) counts[r.authorRole as DisputeRole] = r._count._all
  return counts
}
