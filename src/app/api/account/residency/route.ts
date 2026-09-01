import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { regionForCountry, requiresLocalResidency } from '@/lib/residency/regions'

/**
 * Corrects where somebody says they are.
 *
 * The region is recomputed here, never accepted from the request -- a user
 * declares a country, not a datacenter.
 *
 * Nothing moves as a result. Until a second deployment exists there is nowhere
 * to move it, and the response says so plainly rather than letting a changed
 * region read as data having relocated.
 */
export async function PUT(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await req.json().catch(() => null)
  const raw = (body as { residencyCountry?: unknown } | null)?.residencyCountry

  if (typeof raw !== 'string' || !/^[A-Za-z]{2}$/.test(raw.trim())) {
    return NextResponse.json({ error: 'Use a two-letter country code' }, { status: 400 })
  }

  const residencyCountry = raw.trim().toUpperCase()
  const dataRegion = regionForCountry(residencyCountry)

  await prisma.user.update({
    where: { email: session.user.email },
    data: { residencyCountry, dataRegion },
  })

  return NextResponse.json({
    residencyCountry,
    dataRegion,
    // Said outright so nobody reads a region change as a data migration.
    dataMoved: false,
    localResidencyExpected: requiresLocalResidency(residencyCountry),
  })
}
