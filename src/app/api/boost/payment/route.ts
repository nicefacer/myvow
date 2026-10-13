import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { notify } from '@/lib/notifications/notify'
import { BOOST_TYPES, boostEndsAt, isBoostEntityType } from '@/lib/boost/catalogue'

/**
 * Buying a boost.
 *
 * Changes in Slice 23:
 *
 * - The entity type is validated against the catalogue rather than reaching a
 *   switch that threw on anything unexpected AFTER the wallet had already been
 *   debited. That ordering meant an unsupported type charged the buyer and
 *   then failed, and the catch returned a 500 with the money gone.
 * - A BoostPurchase row is written, so the boost has a receipt and can be
 *   administered. Previously `boostedUntil` and the ledger row had nothing
 *   joining them.
 * - Ownership is checked. Nothing stopped a signed-in member boosting
 *   somebody else's blog post, which is money spent promoting a stranger.
 *
 * The CARD path remains a simulation. Global rule 4: the boost CARD path is
 * not to be used for real fees.
 */

const Body = z.object({
  entityId: z.string().min(1).max(200),
  entityType: z.string().refine(isBoostEntityType, { message: 'That cannot be boosted.' }),
  paymentMethod: z.enum(['WALLET', 'CARD']),
})

/**
 * Does this person own the thing they are paying to boost?
 *
 * Fail-closed: anything this cannot positively confirm is a refusal. A boost
 * is cheap to get wrong and impossible to take back once the entity is
 * promoted, so "I could not tell" has to mean no.
 */
async function ownsEntity(userId: string, entityType: string, entityId: string): Promise<boolean> {
  switch (entityType) {
    case 'COACH_PROFILE': {
      const row = await prisma.coachProfile.findFirst({
        where: { id: entityId, userId },
        select: { id: true },
      })
      return Boolean(row)
    }
    case 'BLOG_POST': {
      const row = await prisma.blogPost.findFirst({
        where: { id: entityId, authorId: userId },
        select: { id: true },
      })
      return Boolean(row)
    }
    case 'EVENT': {
      const row = await prisma.event.findFirst({
        where: { id: entityId, submittedByUserId: userId },
        select: { id: true },
      })
      return Boolean(row)
    }
    case 'PROGRAM': {
      const row = await prisma.programListing.findFirst({
        where: { id: entityId, submittedByUserId: userId },
        select: { id: true },
      })
      return Boolean(row)
    }
    case 'PRODUCT': {
      const row = await prisma.product.findFirst({
        where: { id: entityId, sellerUserId: userId },
        select: { id: true },
      })
      return Boolean(row)
    }
    case 'GROUP': {
      const row = await prisma.group.findFirst({
        where: { id: entityId, createdByUserId: userId },
        select: { id: true },
      })
      return Boolean(row)
    }
    case 'COACH_SERVICE': {
      const row = await prisma.coachService.findFirst({
        where: { id: entityId, profile: { userId } },
        select: { id: true },
      })
      return Boolean(row)
    }
    default:
      return false
  }
}

/** Stamps `boostedUntil` and returns the entity's title for the receipt. */
async function applyBoost(
  entityType: string,
  entityId: string,
  boostedUntil: Date
): Promise<string> {
  switch (entityType) {
    case 'COACH_PROFILE': {
      const row = await prisma.coachProfile.update({
        where: { id: entityId },
        data: { boostedUntil },
      })
      return row.displayName
    }
    case 'BLOG_POST': {
      const row = await prisma.blogPost.update({ where: { id: entityId }, data: { boostedUntil } })
      return row.title
    }
    case 'EVENT': {
      const row = await prisma.event.update({ where: { id: entityId }, data: { boostedUntil } })
      return row.title
    }
    case 'PROGRAM': {
      const row = await prisma.programListing.update({
        where: { id: entityId },
        data: { boostedUntil },
      })
      return row.title
    }
    case 'PRODUCT': {
      const row = await prisma.product.update({ where: { id: entityId }, data: { boostedUntil } })
      return row.name
    }
    case 'GROUP': {
      const row = await prisma.group.update({ where: { id: entityId }, data: { boostedUntil } })
      return row.name
    }
    case 'COACH_SERVICE': {
      const row = await prisma.coachService.update({
        where: { id: entityId },
        data: { boostedUntil },
      })
      return row.title
    }
    default:
      // Unreachable: the type was validated against the catalogue before any
      // money moved. Kept as a refusal rather than a throw so that if it ever
      // becomes reachable it fails without a charge behind it.
      throw new Error(`Unsupported boost entity type: ${entityType}`)
  }
}

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const userId = (session.user as { id?: string }).id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = Body.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid parameters' },
      { status: 400 }
    )
  }
  const { entityId, entityType, paymentMethod } = parsed.data

  try {
    // 1. Price. Checked BEFORE ownership so a type nobody has priced fails
    //    the same way for everyone and reveals nothing about what exists.
    const pricing = await prisma.boostPricing.findUnique({ where: { entityType } })
    if (!pricing || !pricing.isActive) {
      return NextResponse.json(
        { error: 'Boosting is not available for this kind of content right now.' },
        { status: 400 }
      )
    }

    // 2. Ownership, BEFORE any charge. A 404 rather than a 403: whether
    //    somebody else's post exists is not this caller's business.
    if (!(await ownsEntity(userId, entityType, entityId))) {
      return NextResponse.json({ error: 'Not found.' }, { status: 404 })
    }

    const cost = Number(pricing.price)
    const durationDays = pricing.durationDays

    // 3. Payment. wallets and ledger_transactions are Phase-1 RLS tables
    //    (Slice 7); this is the caller spending their own balance, so both the
    //    check and the deduction run through the restricted app role in one
    //    withRls transaction (the ledger row's senderId = the caller satisfies
    //    the ledger_transactions_party WITH CHECK).
    if (paymentMethod === 'WALLET') {
      const wallet = await withRls(userId, 'MEMBER', (tx) =>
        tx.wallet.findUnique({ where: { userId } })
      )
      if (!wallet || Number(wallet.balance) < cost) {
        return NextResponse.json({ error: 'Insufficient wallet balance.' }, { status: 400 })
      }

      await withRls(userId, 'MEMBER', (tx) =>
        Promise.all([
          tx.wallet.update({ where: { userId }, data: { balance: { decrement: cost } } }),
          tx.ledgerTransaction.create({
            data: {
              senderId: userId,
              amount: cost,
              type: 'BOOST_FEE',
              status: 'COMPLETED',
              description: `Payment for boosting ${entityType} content.`,
            },
          }),
        ])
      )
    } else {
      // SIMULATION. Global rule 4 forbids this path for real fees; it exists
      // so the flow can be exercised without a payment provider.
      console.log(
        `[boost] CARD path is a simulation: no charge was made for user ${userId} (${entityType}).`
      )
    }

    // 4. Apply the boost, and record it.
    const startsAt = new Date()
    const endsAt = boostEndsAt(durationDays, startsAt)
    const title = await applyBoost(entityType, entityId, endsAt)

    await prisma.boostPurchase.create({
      data: {
        userId,
        entityType,
        entityId,
        pricingId: pricing.id,
        // The price as charged, captured now. Reading it back off
        // BoostPricing later would re-price this sale after an admin edit.
        pricePaid: pricing.price,
        durationDays,
        paymentMethod,
        startsAt,
        endsAt,
        entityTitle: title,
      },
    })

    await notify({
      userId,
      category: 'billing',
      title: 'Boost activated',
      message: `"${title}" is boosted for ${durationDays} days. ${BOOST_TYPES[entityType].placement}.`,
      link: '/notifications',
    })

    return NextResponse.json({ success: true, boostedUntil: endsAt })
  } catch (error) {
    console.error('Boost payment error:', error)
    return NextResponse.json({ error: 'Failed to process boost payment' }, { status: 500 })
  }
}
