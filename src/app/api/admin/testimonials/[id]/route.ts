import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const bodySchema = z.object({ decision: z.enum(['APPROVE', 'REJECT']) })

/** Staff/admin approve or reject a PENDING testimonial before it reaches the wall. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const staff = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!staff || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(staff.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  const testimonial = await prisma.testimonial.findUnique({ where: { id }, select: { id: true } })
  if (!testimonial) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const updated = await prisma.testimonial.update({
    where: { id },
    data:
      parsed.data.decision === 'APPROVE'
        ? { status: 'APPROVED', approvedAt: new Date() }
        : { status: 'REJECTED', approvedAt: null },
    select: { id: true, status: true },
  })

  return NextResponse.json({ testimonial: updated })
}
