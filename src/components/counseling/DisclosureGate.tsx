'use client'

import { useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { useRouter } from 'next/navigation'
import { gateRedirect } from '@/lib/chat-gate-client'

/**
 * A blocking disclosure screen, not a checkbox.
 *
 * The button stays disabled until the user has actually scrolled to the end of
 * the document. This is deliberate friction: the whole point of the record is
 * to evidence that someone read what they agreed to, and a ticked box beside
 * an unopened link evidences nothing.
 */
export function DisclosureGate({
  counselorId,
  counselorName,
  providerType,
  title,
  bodyMarkdown,
  mode = 'counselor',
}: {
  counselorId: string
  counselorName: string
  providerType: 'CLINICAL_THERAPIST' | 'PASTORAL_COACH' | 'AI_COMPANION'
  title: string
  bodyMarkdown: string
  /** 'platform' acknowledges the AI disclosure; 'counselor' opens a session. */
  mode?: 'counselor' | 'platform'
}) {
  const [readToEnd, setReadToEnd] = useState(false)
  const [checked, setChecked] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  const lede =
    providerType === 'AI_COMPANION'
      ? 'You are about to begin using the automated assistant. It is software, not a person.'
      : providerType === 'CLINICAL_THERAPIST'
        ? `You are about to connect with ${counselorName}, a licensed clinical therapist.`
        : `You are about to connect with ${counselorName}, a pastoral coach, who is not a licensed therapist.`

  function onScroll() {
    const el = scrollRef.current
    if (!el) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 24) setReadToEnd(true)
  }

  async function acknowledge() {
    setSubmitting(true)
    setError(null)
    try {
      const endpoint = mode === 'platform' ? '/api/chatrestore/consent' : '/api/counseling/consent'
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'platform' ? {} : { counselorId }),
      })
      const payload = await res.json()
      if (!res.ok) {
        // Some refusals are a destination rather than a failure. NPP_REQUIRED
        // means the member has a notice to read first: they have done nothing
        // wrong, and showing them a sentence in red with no link to the notice
        // -- which is what this did before -- leaves them pressing the same
        // button and getting the same sentence.
        //
        // Where they are now is carried along so the notice can return them
        // here afterwards, and gateRedirect validates it rather than trusting
        // it. Search included: a member who arrived at
        // /counseling/consent/x?ref=y came from somewhere, and returning them
        // to the bare path silently drops that. The guard accepts a query.
        const destination = gateRedirect(
          payload,
          `${window.location.pathname}${window.location.search}`
        )
        if (destination) {
          // submitting stays true on purpose: the button is disabled while the
          // navigation happens rather than inviting a second submit.
          router.push(destination)
          return
        }
        throw new Error(payload.error ?? 'Could not record your acknowledgement')
      }
      router.push(mode === 'platform' ? '/chatrestore' : `/counseling/${payload.sessionId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <p className="text-lg font-medium text-slate-800">{lede}</p>
      <h1 className="mt-2 font-serif text-2xl text-slate-900">{title}</h1>

      <div
        ref={scrollRef}
        onScroll={onScroll}
        data-testid="disclosure-scroll"
        className="prose prose-sm mt-6 max-h-[60dvh] overflow-y-auto rounded-lg border border-slate-200 bg-white p-6"
      >
        <ReactMarkdown>{bodyMarkdown}</ReactMarkdown>
      </div>

      {!readToEnd && (
        <p className="mt-3 text-sm text-slate-500">Please read to the end before continuing.</p>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}

      <label className="mt-4 flex items-start gap-3 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={checked}
          disabled={!readToEnd}
          onChange={(e) => setChecked(e.target.checked)}
          className="mt-1 disabled:cursor-not-allowed"
        />
        <span>
          I certify that I have read, understood, and voluntarily accept the rules, liability
          limits, and data classification parameters bound within this disclosure.
        </span>
      </label>

      <button
        type="button"
        onClick={acknowledge}
        disabled={!readToEnd || !checked || submitting}
        className="mt-6 w-full rounded-lg bg-rose-700 px-4 py-3 font-medium text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {submitting ? 'Recording…' : 'I certify the above and wish to continue'}
      </button>
    </div>
  )
}
