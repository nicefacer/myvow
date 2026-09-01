import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

/** Public catalogue. Unpublished courses are never listed. */
export async function GET() {
  const courses = await prisma.course.findMany({
    where: { isPublished: true },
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
