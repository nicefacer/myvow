import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { BOOST_TYPES, isBoostEntityType } from '@/lib/boost/catalogue'
import { groupByType, listBoostableEntities } from '@/lib/boost/mine'

/**
 * The boost store, for a signed-in person's own settings page.
 *
 * Returns the ACTIVE catalogue, this person's boostable things, their wallet
 * balance, and the boosts they have already bought. Everything is scoped to
 * the caller: there is no id parameter, so there is nothing to tamper with.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const [pricing, entities, wallet, purchases] = await Promise.all([
      prisma.boostPricing.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { entityType: 'asc' }],
      }),
      listBoostableEntities(user.id),
      // wallets is a Phase-1 RLS table (Slice 7); this is the caller reading
      // their own balance, so it goes through the restricted app role.
      withRls(user.id, user.role, (tx) => tx.wallet.findUnique({ where: { userId: user.id } })).catch(
        () => null
      ),
      prisma.boostPurchase.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          entityType: true,
          entityTitle: true,
          pricePaid: true,
          currency: true,
          endsAt: true,
          status: true,
        },
      }),
    ])

    // An active price for a type no longer in the catalogue is not offered:
    // buying it would take money and do nothing. The admin page surfaces
    // those separately so they can be withdrawn.
    const catalogue = pricing
      .filter((row) => isBoostEntityType(row.entityType))
      .map((row) => ({
        entityType: row.entityType,
        label: row.label?.trim() || BOOST_TYPES[row.entityType as keyof typeof BOOST_TYPES].label,
        description: row.description,
        placement: BOOST_TYPES[row.entityType as keyof typeof BOOST_TYPES].placement,
        // A decimal string: a float round trip here would lose cents.
        price: row.price.toString(),
        durationDays: row.durationDays,
      }))

    return NextResponse.json({
      catalogue,
      groups: groupByType(entities),
      walletBalance: wallet ? wallet.balance.toString() : '0.00',
      purchases: purchases.map((row) => ({
        ...row,
        pricePaid: row.pricePaid.toString(),
        endsAt: row.endsAt.toISOString(),
      })),
    })
  } catch (error) {
    console.error('[boost-store] read failed', error)
    return NextResponse.json({ error: 'Could not load the boost store' }, { status: 500 })
  }
}
