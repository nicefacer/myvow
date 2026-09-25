import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/** The signed-in caller's own event registrations, newest first. */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = session.user as any

  const registrations = await prisma.eventRegistration.findMany({
    where: { email: user.email },
    orderBy: { createdAt: 'desc' },
    include: { event: { select: { title: true, slug: true, startDate: true, location: true } } },
  })

  return NextResponse.json({ registrations })
}
