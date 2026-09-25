import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getOrCreateReferralLinks } from '@/lib/referrals'

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'

/**
 * The signed-in member's own invite link (Slice 5 item 1). Reuses the
 * ambassador referral-link machinery (src/lib/referrals.ts) unchanged --
 * getOrCreateReferralLinks has never actually been ambassador-only, it just
 * was only ever called from the ambassador dashboard before this.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [link] = await getOrCreateReferralLinks(user.id)
  const url = `${BASE_URL}/r/${link.code}`

  return NextResponse.json({
    code: link.code,
    url,
    clicks: link.clicks,
    conversions: link.conversions,
  })
}
