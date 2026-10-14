/**
 * POST /api/boost/payment -- boost content by paying from the caller's
 * MyVow wallet (spec 6.4).
 *
 * WALLET ONLY -- the user's fiat wallet (src/lib/wallet/wallet.ts). This route used to accept paymentMethod 'CARD', which took no
 * money at all: it logged "[Payoneer Simulation] Successfully charged ..." and
 * granted the boost, so anyone could obtain a paid placement for free. That
 * branch is gone. Card payment goes through the Stripe promotion_fee rail
 * (POST /api/checkout with type 'promotion'), which is real.
 *
 * The price is the admin-set BoostPricing row for (entityType, placement) --
 * the same table the Stripe rail reads -- and the boost is refused when no
 * active row exists. The content is checked to exist BEFORE the wallet is
 * charged, so a bad id can no longer take money and then fail.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { payFromWallet } from '@/lib/wallet/wallet'
import { authOptions } from '@/lib/auth'
import { activeBoostPrice, isBoostPlacement } from '@/lib/pricing/boost-pricing'

const WALLET_TYPES = ['BLOG_POST', 'EVENT', 'PRODUCT', 'PROGRAM'] as const
type WalletType = (typeof WALLET_TYPES)[number]

async function entityTitle(entityType: WalletType, entityId: string): Promise<string | null> {
  switch (entityType) {
    case 'BLOG_POST':
      return (await prisma.blogPost.findUnique({ where: { id: entityId }, select: { title: true } }))?.title ?? null
    case 'EVENT':
      return (await prisma.event.findUnique({ where: { id: entityId }, select: { title: true } }))?.title ?? null
    case 'PRODUCT':
      return (await prisma.product.findUnique({ where: { id: entityId }, select: { name: true } }))?.name ?? null
    case 'PROGRAM':
      return (await prisma.program.findUnique({ where: { id: entityId }, select: { name: true } }))?.name ?? null
  }
}

async function applyBoost(entityType: WalletType, entityId: string, boostedUntil: Date) {
  switch (entityType) {
    case 'BLOG_POST':
      return prisma.blogPost.update({ where: { id: entityId }, data: { boostedUntil } })
    case 'EVENT':
      return prisma.event.update({ where: { id: entityId }, data: { boostedUntil } })
    case 'PRODUCT':
      return prisma.product.update({ where: { id: entityId }, data: { boostedUntil } })
    case 'PROGRAM':
      return prisma.program.update({ where: { id: entityId }, data: { boostedUntil } })
  }
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: unknown } | undefined)?.id
  if (typeof userId !== 'string' || !userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const entityId = body?.entityId
  const entityType = body?.entityType
  const placement = body?.placement ?? 'DIRECTORY_TOP'
  const paymentMethod = body?.paymentMethod ?? 'WALLET'

  if (paymentMethod !== 'WALLET') {
    return NextResponse.json(
      { error: 'This route takes wallet payments only. Pay by card through checkout.' },
      { status: 400 }
    )
  }
  if (typeof entityId !== 'string' || !entityId || !(WALLET_TYPES as readonly unknown[]).includes(entityType) || !isBoostPlacement(placement)) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
  }
  const type = entityType as WalletType

  const price = await activeBoostPrice(type, placement)
  if (!price) {
    return NextResponse.json({ error: 'Boosting is not offered for this content and placement.' }, { status: 409 })
  }
  const title = await entityTitle(type, entityId)
  if (title === null) return NextResponse.json({ error: 'Content not found.' }, { status: 404 })

  try {
    // Owner decision 2026-10-14: the user's fiat wallet (the append-only
    // ledger their earnings land in) pays, under the same lock as withdrawals.
    // It replaces the old stored `wallets` balance, which nothing ever credited.
    const charged = await payFromWallet(userId, price.priceCents, `Boost: ${type.toLowerCase().replace('_', ' ')}, ${price.durationDays} days`)
    if (!charged) return NextResponse.json({ error: 'Insufficient wallet balance.' }, { status: 400 })

    const boostedUntil = new Date(Date.now() + price.durationDays * 86_400_000)
    await applyBoost(type, entityId, boostedUntil)

    await prisma.notification.create({
      data: {
        userId,
        type: 'system',
        title: 'Content Boost Activated!',
        message: `Your content "${title}" has been boosted for ${price.durationDays} days.`,
      },
    })

    return NextResponse.json({ success: true, boostedUntil, placement: price.placement, priceCents: price.priceCents })
  } catch (error) {
    console.error('Boost payment error:', error instanceof Error ? error.name : typeof error)
    return NextResponse.json({ error: 'Failed to process boost payment' }, { status: 500 })
  }
}
