'use server'

import { PrismaClient } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { revalidatePath } from 'next/cache'

const prisma = new PrismaClient()

export async function createJournalEntry(content: string, mood: string) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error("Unauthorized")

  const user = await prisma.user.findUnique({
    where: { email: session.user.email }
  })
  if (!user) throw new Error("User not found")

  await prisma.journalEntry.create({
    data: {
      content,
      mood,
      userId: user.id
    }
  })

  revalidatePath('/journal')
}

export async function createMarriageEvent(eventType: string, description: string) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error("Unauthorized")

  const user = await prisma.user.findUnique({
    where: { email: session.user.email }
  })
  if (!user) throw new Error("User not found")

  await prisma.marriageEvent.create({
    data: {
      eventType,
      description,
      userId: user.id
    }
  })

  revalidatePath('/journal')
}
