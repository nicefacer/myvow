'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ShieldAlert, Users, CreditCard, Globe, ArrowRight, HeartHandshake } from 'lucide-react'

export default function CouplesCheckoutPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  
  const price = '$14.99'
  const planName = 'Couples Mode (Matrimony+)'

  async function handlePayment(gateway: 'payoneer' | 'flutterwave') {
    if (!acceptedTerms) {
      alert("You must accept the privacy and transparency obligations before proceeding.")
      return
    }

    setLoading(true)
    try {
      const res = await fetch(`/api/coach/payments/${gateway}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: 'couples-mode', price }),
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
      <div className="max-w-4xl w-full">
        <div className="text-center mb-8">
          <Users className="mx-auto h-12 w-12 text-mv-rose" />
          <h2 className="mt-4 text-3xl font-serif font-bold text-mv-plum">
            Couples Mode Subscription
          </h2>
          <p className="mt-2 text-mv-ink/70">
            Commit to the journey together. Link your accounts and share the restoration process.
          </p>
        </div>

        <div className="bg-white rounded-3xl p-8 shadow-sm border border-mv-plum/10 flex flex-col md:flex-row gap-8">
          
          {/* Privacy & Risk Module */}
          <div className="md:w-1/2 md:border-r border-mv-plum/10 md:pr-8 flex flex-col">
            <h3 className="text-lg font-bold text-mv-plum mb-4 uppercase tracking-wider text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-mv-leaf" /> Privacy Obligation
            </h3>
            
            <div className="bg-red-50 text-red-900 p-5 rounded-2xl mb-6 text-sm flex-grow">
              <p className="font-bold mb-2">The Vulnerability Agreement</p>
              <p className="mb-4">
                By subscribing to Couples Mode and linking your account with your spouse, you agree to unprecedented transparency. 
                True restoration cannot happen in hiding.
              </p>
              <ul className="space-y-3 mb-4 list-disc list-inside">
                <li>Your spouse <strong>will</strong> see your daily streaks and login activity.</li>
                <li>Your spouse <strong>will</strong> see your progress on Marriage Journeys.</li>
                <li>You will be assigned <strong>joint challenges</strong> that require both of you to complete.</li>
              </ul>
              <p className="italic text-xs opacity-80">
                Note: Conversations with ChatRestore remain 100% private to ensure a safe space for raw emotions, unless you choose to share them.
              </p>
            </div>

            <label className="flex items-start gap-3 cursor-pointer p-4 border border-mv-plum/20 rounded-xl hover:bg-mv-mist-soft transition-colors">
              <input 
                type="checkbox" 
                className="mt-1 w-5 h-5 rounded border-mv-plum/30 text-mv-rose focus:ring-mv-rose"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
              />
              <span className="text-sm text-mv-ink/80">
                <strong>I Accept the Risk.</strong> I commit to being transparent with my spouse and acknowledge that my progress will be shared.
              </span>
            </label>
          </div>

          {/* Payment Details */}
          <div className="md:w-1/2 space-y-6 flex flex-col justify-center">
            <div className="mb-4 pb-4 border-b border-mv-plum/5">
              <div className="flex justify-between items-center">
                <div>
                  <div className="font-serif font-bold text-mv-plum text-xl">{planName}</div>
                  <div className="text-sm text-mv-ink/60">Billed Monthly for 2 Accounts</div>
                </div>
                <div className="font-serif text-2xl font-bold text-mv-rose">{price}</div>
              </div>
            </div>

            <h3 className="text-lg font-bold text-mv-plum mb-4 uppercase tracking-wider text-xs">Select Payment Method</h3>
            
            <button 
              onClick={() => handlePayment('payoneer')}
              disabled={loading || !acceptedTerms}
              className="w-full relative group bg-mv-mist-soft border border-mv-plum/10 rounded-2xl p-4 text-left hover:border-mv-rose transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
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
              disabled={loading || !acceptedTerms}
              className="w-full relative group bg-mv-mist-soft border border-mv-plum/10 rounded-2xl p-4 text-left hover:border-mv-rose transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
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
