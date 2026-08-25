'use server'

import { PrismaClient } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { revalidatePath } from 'next/cache'

const prisma = new PrismaClient()

export async function createAnonymousPost(content: string, groupId: string) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error('Not authenticated')

  const coachUser = await prisma.coachUser.findUnique({
    where: { email: session.user.email }
  })

  if (!coachUser) throw new Error('User not found')

  await prisma.communityPost.create({
    data: {
      content,
      isAnonymous: true,
      authorId: coachUser.id,
      groupId,
    }
  })

  // Award XP for participating
  await prisma.coachUser.update({
    where: { id: coachUser.id },
    data: { xp: { increment: 15 } }
  })

  revalidatePath('/coach/community')
  return { success: true }
}
