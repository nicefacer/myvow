'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ShieldAlert, CheckCircle2 } from 'lucide-react'

/**
 * The member-facing "ask for a person" button.
 *
 * This used to call a server action, `requestHumanReview(caseId, summary)`,
 * which took the case id from its caller and checked only that the signed-in
 * member owned it. POST /api/chatrestore/request-review does everything else
 * that request needs -- it derives the case from the session so no caller can
 * name someone else's, bounds the note, rate limits, refuses a second request
 * while one is still pending, and drafts the clinical brief a reviewer reads.
 * Two ways into the same queue means the ungated one is the one that gets used,
 * so the action is gone and this is the only path.
 *
 * `caseId` is no longer a prop for the same reason: the subject comes from the
 * session and a component cannot assert whose case this is.
 */
export function HumanEscalationButton({ summary }: { summary: string }) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /**
   * The id of the request this member just made, kept so they can take it back.
   *
   * Without it the withdraw route is reachable by nobody: a member who asked for
   * a reviewer and then resolved things themselves had no way to say so, and a
   * reviewer would spend clinical time on a closed situation and then make
   * contact about a crisis the member considers over.
   *
   * It comes back from both answers the request route gives -- the 201 and the
   * 200 that says a request was already pending -- so pressing the button twice
   * still leaves the member able to withdraw the one request that exists.
   */
  const [reviewId, setReviewId] = useState<string | null>(null)
  const [isWithdrawing, setIsWithdrawing] = useState(false)
  const [isWithdrawn, setIsWithdrawn] = useState(false)

  async function handleRequest() {
    setError(null)
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/chatrestore/request-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The route rejects an empty note, and a member who pressed the button
        // without typing anything still meant to ask. The old action wrote the
        // empty string straight into the queue.
        body: JSON.stringify({ summary: summary.trim() || 'Please review my case.' }),
      })

      const payload = await res.json().catch(() => null)
      if (!res.ok) {
        // The route's own wording where it has some -- it is the only layer that
        // knows whether this was a rate limit, an over-long note, or a member
        // who has not spoken to the assistant yet.
        setError(payload?.error ?? 'That did not go through. Please try again.')
        return
      }

      // A 200 carrying `alreadyPending` is the duplicate-press case, and the
      // honest answer to it is the same confirmation: a reviewer has the
      // request. Reporting it as a failure would push a distressed member to
      // press again.
      setReviewId(typeof payload?.id === 'string' ? payload.id : null)
      setIsSuccess(true)
    } catch {
      // The previous version logged to the console and left the button looking
      // as though nothing had happened.
      setError('That did not go through. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleWithdraw() {
    if (!reviewId) return
    setError(null)
    setIsWithdrawing(true)
    try {
      const res = await fetch(`/api/chatrestore/request-review/${reviewId}/withdraw`, {
        method: 'POST',
      })

      const payload = await res.json().catch(() => null)
      if (!res.ok) {
        // The route's own wording, because it is the only layer that knows
        // whether a reviewer has already opened the case -- in which case the
        // answer is to speak to them, not to try again.
        setError(payload?.error ?? 'That did not go through. Please try again.')
        return
      }

      setIsWithdrawn(true)
    } catch {
      setError('That did not go through. Please try again.')
    } finally {
      setIsWithdrawing(false)
    }
  }

  if (isWithdrawn) {
    return (
      <div className="bg-white border border-mv-plum/10 shadow-sm p-4 rounded-xl flex flex-col items-center text-center">
        <h4 className="font-bold text-sm text-mv-plum">Request withdrawn</h4>
        <p className="text-xs text-mv-ink/70 mt-1">
          Nobody will be in touch about this one. You can ask again at any time.
        </p>
      </div>
    )
  }

  if (isSuccess) {
    return (
      <div className="bg-mv-rose-soft/50 text-mv-plum p-4 rounded-xl flex flex-col items-center justify-center text-center border border-mv-rose/30">
        <CheckCircle2 className="w-8 h-8 mb-2 text-mv-rose-ink" />
        <h4 className="font-bold text-sm">Review Requested</h4>
        <p className="text-xs text-mv-ink/80 mt-1">
          A human reviewer has been notified. They will review your case summary and provide specialized guidance shortly.
        </p>
        {error && (
          <p role="alert" className="text-xs text-red-600 mt-3">
            {error}
          </p>
        )}
        {reviewId && (
          <button
            type="button"
            onClick={handleWithdraw}
            disabled={isWithdrawing}
            className="text-xs text-mv-ink/65 underline underline-offset-2 mt-3 hover:text-mv-plum disabled:opacity-60"
          >
            {isWithdrawing ? 'Withdrawing...' : 'I no longer need this - withdraw my request'}
          </button>
        )}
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
      {error && (
        <p role="alert" className="text-xs text-red-600 mb-3">
          {error}
        </p>
      )}
      <Button
        onClick={handleRequest}
        disabled={isSubmitting}
        size="sm"
        className="w-full bg-mv-plum text-white hover:bg-mv-plum-soft"
      >
        {isSubmitting ? 'Requesting...' : 'Request A Human Help Now'}
      </Button>
    </div>
  )
}
