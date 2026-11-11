'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ShieldCheck, CreditCard, Globe, ArrowRight, Lock } from 'lucide-react'
import { PLAN_PRICE } from '@/lib/pricing'

function CheckoutContent() {
  const searchParams = useSearchParams()
  const plan = searchParams.get('plan') || 'covenant-stander'
  const [unavailable, setUnavailable] = useState(false)

  const price = plan === 'miracle-mirror' ? PLAN_PRICE.MIRACLE : PLAN_PRICE.STANDER
  const planName = plan === 'miracle-mirror' ? 'Miracle Mirror' : 'Covenant Stander'

  /**
   * Says the gateway is not available, rather than faking a sale.
   *
   * This used to POST /api/coach/payments/<gateway> and send the browser to
   * whatever `url` came back. Those two routes were mocks: they took no
   * session, charged nothing, logged "[MOCK FLUTTERWAVE] Initiating payment"
   * and returned `/coach/dashboard?payment=success&...`. So an unauthenticated
   * caller could ask them for a success URL, and a member clicking here was
   * told their payment had gone through when no money had moved. They have
   * been removed.
   *
   * Nothing reads `?payment=success` to grant anything -- entitlements come
   * from Stripe's signed webhook (src/app/api/webhooks/stripe/route.ts) -- so
   * no access was ever given away. What was given away was a false
   * confirmation, which in a paid product is its own harm.
   *
   * Stripe is the implemented processor; Payoneer and Flutterwave are not
   * written yet (see src/lib/escrow/gateway.ts). Same shape as the spouse
   * invitation, which answers 501 rather than claiming it sent mail.
   */
  function handlePayment(_gateway: 'payoneer' | 'flutterwave') {
    setUnavailable(true)
  }

  return (
    <div className="min-h-[calc(100dvh-4rem)] flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 bg-mv-mist-soft">
      <div className="max-w-2xl w-full">
        <div className="text-center mb-8">
          <ShieldCheck className="mx-auto h-12 w-12 text-mv-rose-ink" />
          <h2 className="mt-4 text-3xl font-serif font-bold text-mv-plum">
            Secure Checkout
          </h2>
          <p className="mt-2 text-mv-ink/70">
            Complete your subscription to unlock the {planName} tier.
          </p>
        </div>

        <div className="bg-white rounded-3xl p-8 shadow-sm border border-mv-plum/10 flex flex-col md:flex-row gap-8">
          {/* Order Summary */}
          <div className="md:w-1/2 md:border-r border-mv-plum/10 md:pr-8">
            <h3 className="text-lg font-bold text-mv-plum mb-4 uppercase tracking-wider text-xs">Order Summary</h3>
            <div className="flex justify-between items-center mb-4 pb-4 border-b border-mv-plum/5">
              <div>
                <div className="font-serif font-bold text-mv-plum text-xl">{planName}</div>
                <div className="text-sm text-mv-ink/65">Billed Monthly</div>
              </div>
              <div className="font-serif text-2xl font-bold text-mv-rose-ink">{price}</div>
            </div>
            
            <ul className="space-y-3 text-sm text-mv-ink/80 mb-6">
              <li className="flex gap-2"><Lock className="w-4 h-4 text-mv-leaf flex-shrink-0" /> Cancel anytime</li>
              <li className="flex gap-2"><Lock className="w-4 h-4 text-mv-leaf flex-shrink-0" /> SSL Encrypted payment</li>
              <li className="flex gap-2"><Lock className="w-4 h-4 text-mv-leaf flex-shrink-0" /> Instant access to modules</li>
            </ul>
          </div>

          {/* Payment Methods */}
          <div className="md:w-1/2 space-y-6">
            <h3 className="text-lg font-bold text-mv-plum mb-4 uppercase tracking-wider text-xs">Select Payment Method</h3>

            {unavailable ? (
              <div
                role="status"
                className="rounded-2xl border border-mv-rose/30 bg-mv-rose/5 p-4 text-sm text-mv-ink/80"
              >
                <p className="font-bold text-mv-plum mb-1">Card payment is not available yet</p>
                <p>
                  We have not finished connecting this plan to a payment provider, so nothing has
                  been charged and no subscription has started. Please contact support and we will
                  take it from there.
                </p>
              </div>
            ) : null}
            
            <button 
              onClick={() => handlePayment('payoneer')}
              className="w-full relative group bg-mv-mist-soft border border-mv-plum/10 rounded-2xl p-4 text-left hover:border-mv-rose transition-colors"
            >
              <div className="flex items-center gap-3 mb-2">
                <CreditCard className="w-6 h-6 text-mv-plum" />
                <span className="font-bold text-mv-plum">Payoneer</span>
              </div>
              <p className="text-xs text-mv-ink/65 mb-3">Best for US, Europe, and Global cards.</p>
              <div className="flex items-center text-xs font-bold text-mv-rose-ink opacity-0 group-hover:opacity-100 transition-opacity">
                Proceed <ArrowRight className="w-3 h-3 ml-1" />
              </div>
            </button>

            <button 
              onClick={() => handlePayment('flutterwave')}
              className="w-full relative group bg-mv-mist-soft border border-mv-plum/10 rounded-2xl p-4 text-left hover:border-mv-rose transition-colors"
            >
              <div className="flex items-center gap-3 mb-2">
                <Globe className="w-6 h-6 text-mv-plum" />
                <span className="font-bold text-mv-plum">Flutterwave</span>
              </div>
              <p className="text-xs text-mv-ink/65 mb-3">Best for Africa (Cards, Mobile Money, M-Pesa).</p>
              <div className="flex items-center text-xs font-bold text-mv-rose-ink opacity-0 group-hover:opacity-100 transition-opacity">
                Proceed <ArrowRight className="w-3 h-3 ml-1" />
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Loading checkout...</div>}>
      <CheckoutContent />
    </Suspense>
  )
}
