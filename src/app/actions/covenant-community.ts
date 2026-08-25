'use server'

import { PrismaClient } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { revalidatePath } from 'next/cache'

const prisma = new PrismaClient()

export async function createCovenantCommunityPost(content: string, roomId: string, isAnonymous: boolean = false) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error("Unauthorized")

  const user = await prisma.user.findUnique({
    where: { email: session.user.email }
  })
  if (!user) throw new Error("User not found")

  await prisma.covenantCommunityPost.create({
    data: {
      content,
      roomId,
      userId: user.id,
      isAnonymous,
      moderationStatus: 'APPROVED' // MVP behavior, could route to PENDING if sensitive
    }
  })

  revalidatePath('/community')
  revalidatePath(`/community/${roomId}`)
}

export async function createCovenantCommunityComment(content: string, postId: string, isAnonymous: boolean = false) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error("Unauthorized")

  const user = await prisma.user.findUnique({
    where: { email: session.user.email }
  })
  if (!user) throw new Error("User not found")

  await prisma.covenantCommunityComment.create({
    data: {
      content,
      postId,
      userId: user.id,
      isAnonymous,
      moderationStatus: 'APPROVED'
    }
  })

  revalidatePath('/community', 'layout')
}
