import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_mock', {
  apiVersion: '2023-10-16' as any,
})

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { tier } = await req.json()

    if (!tier) {
      return NextResponse.json({ error: 'Tier is required' }, { status: 400 })
    }

    // Map tiers to prices (in a real app, these would be actual Stripe Price IDs)
    let priceId = ''
    if (tier === 'STANDER') {
      priceId = process.env.STRIPE_PRICE_STANDER || 'price_mock_stander'
    } else if (tier === 'MIRACLE') {
      priceId = process.env.STRIPE_PRICE_MIRACLE || 'price_mock_miracle'
    } else {
      return NextResponse.json({ error: 'Invalid tier' }, { status: 400 })
    }

    // In a real implementation, you'd create a Stripe Checkout session:
    /*
    const checkoutSession = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [{ price: priceId, quantity: 1 }],
      mode: 'subscription',
      success_url: `${process.env.NEXT_PUBLIC_APP_URL}/myvow-ai/chat?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/myvow-ai/chat`,
      client_reference_id: (session.user as any).id,
      customer_email: session.user.email,
    })
    return NextResponse.json({ url: checkoutSession.url })
    */

    // For MVP demonstration / local dev without a real Stripe account hooked up yet:
    return NextResponse.json({ 
      url: `/payment-mock-redirect?tier=${tier}&userId=${(session.user as any).id}` 
    })

  } catch (error) {
    console.error('[stripe-checkout] error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
