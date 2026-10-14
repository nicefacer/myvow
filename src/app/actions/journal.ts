'use server'

import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { CheckInValidationError, saveWeeklyCheckIn, type CheckInView } from '@/lib/weekly-check-in'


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

export type WeeklyCheckInResult =
  | { ok: true; checkIn: CheckInView }
  | { ok: false; error: string }

/** Saves this week's Weekly Check-In for the signed-in member. */
export async function saveWeeklyCheckInAction(input: unknown): Promise<WeeklyCheckInResult> {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: unknown } | undefined)?.id
  if (typeof userId !== 'string' || !userId) return { ok: false, error: 'Please sign in again.' }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true, deletedAt: true },
  })
  if (!user || !user.isActive || user.deletedAt) return { ok: false, error: 'Please sign in again.' }

  try {
    const checkIn = await saveWeeklyCheckIn(user.id, user.role, input)
    revalidatePath('/journal')
    return { ok: true, checkIn }
  } catch (err) {
    if (err instanceof CheckInValidationError) return { ok: false, error: err.message }
    console.error('[journal] weekly check-in failed', err)
    return { ok: false, error: 'We could not save your check-in. Please try again.' }
  }
}
