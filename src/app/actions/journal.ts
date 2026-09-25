'use server'

import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { revalidatePath } from 'next/cache'


export async function createJournalEntry(content: string, mood: string) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error("Unauthorized")

  const user = await prisma.user.findUnique({
    where: { email: session.user.email }
  })
  if (!user) throw new Error("User not found")

  // Postgres RLS (Slice 7): journal_entries has FORCE ROW LEVEL SECURITY, so
  // this must run on the restricted app role with app.user_id set to this
  // user, or the insert is rejected by the owner-only WITH CHECK policy.
  await withRls(user.id, user.role, (tx) =>
    tx.journalEntry.create({
      data: {
        content,
        mood,
        userId: user.id
      }
    })
  )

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
