import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { clientIpFrom } from '@/lib/client-headers'

const bodySchema = z.object({
  recipientName: z.string().min(2).max(150),
  recipientEmail: z.string().email(),
})

/**
 * Authorizes one send to a named minister.
 *
 * The couple names the recipient at the moment of naming them, and the row is
 * the record of what they authorized. Nothing is ever sent to anybody they did
 * not name here -- there is no stored "their church" to fall back on, by
 * design.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ certificateId: string }> }
) {
  const { certificateId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please give your minister’s name and email address.' },
      { status: 400 }
    )
  }

  const certificate = await prisma.certificate.findUnique({
    where: { id: certificateId },
    select: {
      id: true,
      enrollment: { select: { purchaserSubjectId: true, partnerSubjectId: true } },
    },
  })
  if (!certificate) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  const owns =
    user?.subjectId === certificate.enrollment.purchaserSubjectId ||
    (certificate.enrollment.partnerSubjectId !== null &&
      user?.subjectId === certificate.enrollment.partnerSubjectId)
  if (!owns || !user?.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const delivery = await prisma.certificateDelivery.create({
    data: {
      certificateId: certificate.id,
      recipientName: parsed.data.recipientName,
      recipientEmail: parsed.data.recipientEmail,
      authorizedBySubjectId: user.subjectId,
      ipAddress: clientIpFrom(req.headers),
    },
    select: { id: true, recipientName: true, recipientEmail: true, authorizedAt: true },
  })

  return NextResponse.json(delivery, { status: 201 })
}
