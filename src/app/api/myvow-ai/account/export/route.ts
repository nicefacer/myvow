import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

// GDPR-style data export: everything ChatRestore holds for a user, in one JSON download.
// Only the authenticated user can pull their own export.
export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    const userId = (session.user as any).id as string

    const [
      user,
      caseProfile,
      subscription,
      plans,
      journalEntries,
      marriageEvents,
      communityPosts,
      communityComments,
      payments,
      feedback,
      xpEvents,
      badges,
      streak,
      humanReviews,
    ] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true, email: true, firstName: true, lastName: true, phone: true,
          address: true, avatar: true, role: true, createdAt: true, updatedAt: true,
        },
      }),
      prisma.covenantCaseProfile.findUnique({ where: { userId } }),
      prisma.covenantSubscription.findUnique({ where: { userId } }),
      prisma.restorationPlan.findMany({
        where: { caseProfile: { userId } },
        include: { days: true },
      }),
      prisma.journalEntry.findMany({ where: { userId } }),
      prisma.marriageEvent.findMany({ where: { userId } }),
      prisma.covenantCommunityPost.findMany({ where: { userId } }),
      prisma.covenantCommunityComment.findMany({ where: { userId } }),
      prisma.covenantPayment.findMany({ where: { userId } }),
      prisma.chatFeedback.findMany({ where: { userId } }),
      prisma.xPEvent.findMany({ where: { userId } }),
      prisma.userBadge.findMany({ where: { userId }, include: { badge: true } }),
      prisma.streak.findUnique({ where: { userId } }),
      prisma.humanReview.findMany({ where: { caseProfile: { userId } } }),
    ])

    const payload = {
      exportedAt: new Date().toISOString(),
      format: 'myvow-user-export-v1',
      user,
      caseProfile,
      subscription,
      restorationPlans: plans,
      journalEntries,
      marriageEvents,
      communityPosts,
      communityComments,
      payments,
      chatFeedback: feedback,
      gamification: { streak, xpEvents, badges },
      humanReviews,
    }

    const filename = `myvow-export-${userId}-${Date.now()}.json`
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        'content-type': 'application/json',
        'content-disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (err) {
    console.error('[account/export GET]', err)
    return NextResponse.json({ error: 'internal_error' }, { status: 500 })
  }
}
