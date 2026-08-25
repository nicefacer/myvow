import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    // Only STAFF or ADMIN or SUPER_ADMIN
    if (!session || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes((session.user as any)?.role)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const escalations = await prisma.covenantCaseProfile.findMany({
      where: {
        escalationStatus: { not: null }
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        user: {
          select: { firstName: true, lastName: true, email: true }
        }
      }
    })

    return NextResponse.json(escalations)
  } catch (error) {
    console.error('[escalations] GET error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes((session.user as any)?.role)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { caseProfileId, status } = await req.json()

    if (!caseProfileId || !status) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    const updatedProfile = await prisma.covenantCaseProfile.update({
      where: { id: caseProfileId },
      data: { escalationStatus: status }
    })

    return NextResponse.json(updatedProfile)
  } catch (error) {
    console.error('[escalations] PATCH error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
