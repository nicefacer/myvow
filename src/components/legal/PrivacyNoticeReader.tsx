'use client'

import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { useRouter } from 'next/navigation'
import { safeCallbackPath } from '@/lib/callback-url'

/**
 * The clinical Notice of Privacy Practices, and the member's acknowledgement
 * of it.
 *
 * The body is passed in from the sealed row the server read, never imported
 * from the constant: recordNppAcknowledgement writes the hash of whatever
 * version the database is serving, and a page rendering CLINICAL_NPP_V1 while
 * the ledger served a v2 would show a member one text and bind them to
 * another.
 *
 * Markdown is rendered with react-markdown, the same way the engagement
 * disclosure gate does it, rather than pulling in a second renderer.
 */
export function PrivacyNoticeReader({
  title,
  bodyMarkdown,
  version,
  callbackUrl,
  alreadyAcknowledged,
}: {
  title: string
  bodyMarkdown: string
  version: number
  /** Where the member was headed when a gate sent them here. */
  callbackUrl: string
  alreadyAcknowledged: boolean
}) {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  // Validated on the server before it was passed in, and validated again here.
  // Cheap, and it means no single edit on either side can turn this page into
  // an open redirect.
  const destination = safeCallbackPath(callbackUrl, '/counseling')

  async function acknowledge() {
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/privacy/notice', { method: 'POST' })
      const payload = await res.json()

      if (res.status === 401) {
        // The notice is readable signed out -- 45 CFR 164.520 wants it
        // available -- but acknowledging it has to be attributable to someone.
        const here = `/privacy-notice?callbackUrl=${encodeURIComponent(destination)}`
        router.push(`/auth/c/login?callbackUrl=${encodeURIComponent(here)}`)
        return
      }
      if (!res.ok) throw new Error(payload?.error ?? 'Could not record your acknowledgement')

      router.push(destination)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <p className="text-sm font-medium uppercase tracking-wide text-slate-500">
        Clinical services
      </p>
      <h1 className="mt-1 font-serif text-2xl text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-600">
        Version {version}. This covers your sessions with a licensed clinical therapist on MyVow,
        and nothing else.
      </p>

      <div
        data-testid="notice-body"
        className="prose prose-sm mt-6 max-w-none rounded-lg border border-slate-200 bg-white p-6"
      >
        <ReactMarkdown>{bodyMarkdown}</ReactMarkdown>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}

      {alreadyAcknowledged ? (
        <div className="mt-6">
          <p className="text-sm text-slate-600">
            You have already acknowledged this version of the notice. It stays here for you to read
            again whenever you want to.
          </p>
          <button
            type="button"
            onClick={() => router.push(destination)}
            className="mt-4 w-full rounded-lg bg-rose-700 px-4 py-3 font-medium text-white transition-colors hover:bg-rose-800"
          >
            Continue
          </button>
        </div>
      ) : (
        <>
          {/*
            Acknowledgement of receipt, not consent to anything. 45 CFR
            164.520(c)(2)(ii) asks for a good faith effort to obtain a written
            acknowledgement that the notice was received -- it is not a waiver,
            and the wording must not suggest the member is agreeing to a use of
            their information by pressing it.
          */}
          <p className="mt-6 text-sm text-slate-600">
            Pressing this records that you were given this notice. It is not consent to any use of
            your health information, and it does not give up any right described above.
          </p>
          <button
            type="button"
            onClick={acknowledge}
            disabled={submitting}
            className="mt-4 w-full rounded-lg bg-rose-700 px-4 py-3 font-medium text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? 'Recording...' : 'I have read this notice'}
          </button>
        </>
      )}
    </div>
  )
}
