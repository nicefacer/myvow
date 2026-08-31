'use client'

import { useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { useRouter } from 'next/navigation'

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
}: {
  counselorId: string
  counselorName: string
  providerType: 'CLINICAL_THERAPIST' | 'PASTORAL_COACH'
  title: string
  bodyMarkdown: string
}) {
  const [readToEnd, setReadToEnd] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  const lede =
    providerType === 'CLINICAL_THERAPIST'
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
      const res = await fetch('/api/counseling/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ counselorId }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error ?? 'Could not record your acknowledgement')
      router.push(`/counseling/${payload.sessionId}`)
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
        className="prose prose-sm mt-6 max-h-[60vh] overflow-y-auto rounded-lg border border-slate-200 bg-white p-6"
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

      <button
        type="button"
        onClick={acknowledge}
        disabled={!readToEnd || submitting}
        className="mt-6 w-full rounded-lg bg-rose-700 px-4 py-3 font-medium text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {submitting ? 'Recording…' : 'I have read this and understand what protections apply'}
      </button>
    </div>
  )
}
