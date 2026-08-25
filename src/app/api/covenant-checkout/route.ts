import { NextRequest, NextResponse } from 'next/server'
import { PrismaClient } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { v4 as uuidv4 } from 'uuid'

const prisma = new PrismaClient()

const PLAN_PRICES: Record<string, number> = {
  '7_DAY_PASS': 9.99,
  'MONTHLY': 24.99,
  'PREMIUM': 49.00
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email }
    })
    
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const body = await request.json()
    const { planType } = body

    if (!PLAN_PRICES[planType]) {
      return NextResponse.json({ error: 'Invalid plan type' }, { status: 400 })
    }

    const transactionId = `mock_tx_${uuidv4()}`
    
    // Create pending payment
    const payment = await prisma.covenantPayment.create({
      data: {
        userId: user.id,
        amount: PLAN_PRICES[planType],
        currency: 'USD',
        paymentMethod: 'STRIPE_MOCK',
        transactionId,
        status: 'PENDING',
        description: `Payment for ${planType} plan`
      }
    })

    // Create pending subscription
    await prisma.covenantSubscription.create({
      data: {
        userId: user.id,
        planType,
        status: 'PENDING',
        stripeSubId: `mock_sub_${uuidv4()}`
      }
    })

    // Redirect to mock payment processor (client side)
    return NextResponse.json({ 
      url: `/payment-mock-redirect?txId=${transactionId}&plan=${planType}` 
    })

  } catch (error) {
    console.error('Checkout error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
