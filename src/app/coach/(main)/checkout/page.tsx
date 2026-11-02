'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ShieldCheck, CreditCard, Globe, ArrowRight, Lock } from 'lucide-react'
import { PLAN_PRICE } from '@/lib/pricing'

function CheckoutContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const plan = searchParams.get('plan') || 'covenant-stander'
  const [loading, setLoading] = useState(false)

  const price = plan === 'miracle-mirror' ? PLAN_PRICE.MIRACLE : PLAN_PRICE.STANDER
  const planName = plan === 'miracle-mirror' ? 'Miracle Mirror' : 'Covenant Stander'

  async function handlePayment(gateway: 'payoneer' | 'flutterwave') {
    setLoading(true)
    try {
      const res = await fetch(`/api/coach/payments/${gateway}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, price }),
      })
      
      const data = await res.json()
      
      if (data.url) {
        // Redirect to mock payment gateway URL
        window.location.href = data.url
      }
    } catch (error) {
      console.error(error)
      alert("Payment initiation failed.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8 bg-mv-mist-soft">
      <div className="max-w-2xl w-full">
        <div className="text-center mb-8">
          <ShieldCheck className="mx-auto h-12 w-12 text-mv-rose" />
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
                <div className="text-sm text-mv-ink/60">Billed Monthly</div>
              </div>
              <div className="font-serif text-2xl font-bold text-mv-rose">{price}</div>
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
            
            <button 
              onClick={() => handlePayment('payoneer')}
              disabled={loading}
              className="w-full relative group bg-mv-mist-soft border border-mv-plum/10 rounded-2xl p-4 text-left hover:border-mv-rose transition-colors"
            >
              <div className="flex items-center gap-3 mb-2">
                <CreditCard className="w-6 h-6 text-mv-plum" />
                <span className="font-bold text-mv-plum">Payoneer</span>
              </div>
              <p className="text-xs text-mv-ink/60 mb-3">Best for US, Europe, and Global cards.</p>
              <div className="flex items-center text-xs font-bold text-mv-rose opacity-0 group-hover:opacity-100 transition-opacity">
                Proceed <ArrowRight className="w-3 h-3 ml-1" />
              </div>
            </button>

            <button 
              onClick={() => handlePayment('flutterwave')}
              disabled={loading}
              className="w-full relative group bg-mv-mist-soft border border-mv-plum/10 rounded-2xl p-4 text-left hover:border-mv-rose transition-colors"
            >
              <div className="flex items-center gap-3 mb-2">
                <Globe className="w-6 h-6 text-mv-plum" />
                <span className="font-bold text-mv-plum">Flutterwave</span>
              </div>
              <p className="text-xs text-mv-ink/60 mb-3">Best for Africa (Cards, Mobile Money, M-Pesa).</p>
              <div className="flex items-center text-xs font-bold text-mv-rose opacity-0 group-hover:opacity-100 transition-opacity">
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
