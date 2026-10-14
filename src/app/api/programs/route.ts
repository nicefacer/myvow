import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

/**
 * GET /api/programs — the PUBLISHED member-submitted program directory
 * (ProgramListing), boosted ones first. Distinct from the NGO-internal
 * `Program` model, which this route does not touch.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10) || 20))

  const where = { status: 'PUBLISHED' as const }
  const [listings, total] = await Promise.all([
    prisma.programListing.findMany({
      where,
      orderBy: [{ boostedUntil: 'desc' }, { createdAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true, title: true, slug: true, description: true, category: true,
        website: true, contactInfo: true, boostedUntil: true, createdAt: true,
      },
    }),
    prisma.programListing.count({ where }),
  ])

  return NextResponse.json({ listings, total, page, totalPages: Math.ceil(total / limit) })
}
