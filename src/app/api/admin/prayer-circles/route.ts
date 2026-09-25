import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const bodySchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().min(5).max(1000),
  leaderUserId: z.string().optional(),
})

/**
 * Staff-only: create a Prayer Circle. Creation IS the vetting for this
 * MVP -- only staff can create one, so every published circle is by
 * definition staff-curated. A leader may be assigned (must have a MyVow
 * account); left unset, MyVow staff leads by default.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const staff = await prisma.user.findUnique({ where: { email: session.user.email }, select: { role: true } })
  if (!staff || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(staff.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  }

  const circle = await prisma.prayerCircle.create({
    data: {
      name: parsed.data.name,
      description: parsed.data.description,
      leaderUserId: parsed.data.leaderUserId,
      isPublished: true,
    },
  })

  return NextResponse.json({ circle }, { status: 201 })
}

/** Staff-only: list every circle (published or not) for the admin console. */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const staff = await prisma.user.findUnique({ where: { email: session.user.email }, select: { role: true } })
  if (!staff || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(staff.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const circles = await prisma.prayerCircle.findMany({
    orderBy: { createdAt: 'desc' },
    include: { leader: { select: { displayName: true } }, _count: { select: { memberships: true } } },
  })

  return NextResponse.json({ circles })
}
