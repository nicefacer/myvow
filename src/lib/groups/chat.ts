/**
 * Slice 15b: a group's chat conversation. One Conversation per Group
 * (Conversation.groupId is unique); its participants mirror the group's
 * memberships. Idempotent and safe to call repeatedly.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { prisma } from '@/lib/prisma'

type Tx = Prisma.TransactionClient | PrismaClient

/**
 * Reconcile ConversationParticipant rows to the current GroupMembership set:
 * add the missing, remove those that are no longer members. A no-op when the
 * group has no conversation yet.
 */
export async function syncGroupParticipants(groupId: string, client: Tx = prisma): Promise<void> {
  const conversation = await client.conversation.findUnique({ where: { groupId }, select: { id: true } })
  if (!conversation) return

  const [memberships, participants] = await Promise.all([
    client.groupMembership.findMany({ where: { groupId }, select: { userId: true } }),
    client.conversationParticipant.findMany({ where: { conversationId: conversation.id }, select: { userId: true } }),
  ])
  const memberIds = new Set(memberships.map((m) => m.userId))
  const participantIds = new Set(participants.map((p) => p.userId))

  const toAdd = [...memberIds].filter((id) => !participantIds.has(id))
  const toRemove = [...participantIds].filter((id) => !memberIds.has(id))

  if (toAdd.length > 0) {
    await client.conversationParticipant.createMany({
      data: toAdd.map((userId) => ({ conversationId: conversation.id, userId })),
      skipDuplicates: true,
    })
  }
  if (toRemove.length > 0) {
    await client.conversationParticipant.deleteMany({
      where: { conversationId: conversation.id, userId: { in: toRemove } },
    })
  }
}

/**
 * Get-or-create the group's conversation and make sure every current member is
 * a participant. Returns the conversation id.
 */
export async function ensureGroupConversation(groupId: string, client: Tx = prisma): Promise<string> {
  let conversation = await client.conversation.findUnique({ where: { groupId }, select: { id: true } })
  if (!conversation) {
    try {
      conversation = await client.conversation.create({ data: { groupId }, select: { id: true } })
    } catch (err) {
      // A concurrent caller created it first (groupId is unique): use theirs.
      if ((err as { code?: string })?.code !== 'P2002') throw err
      conversation = await client.conversation.findUnique({ where: { groupId }, select: { id: true } })
      if (!conversation) throw err
    }
  }
  await syncGroupParticipants(groupId, client)
  return conversation.id
}
