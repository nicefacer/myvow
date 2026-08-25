import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  try {
    const { plan, price } = await request.json()

    // 1. Retrieve user session (Mocked)
    // const user = await getUser()

    // 2. Call Flutterwave API to create a payment link
    // const flwSession = await createFlutterwaveLink({ plan, price })

    console.log(`[MOCK FLUTTERWAVE] Initiating payment for ${plan} at ${price}`)

    // 3. Return the checkout URL
    return NextResponse.json({ 
      // Redirecting straight to dashboard for simulation purposes
      url: `/coach/dashboard?payment=success&gateway=flutterwave&plan=${plan}` 
    })
  } catch (error: any) {
    console.error(error)
    return NextResponse.json({ error: 'Failed to initiate Flutterwave checkout' }, { status: 500 })
  }
}
