/**
 * GET /api/boost/pricing?entityType=EVENT -- the placements an admin has
 * priced for one content type, cheapest first (spec 6.4). Signed-in members
 * read it to choose a boost; only ACTIVE prices are listed, so nothing is
 * offered that checkout would refuse.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { boostOptionsFor, isBoostableType, PLACEMENT_LABEL } from '@/lib/pricing/boost-pricing'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const entityType = new URL(req.url).searchParams.get('entityType')
  if (!isBoostableType(entityType)) return NextResponse.json({ error: 'Unknown content type' }, { status: 400 })
  const options = (await boostOptionsFor(entityType)).map((o) => ({
    placement: o.placement,
    label: PLACEMENT_LABEL[o.placement],
    priceCents: o.priceCents,
    durationDays: o.durationDays,
  }))
  return NextResponse.json({ options })
}
