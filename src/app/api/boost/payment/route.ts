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
 * OWNERSHIP is checked too, which it was not. This route looked the entity up
 * by id alone, so any signed-in member with a wallet balance could boost
 * content that was not theirs. Two of the four types have no member owner at
 * all -- an events row with submittedByUserId NULL is NGO-created, and a
 * Program is an NGO programme with a budget and beneficiaries -- so a member
 * could put the organisation's own programme on HOMEPAGE_FEATURED by posting
 * its id. lib/boost/ownership.ts holds the per-type rule; admins and staff may
 * boost anything, which is how MyVow's own content gets boosted. A row that is
 * not the caller's answers 404, the same as one that does not exist, so this
 * cannot be used to confirm an id.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { payFromWallet } from '@/lib/wallet/wallet'
import { authOptions } from '@/lib/auth'
import { activeBoostPrice, isBoostPlacement } from '@/lib/pricing/boost-pricing'
import { canBoost, isWalletBoostType, type WalletBoostType } from '@/lib/boost/ownership'
import { notify } from '@/lib/notifications/notify'
import { dashboardLink } from '@/lib/notifications/links'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'

// The payable set lives in lib/boost/ownership.ts, next to the rule about who
// may boost each one, rather than being spelled a second time here.
type WalletType = WalletBoostType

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

  // A successful boost sends a billing notice (notify below).
  const limited = emailRateLimit('boost-payment', userId, EMAIL_LIMITS.memberPurchase)
  if (limited) return limited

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
  if (typeof entityId !== 'string' || !entityId || !isWalletBoostType(entityType) || !isBoostPlacement(placement)) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
  }
  const type: WalletType = entityType

  // The caller's role is read from the database rather than taken off the
  // session: the role rides in the JWT, so a downgraded account would keep
  // claiming its old role until the token refreshed, and the platform roles
  // are exactly what lets someone boost content they do not own.
  const viewer = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } })
  if (!viewer) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Before the price lookup and well before the wallet is touched.
  const permission = await canBoost({ userId, role: viewer.role }, type, entityId)
  if (permission !== 'allowed') {
    return NextResponse.json({ error: 'Content not found.' }, { status: 404 })
  }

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

    // Through notify(), so the notice carries the `billing` category that the
    // boost.activated alert is catalogued under (lib/notifications/events.ts)
    // and links the buyer to where the boost can be seen. A bare
    // notification.create row had neither: it could not be filtered in the
    // notification centre, and had nowhere to click through to. The role for
    // the link is the one already read from the database above.
    await notify({
      userId,
      category: 'billing',
      title: 'Content Boost Activated!',
      message: `Your content "${title}" has been boosted for ${price.durationDays} days.`,
      link: dashboardLink(viewer.role, 'boosting'),
    })

    return NextResponse.json({ success: true, boostedUntil, placement: price.placement, priceCents: price.priceCents })
  } catch (error) {
    console.error('Boost payment error:', error instanceof Error ? error.name : typeof error)
    return NextResponse.json({ error: 'Failed to process boost payment' }, { status: 500 })
  }
}
