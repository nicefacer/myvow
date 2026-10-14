'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'

/**
 * Stripe redirects back before its webhook has always reached us. Poll gently
 * (the page re-renders server-side) until the enrolment is active.
 */
export function PurchasePending() {
  const router = useRouter()
  useEffect(() => {
    let tries = 0
    const t = setInterval(() => {
      tries += 1
      if (tries > 20) clearInterval(t)
      else router.refresh()
    }, 3000)
    return () => clearInterval(t)
  }, [router])
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
      <Loader2 className="mx-auto h-8 w-8 animate-spin text-mv-plum" />
      <p className="mt-4 font-semibold text-slate-900">Confirming your payment...</p>
      <p className="mt-1 text-sm text-slate-500">This usually takes a few seconds. You can leave this page; the course will be in My Courses.</p>
    </div>
  )
}
