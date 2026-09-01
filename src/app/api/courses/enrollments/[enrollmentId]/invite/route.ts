import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import crypto from 'crypto'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canInvitePartner } from '@/lib/courses/enrollment-rules'

const bodySchema = z.object({ partnerEmail: z.string().email() })

export async function POST(
  req: Request,
  { params }: { params: Promise<{ enrollmentId: string }> }
) {
  const { enrollmentId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please give a valid email address.' }, { status: 400 })
  }

  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      id: true,
      tier: true,
      purchaserSubjectId: true,
      partnerSubjectId: true,
      partnerAcceptedAt: true,
    },
  })
  if (!enrollment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  // Only the purchaser invites. The partner cannot invite a third person.
  if (!user?.subjectId || user.subjectId !== enrollment.purchaserSubjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const check = canInvitePartner(enrollment)
  if (!check.ok) {
    return NextResponse.json(
      {
        error:
          check.reason === 'SINGLE_TIER'
            ? 'This enrollment covers one person. Buy the couple tier to include a partner.'
            : 'A partner has already joined this course.',
      },
      { status: 409 }
    )
  }

  const token = crypto.randomBytes(32).toString('hex')
  await prisma.courseEnrollment.update({
    where: { id: enrollmentId },
    data: { partnerInviteEmail: parsed.data.partnerEmail, partnerInviteToken: token },
  })

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
  // The link is returned rather than emailed: wiring the mailer is a separate
  // concern, and the purchaser can pass it on directly meanwhile.
  return NextResponse.json({ inviteUrl: `${baseUrl}/courses/invite/${token}` }, { status: 201 })
}
