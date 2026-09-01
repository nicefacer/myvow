import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { hasCurrentBadge } from '@/lib/training/records'
import { credentialWording } from '@/lib/training/credential'

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  const counselor = user
    ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
    : null
  if (!counselor) return NextResponse.json({ error: 'Not a counselor' }, { status: 403 })

  const records = await prisma.counselorTrainingRecord.findMany({
    where: { counselorId: counselor.id },
    orderBy: { completedAt: 'desc' },
    select: {
      id: true,
      completedAt: true,
      expiresAt: true,
      contactHoursAtCompletion: true,
      accreditingBodyAtCompletion: true,
      credentialLabelAtCompletion: true,
      course: { select: { title: true } },
    },
  })

  return NextResponse.json({
    badgeCurrent: hasCurrentBadge(records, new Date()),
    records: records.map((r) => ({
      id: r.id,
      courseTitle: r.course.title,
      completedOn: r.completedAt.toISOString().slice(0, 10),
      expiresOn: r.expiresAt ? r.expiresAt.toISOString().slice(0, 10) : null,
      contactHours: r.contactHoursAtCompletion ? Number(r.contactHoursAtCompletion) : null,
      // The snapshot, not the live course. What this completion actually was.
      credentialWording: credentialWording(r.credentialLabelAtCompletion),
      accreditingBody: r.accreditingBodyAtCompletion,
    })),
  })
}
