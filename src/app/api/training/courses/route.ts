import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { credentialLabel, credentialWording } from '@/lib/training/credential'

/**
 * The training catalogue, for counselors.
 *
 * Every course carries its computed credential label rather than any stored
 * marketing string, so an unaccredited course cannot be listed as continuing
 * education even by mistake.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const courses = await prisma.course.findMany({
    where: { isPublished: true, audience: 'PROVIDER' },
    orderBy: { title: 'asc' },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      singlePriceCents: true,
      currency: true,
      contactHours: true,
      validityMonths: true,
      accreditingBody: true,
      accreditationProviderNumber: true,
      _count: { select: { modules: true } },
    },
  })

  return NextResponse.json({
    courses: courses.map((c) => {
      const label = credentialLabel(c)
      return {
        id: c.id,
        slug: c.slug,
        title: c.title,
        description: c.description,
        priceCents: c.singlePriceCents,
        currency: c.currency,
        moduleCount: c._count.modules,
        contactHours: c.contactHours ? Number(c.contactHours) : null,
        validityMonths: c.validityMonths,
        credentialLabel: label,
        credentialWording: credentialWording(label),
        // Only present when it is real; the catalogue must never imply one.
        accreditingBody: label === 'CONTINUING_EDUCATION' ? c.accreditingBody : null,
      }
    }),
  })
}
