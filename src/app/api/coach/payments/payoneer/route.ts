import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {
    const { plan, price } = await request.json()

    // 1. Retrieve user session (Mocked)
    // const user = await getUser()

    // 2. Call Payoneer API to create a checkout session
    // const payoneerSession = await createPayoneerCheckout({ plan, price })

    console.log(`[MOCK PAYONEER] Initiating payment for ${plan} at ${price}`)

    // 3. Return the checkout URL
    return NextResponse.json({ 
      // Redirecting straight to dashboard for simulation purposes
      url: `/coach/dashboard?payment=success&gateway=payoneer&plan=${plan}` 
    })
  } catch (error: any) {
    console.error(error)
    return NextResponse.json({ error: 'Failed to initiate Payoneer checkout' }, { status: 500 })
  }
}
