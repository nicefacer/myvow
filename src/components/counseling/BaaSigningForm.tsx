'use client'

import { useState } from 'react'
import ReactMarkdown from 'react-markdown'

/**
 * The HIPAA Business Associate Agreement, and the counselor's click-through
 * signature on it.
 *
 * The body is passed in from the sealed row the server read, never imported
 * from MYVOW_BAA_V1: signBaa records the hash of whatever version the database
 * is serving, and a page rendering the constant while the ledger served a v2
 * would have a counselor read one agreement and be bound to another.
 *
 * Markdown is rendered with react-markdown, the same way the engagement
 * disclosure gate does it, rather than pulling in a second renderer.
 */
export function BaaSigningForm({
  title,
  bodyMarkdown,
  version,
  counselorName,
}: {
  title: string
  bodyMarkdown: string
  version: number
  counselorName: string
}) {
  const [signerName, setSignerName] = useState(counselorName)
  const [signerTitle, setSignerTitle] = useState('')
  const [signerEmail, setSignerEmail] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [signedAt, setSignedAt] = useState<string | null>(null)

  async function sign() {
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/counseling/baa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // No counselorId. The route takes the signing party from the session,
        // and sending one from here is exactly what would let one counselor
        // bind another.
        body: JSON.stringify({ signerName, signerTitle, signerEmail, agreed }),
      })
      const payload = await res.json()

      // A second submit against the agreement in force is not a failure: the
      // signature they meant to leave is on file.
      if (res.ok || payload?.code === 'ALREADY_SIGNED') {
        setSignedAt(payload?.signedAt ?? new Date().toISOString())
        return
      }
      throw new Error(payload?.error ?? 'We could not record that signature.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setSubmitting(false)
    }
  }

  if (signedAt) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="font-serif text-2xl text-slate-900">{title}</h1>
        <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          Signed. Version {version} of this agreement is on file for you, and members can now be
          matched to you for clinical sessions.
        </p>
      </div>
    )
  }

  const complete =
    signerName.trim().length >= 2 && signerTitle.trim().length >= 2 && signerEmail.trim() !== ''

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-wide text-slate-500">
        Required before your first clinical match
      </p>
      <h1 className="mt-1 font-serif text-2xl text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-600">
        Version {version}. MyVow is the covered entity for clinical services booked here; signing
        this makes you the business associate. Until it is signed, members cannot be matched to
        you.
      </p>

      <div
        data-testid="agreement-body"
        className="prose prose-sm mt-6 max-h-[60vh] max-w-none overflow-y-auto rounded-lg border border-slate-200 bg-white p-6"
      >
        <ReactMarkdown>{bodyMarkdown}</ReactMarkdown>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}

      <div className="mt-6 space-y-4">
        <label className="block text-sm text-slate-700">
          Your full legal name
          <input
            type="text"
            value={signerName}
            onChange={(e) => setSignerName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="block text-sm text-slate-700">
          Your title
          <input
            type="text"
            value={signerTitle}
            onChange={(e) => setSignerTitle(e.target.value)}
            placeholder="Licensed Clinical Social Worker"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="block text-sm text-slate-700">
          Your email address
          <input
            type="email"
            value={signerEmail}
            onChange={(e) => setSignerEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
      </div>

      <label className="mt-6 flex items-start gap-3 text-sm text-slate-700">
        <input
          type="checkbox"
          required
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-1"
        />
        <span>
          I have read this Business Associate Agreement, I have the authority to accept it, and I
          accept it on the terms above. I understand my acceptance is recorded with the date, my
          details, and the hash of this exact text.
        </span>
      </label>

      <button
        type="button"
        onClick={sign}
        disabled={!agreed || !complete || submitting}
        className="mt-6 w-full rounded-lg bg-rose-700 px-4 py-3 font-medium text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {submitting ? 'Recording...' : 'Sign this agreement'}
      </button>
    </div>
  )
}
