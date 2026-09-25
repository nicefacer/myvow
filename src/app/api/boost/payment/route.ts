import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const userId = (session.user as any).id
  const { entityId, entityType, paymentMethod } = await request.json()

  if (!entityId || !entityType || !['WALLET', 'CARD'].includes(paymentMethod)) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 })
  }

  try {
    // 1. Fetch pricing
    const pricing = await prisma.boostPricing.findFirst({
      where: { entityType }
    })

    if (!pricing) {
      return NextResponse.json({ error: 'Boosting is not configured for this content type.' }, { status: 400 })
    }

    const cost = Number(pricing.price)
    const durationDays = pricing.durationDays

    // 2. Process Payment
    // wallets and ledger_transactions are Phase-1 RLS tables (Slice 7); this
    // is the caller spending their own wallet balance, so both the balance
    // check and the deduction run through the restricted app role, in one
    // withRls transaction (the ledger row's senderId = the caller satisfies
    // the ledger_transactions_party WITH CHECK).
    if (paymentMethod === 'WALLET') {
      const wallet = await withRls(userId, 'MEMBER', (tx) => tx.wallet.findUnique({ where: { userId } }))

      if (!wallet || Number(wallet.balance) < cost) {
        return NextResponse.json({ error: 'Insufficient wallet balance.' }, { status: 400 })
      }

      // Perform deduction in a transaction
      await withRls(userId, 'MEMBER', (tx) =>
        Promise.all([
          tx.wallet.update({
            where: { userId },
            data: { balance: { decrement: cost } }
          }),
          tx.ledgerTransaction.create({
            data: {
              senderId: userId,
              amount: cost,
              type: 'BOOST_FEE',
              status: 'COMPLETED',
              description: `Payment for boosting ${entityType} content.`,
            }
          })
        ])
      )
    } else if (paymentMethod === 'CARD') {
      // Simulate Payoneer/Card success
      console.log(`[Payoneer Simulation] Successfully charged $${cost} to user ${userId} for boosting ${entityType}.`)
    }

    // 3. Update boostedUntil on the entity
    const boostExpiry = new Date()
    boostExpiry.setDate(boostExpiry.getDate() + durationDays)

    let title = ''

    switch (entityType) {
      case 'BLOG_POST':
        const b = await prisma.blogPost.update({ where: { id: entityId }, data: { boostedUntil: boostExpiry } })
        title = b.title
        break
      case 'EVENT':
        const e = await prisma.event.update({ where: { id: entityId }, data: { boostedUntil: boostExpiry } })
        title = e.title
        break
      case 'PRODUCT':
        const p = await prisma.product.update({ where: { id: entityId }, data: { boostedUntil: boostExpiry } })
        title = p.name
        break
      case 'PROGRAM':
        const pr = await prisma.program.update({ where: { id: entityId }, data: { boostedUntil: boostExpiry } })
        title = pr.name
        break
      default:
        throw new Error('Unsupported entity type')
    }

    // 4. Send Notification
    await prisma.notification.create({
      data: {
        userId,
        type: 'system',
        title: 'Content Boost Activated!',
        message: `Your content "${title}" has been successfully boosted for ${durationDays} days.`,
      }
    })

    return NextResponse.json({ success: true, boostedUntil: boostExpiry })
  } catch (error) {
    console.error('Boost payment error:', error)
    return NextResponse.json({ error: 'Failed to process boost payment' }, { status: 500 })
  }
}
