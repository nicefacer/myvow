import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes((session.user as any)?.role)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const reviews = await prisma.humanReview.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        caseProfile: {
          include: {
            user: { select: { firstName: true, lastName: true, email: true } }
          }
        },
        reviewer: {
          select: { firstName: true, lastName: true }
        }
      }
    })

    return NextResponse.json(reviews)
  } catch (error) {
    console.error('[reviews] GET error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes((session.user as any)?.role)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { reviewId, reviewerFeedback } = await req.json()

    if (!reviewId || !reviewerFeedback) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    // This route answers a case in a single action: the staff member reads it
    // and writes their feedback in one request, so the moment it was claimed
    // and the moment it was completed are genuinely the same moment. Both
    // timestamps are written because the status enum's CHECK requires a
    // completed row to name its reviewer and say when it finished -- a row that
    // set the status alone would be rejected by the database rather than
    // quietly becoming a case answerable by nobody.
    const answeredAt = new Date()

    const updatedReview = await prisma.humanReview.update({
      where: { id: reviewId },
      data: {
        status: 'COMPLETED',
        claimedAt: answeredAt,
        completedAt: answeredAt,
        reviewerFeedback,
        reviewerId: (session.user as any).id
      }
    })

    return NextResponse.json(updatedReview)
  } catch (error) {
    console.error('[reviews] POST error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
