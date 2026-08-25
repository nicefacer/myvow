'use client'

import { useEffect, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2, CheckCircle2 } from 'lucide-react'

function PaymentRedirectContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const userId = searchParams.get('userId')
  const tier = searchParams.get('tier')
  const plan = tier || 'Subscription'
  
  const [status, setStatus] = useState<'processing' | 'success'>('processing')

  useEffect(() => {
    if (!tier || !userId) {
      router.push('/myvow-ai-funding')
      return
    }

    const processMockPayment = async () => {
      // Simulate network delay for Stripe checkout processing
      await new Promise(resolve => setTimeout(resolve, 2000))

      try {
        const res = await fetch('/api/webhooks/covenant-payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: userId,
            tier: tier,
            status: 'COMPLETED'
          })
        })

        if (res.ok) {
          setStatus('success')
          // Redirect to a success dashboard or MyVow AI after a short delay
          setTimeout(() => {
            router.push('/myvow-ai/chat?payment=success')
          }, 1500)
        }
      } catch (err) {
        console.error('Failed to process mock payment', err)
      }
    }

    processMockPayment()
  }, [tier, userId, router])

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 p-4">
      <div className="bg-white p-8 rounded-2xl shadow-xl max-w-sm w-full text-center border border-gray-100">
        {status === 'processing' ? (
          <>
            <Loader2 className="w-12 h-12 animate-spin text-mv-plum mx-auto mb-4" />
            <h2 className="text-xl font-bold text-gray-900 mb-2">Processing Payment</h2>
            <p className="text-sm text-gray-500">
              Mocking payment for {plan}... please do not close this window.
            </p>
          </>
        ) : (
          <>
            <CheckCircle2 className="w-12 h-12 text-mv-rose mx-auto mb-4" />
            <h2 className="text-xl font-bold text-gray-900 mb-2">Payment Successful!</h2>
            <p className="text-sm text-gray-500">
              Your {plan} subscription is now active. Redirecting you...
            </p>
          </>
        )}
      </div>
    </div>
  )
}

export default function MockPaymentRedirect() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="w-12 h-12 animate-spin text-gray-400" /></div>}>
      <PaymentRedirectContent />
    </Suspense>
  )
}
