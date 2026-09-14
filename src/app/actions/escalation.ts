'use server'

import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { priorityFor, dueAtFor } from '@/lib/reviews/priority'


export async function requestHumanReview(caseId: string, summary: string) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) throw new Error("Unauthorized")

  const user = await prisma.user.findUnique({
    where: { email: session.user.email }
  })
  if (!user) throw new Error("User not found")

  // Verify the case belongs to the user
  const caseProfile = await prisma.covenantCaseProfile.findUnique({
    where: { id: caseId }
  })

  if (!caseProfile || caseProfile.userId !== user.id) {
    throw new Error("Case not found or unauthorized")
  }

  // Create the human review request.
  // Case ownership is captured via caseProfile.userId — no separate userId on HumanReview.
  // reviewerId stays null until a staff member claims the review.
  //
  // The queue position is read from the assistant's own assessment of this case
  // and frozen onto the row, so a reviewer working the list top-down meets the
  // people in danger first rather than the people who asked first.
  const priority = priorityFor(caseProfile)
  const askedAt = new Date()

  await prisma.humanReview.create({
    data: {
      caseProfileId: caseId,
      submittedSummary: summary,
      status: 'PENDING',
      priority,
      createdAt: askedAt,
      dueAt: dueAtFor(priority, askedAt)
    }
  })
}
