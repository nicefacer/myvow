/**
 * Slice 15b: user-level block. A Block row (blocker -> blocked) hides each
 * party from the other in 1:1 messaging and the friend feed, in BOTH
 * directions -- see isBlockedEither.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export class BlockValidationError extends Error {
  readonly status = 400
  constructor(message: string) {
    super(message)
    this.name = 'BlockValidationError'
  }
}

/** Idempotent: blocking an already-blocked user is a no-op. Self-block is rejected. */
export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  if (!blockerId || !blockedId) throw new BlockValidationError('A user is required.')
  if (blockerId === blockedId) throw new BlockValidationError('You cannot block yourself.')
  try {
    await prisma.block.upsert({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      create: { blockerId, blockedId },
      update: {},
    })
  } catch (err) {
    // A concurrent double-block races upsert's find-then-create into a unique
    // violation (P2002). The row exists, which is the desired end state.
    if ((err as { code?: string })?.code === 'P2002') return
    throw err
  }
}

/** Removes only the caller's own block; a block in the other direction is untouched. */
export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  await prisma.block.deleteMany({ where: { blockerId, blockedId } })
}

/** True when a Block exists in EITHER direction between the two users. */
export async function isBlockedEither(a: string, b: string): Promise<boolean> {
  const row = await prisma.block.findFirst({
    where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
    select: { id: true },
  })
  return Boolean(row)
}

/** Every user id the caller has blocked or who has blocked the caller. */
export async function blockedUserIdsFor(userId: string): Promise<string[]> {
  const rows = await prisma.block.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
  })
  return [...new Set(rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)))]
}
