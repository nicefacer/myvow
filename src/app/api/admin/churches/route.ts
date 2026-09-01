import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'

const bodySchema = z.object({
  name: z.string().min(2).max(200),
  slug: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Lowercase letters, numbers and hyphens only.'),
  city: z.string().max(120).optional(),
  region: z.string().max(120).optional(),
  country: z.string().length(2).optional(),
  contactEmail: z.string().email().optional(),
  /** The first administrator. Churches arrive through a sales conversation. */
  adminEmail: z.string().email(),
})

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  const admin = await prisma.user.findUnique({
    where: { email: parsed.data.adminEmail },
    select: { id: true },
  })
  if (!admin) {
    return NextResponse.json(
      { error: 'No MyVow account found for that administrator email.' },
      { status: 404 }
    )
  }

  try {
    const church = await prisma.$transaction(async (tx) => {
      const created = await tx.church.create({
        data: {
          name: parsed.data.name,
          slug: parsed.data.slug,
          city: parsed.data.city ?? null,
          region: parsed.data.region ?? null,
          country: parsed.data.country ?? null,
          contactEmail: parsed.data.contactEmail ?? null,
        },
        select: { id: true, slug: true },
      })
      // The first admin is active immediately: they are the person the sale
      // was made to, and somebody has to be able to invite everyone else.
      await tx.churchMembership.create({
        data: {
          churchId: created.id,
          userId: admin.id,
          role: 'ADMIN',
          status: 'ACTIVE',
          invitedByUserId: user.id,
          acceptedAt: new Date(),
        },
      })
      return created
    })
    return NextResponse.json(church, { status: 201 })
  } catch {
    return NextResponse.json({ error: 'That slug is already taken.' }, { status: 409 })
  }
}
