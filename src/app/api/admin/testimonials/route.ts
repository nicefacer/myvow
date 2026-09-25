import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/** The staff moderation queue: PENDING testimonials, oldest first. */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const staff = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { role: true },
  })
  if (!staff || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(staff.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const testimonials = await prisma.testimonial.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      authorDisplayName: true,
      title: true,
      body: true,
      imageUrl: true,
      moderationFlag: true,
      createdAt: true,
    },
  })

  return NextResponse.json({ testimonials })
}
