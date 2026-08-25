'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ShieldAlert, CheckCircle2 } from 'lucide-react'
import { requestHumanReview } from '@/app/actions/escalation'

export function HumanEscalationButton({ caseId, summary }: { caseId: string, summary: string }) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)

  async function handleRequest() {
    setIsSubmitting(true)
    try {
      await requestHumanReview(caseId, summary)
      setIsSuccess(true)
    } catch (error) {
      console.error(error)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isSuccess) {
    return (
      <div className="bg-mv-rose-soft/50 text-mv-plum p-4 rounded-xl flex flex-col items-center justify-center text-center border border-mv-rose/30">
        <CheckCircle2 className="w-8 h-8 mb-2 text-mv-rose" />
        <h4 className="font-bold text-sm">Review Requested</h4>
        <p className="text-xs text-mv-ink/80 mt-1">
          A human reviewer has been notified. They will review your case summary and provide specialized guidance shortly.
        </p>
      </div>
    )
  }

  return (
    <div className="bg-white border border-mv-plum/10 shadow-sm p-4 rounded-xl flex flex-col items-center text-center">
      <ShieldAlert className="w-6 h-6 mb-2 text-mv-plum" />
      <h4 className="font-bold text-sm text-mv-plum mb-1">Need a human perspective?</h4>
      <p className="text-xs text-mv-ink/70 mb-4 max-w-xs">
        You can request a trained reviewer to look over your case summary and offer personalized advice.
      </p>
      <Button 
        onClick={handleRequest} 
        disabled={isSubmitting}
        size="sm"
        className="w-full bg-mv-plum text-white hover:bg-mv-plum-soft"
      >
        {isSubmitting ? 'Requesting...' : 'Request Human Review'}
      </Button>
    </div>
  )
}
