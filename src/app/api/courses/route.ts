import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

/** Public catalogue. Unpublished courses are never listed. */
export async function GET() {
  const courses = await prisma.course.findMany({
    // Provider training is professional material and must not appear in the
    // catalogue couples browse.
    where: { isPublished: true, audience: 'CLIENT' },
    orderBy: { title: 'asc' },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      singlePriceCents: true,
      couplePriceCents: true,
      currency: true,
      _count: { select: { modules: true } },
    },
  })
  return NextResponse.json({ courses })
}
