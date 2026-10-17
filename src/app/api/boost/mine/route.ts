/**
 * GET /api/boost/mine -- the signed-in member's own boostable content and
 * their wallet balance, for the boost store in Settings.
 *
 * Own rows only: every query in listMyBoostable is scoped to the caller's
 * userId. The balance comes back with it so the store can say what a boost
 * would cost against what they have, rather than finding out at checkout.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { listMyBoostable } from '@/lib/boost/mine'
import { walletBalance } from '@/lib/wallet/wallet'

export const dynamic = 'force-dynamic'

export async function GET() {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: unknown } | undefined)?.id
  if (typeof userId !== 'string' || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const [rows, balance] = await Promise.all([listMyBoostable(userId), walletBalance(userId)])
  return NextResponse.json({ rows, availableCents: balance.availableCents })
}
