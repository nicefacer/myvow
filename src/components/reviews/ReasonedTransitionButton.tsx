'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * A queue move that needs a stated reason and cannot be taken back: staff
 * cancelling a case, or a supervisor releasing somebody's claim.
 *
 * Both are irreversible for the member's place in the queue. A cancelled case
 * is closed for good; a released case loses its reviewer and goes back to
 * waiting. So the control is shaped the way RevealIdentityButton is, and for
 * the same reasons, with one step added:
 *
 *  - the reason is collected and measured HERE, before anything is sent,
 *    trimmed the way the route, the library and the review_claim_events CHECK
 *    all trim it. A person should not learn the floor from a 400, and one who
 *    does learns to type ten characters of anything;
 *  - then the move is confirmed on a second step that says what is about to
 *    happen, in words, before the request leaves the page. A mis-aimed click on
 *    the first button costs nothing;
 *  - the route's own error text is shown on refusal, because a 409 here means
 *    the case moved -- claimed, answered, withdrawn -- and which of those
 *    happened decides what the person does next;
 *  - on success the queue is re-read from the server rather than patched, so
 *    what this person sees is what the next reader of the queue sees.
 *
 * The bounds arrive as props rather than being imported from
 * @/lib/reviews/transitions, which imports PrismaClient; importing a value from
 * it here would drag the database client into the browser bundle.
 */

export interface ReasonedTransitionButtonProps {
  reviewId: string
  /** The route segment under /api/admin/reviews/[reviewId]/. */
  action: 'cancel' | 'release'
  /** The first button's label, e.g. "Cancel this case". */
  label: string
  /** The reason field's label. */
  reasonLabel: string
  /** What the confirm step says will happen. */
  consequence: string
  /** The confirm button's label. */
  confirmLabel: string
  reasonMinLength: number
  reasonMaxLength: number
  /**
   * Who holds the case right now, shown on both steps of a release so the
   * supervisor can see whose work they are undoing. Absent for cancel.
   */
  holder?: { id: string; name: string | null; email: string | null; claimedAt: string | null }
}

function HolderSummary({ holder }: { holder: NonNullable<ReasonedTransitionButtonProps['holder']> }) {
  return (
    <div data-testid="release-holder" className="rounded border border-slate-200 bg-slate-50 px-2 py-1">
      <p className="font-medium text-slate-900">
        Currently held by {holder.name ?? 'a reviewer whose name could not be read'}
      </p>
      {holder.email ? <p className="text-slate-600">{holder.email}</p> : null}
      <p className="font-mono text-[11px] text-slate-500">{holder.id}</p>
      {holder.claimedAt ? (
        <p className="text-[11px] text-slate-500">Claimed {holder.claimedAt}</p>
      ) : null}
    </div>
  )
}

export function ReasonedTransitionButton({
  reviewId,
  action,
  label,
  reasonLabel,
  consequence,
  confirmLabel,
  reasonMinLength,
  reasonMaxLength,
  holder,
}: ReasonedTransitionButtonProps) {
  const router = useRouter()
  const [step, setStep] = useState<'closed' | 'reason' | 'confirm'>('closed')
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const stated = reason.trim()
  // Measured on the trimmed value for the floor, as every layer below measures
  // it, and on the trimmed value for the ceiling too, since that is what is sent.
  const tooShort = stated.length < reasonMinLength
  const tooLong = stated.length > reasonMaxLength
  const ready = !tooShort && !tooLong

  function close() {
    setStep('closed')
    setReason('')
    setError(null)
  }

  async function send() {
    // Guarded here as well as by the disabled button, so no path through this
    // component can send a reason the route would refuse.
    if (!ready || sending) return
    setSending(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/reviews/${reviewId}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: stated }),
      })
      if (!res.ok) {
        const payload = await res.json().catch(() => null)
        throw new Error(
          (payload as { error?: string } | null)?.error ??
            'That did not go through. Reload the queue.'
        )
      }
      // The reason is dropped once it is recorded, so it is not reused for the
      // next case without being reconsidered.
      close()
      router.refresh()
    } catch (e) {
      // Back to the reason step with the reason kept, so the person can act on
      // the refusal without retyping.
      setStep('reason')
      setError(e instanceof Error ? e.message : 'That did not go through.')
    } finally {
      setSending(false)
    }
  }

  if (step === 'closed') {
    return (
      <button
        type="button"
        onClick={() => setStep('reason')}
        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
      >
        {label}
      </button>
    )
  }

  if (step === 'confirm') {
    return (
      <div
        role="alertdialog"
        aria-label={label}
        className="space-y-1.5 rounded-md border-2 border-slate-900 bg-white p-2 text-xs"
      >
        {holder ? <HolderSummary holder={holder} /> : null}
        <p className="font-bold text-slate-900">{consequence} This cannot be undone.</p>
        <p className="text-slate-600">
          Reason: <span className="whitespace-pre-wrap">{stated}</span>
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={send}
            disabled={!ready || sending}
            className="rounded bg-slate-900 px-2 py-1 font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {sending ? 'Recording...' : confirmLabel}
          </button>
          <button
            type="button"
            onClick={() => setStep('reason')}
            disabled={sending}
            className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Go back
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-1.5 rounded-md border border-slate-300 bg-white p-2 text-xs">
      {holder ? <HolderSummary holder={holder} /> : null}
      <label className="block text-slate-700">
        {reasonLabel}
        {/*
          Not capped with maxLength, for the reason the answer box gives: a
          browser enforcing the cap truncates a paste silently. Over-length is
          counted and refused at the button instead.
        */}
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          className={`mt-1 w-full rounded border px-2 py-1 ${
            tooLong ? 'border-red-600' : 'border-slate-300'
          }`}
        />
      </label>
      <p className="text-[11px] text-slate-500">
        {tooLong
          ? `${stated.length - reasonMaxLength} characters too long. Shorten it to ${reasonMaxLength}.`
          : `${stated.length} characters; at least ${reasonMinLength} needed. Recorded with your name against this case.`}
      </p>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setError(null)
            setStep('confirm')
          }}
          disabled={!ready}
          className="rounded bg-slate-900 px-2 py-1 font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Continue
        </button>
        <button
          type="button"
          onClick={close}
          className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
        >
          Never mind
        </button>
      </div>
    </div>
  )
}
