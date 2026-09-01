'use client'

import { useEffect, useState } from 'react'

/**
 * ROSCA disclosure for a monthly retainer.
 *
 * The order on screen is the compliance requirement, not a style choice: the
 * material terms appear ABOVE the control that starts payment, the consent
 * checkbox speaks only about automatic renewal, and the subscribe button stays
 * disabled until it is ticked. Do not bundle this checkbox with terms of
 * service acceptance, and do not move it below the button.
 */
export function RetainerDisclosure({
  counselorId,
  serviceId,
  counselorName,
}: {
  counselorId: string
  serviceId: string
  counselorName: string
}) {
  const [terms, setTerms] = useState<string | null>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/counseling/retainers/terms?serviceId=${serviceId}&counselorId=${counselorId}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Could not load terms'))))
      .then((data) => setTerms(data.termsText))
      .catch(() => setError('We could not load the terms. Please refresh and try again.'))
  }, [serviceId, counselorId])

  async function subscribe() {
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/counseling/retainers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ counselorId, serviceId, acknowledgedAutoRenewal: true }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error ?? 'Could not start this arrangement.')
      window.location.href = payload.checkoutUrl
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <h1 className="font-serif text-2xl text-slate-900">Monthly support with {counselorName}</h1>

      {/* Terms first, above everything that leads to payment. */}
      <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-5">
        {terms ? (
          <p className="whitespace-pre-line text-sm leading-relaxed text-slate-800">{terms}</p>
        ) : (
          <p className="text-sm text-slate-500">Loading the terms&hellip;</p>
        )}
      </div>

      <label className="mt-5 flex items-start gap-3 text-sm text-slate-800">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
          disabled={!terms}
          className="mt-1 h-4 w-4"
        />
        <span>
          I understand this renews automatically every month until I cancel, and that I can
          cancel at any time from my account.
        </span>
      </label>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={subscribe}
        disabled={!terms || !acknowledged || submitting}
        className="mt-6 w-full rounded-lg bg-rose-700 px-4 py-3 font-medium text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {submitting ? 'Starting…' : 'Continue to payment'}
      </button>

      <p className="mt-3 text-center text-xs text-slate-500">
        You can cancel in one step from your account at any time.
      </p>
    </div>
  )
}
