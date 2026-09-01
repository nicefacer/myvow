import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { acceptPartnerInvite } from '@/lib/courses/enrollment'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) {
    return NextResponse.json({ error: 'Account is not provisioned' }, { status: 409 })
  }

  try {
    const { enrollmentId } = await acceptPartnerInvite({ token, subjectId: user.subjectId })
    return NextResponse.json({ enrollmentId })
  } catch {
    // One message for an unknown, used or ineligible token, so a forwarded
    // link reveals nothing about which enrollments exist.
    return NextResponse.json({ error: 'That invitation is no longer valid.' }, { status: 409 })
  }
}
