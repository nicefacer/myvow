import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function POST(req: NextRequest) {
  try {
    const { userId, summary } = await req.json()

    if (!userId || !summary) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    // Find the case profile
    const caseProfile = await prisma.covenantCaseProfile.findUnique({
      where: { userId }
    })

    if (!caseProfile) {
      return NextResponse.json({ error: 'Case profile not found' }, { status: 404 })
    }

    const review = await prisma.humanReview.create({
      data: {
        caseProfileId: caseProfile.id,
        status: 'PENDING',
        submittedSummary: summary
      }
    })

    return NextResponse.json(review)
  } catch (error) {
    console.error('[request-review] error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
