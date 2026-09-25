'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { CheckCircle2, AlertCircle } from 'lucide-react'
import {
  CONTACT_PRIVACY_NOTICE,
  CONTACT_PRIVACY_NOTICE_VERSION,
  CONTACT_SUBJECTS,
  MAX_MESSAGE_LENGTH,
} from '@/lib/contact/contact-message-schema'

/** Where the form posts. Exported so a test can pin it to the real route. */
export const CONTACT_ENDPOINT = '/api/contact'

export type Status =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent' }
  | { kind: 'error'; message: string; fields: string[] }

/**
 * Outcomes the route reports by redirect when the form was posted without
 * scripts (see the note on the form element). Only a status word travels in
 * the URL, never anything the person typed -- which matters more here than on
 * the church form, because what they typed may be about their marriage.
 */
export const NO_SCRIPT_OUTCOMES: Record<string, Status> = {
  sent: { kind: 'sent' },
  invalid: {
    kind: 'error',
    message: 'Some fields were missing or not valid. Please check them and send your message again.',
    fields: [],
  },
  stale: {
    kind: 'error',
    message: 'This page was out of date. Please send your message again.',
    fields: [],
  },
  limited: {
    kind: 'error',
    message: 'Too many messages have been sent. Please wait a while before trying again.',
    fields: [],
  },
  error: {
    kind: 'error',
    message: 'Your message was not saved because of a problem on our side. Please try again later.',
    fields: [],
  },
}

const FIELD_LABELS: Record<string, string> = {
  name: 'name',
  email: 'email address',
  subject: 'subject',
  message: 'message',
}

/**
 * The /contact form.
 *
 * Its handler used to be `preventDefault()` followed by `setSubmitted(true)`:
 * the message never left the browser, nothing was stored, nobody was
 * notified, and the page said "Message Sent!" and promised a reply within
 * 24-48 hours. Somebody asking for counseling was thanked and then ignored.
 *
 * It now posts to a stored, rate-limited route and says honestly what
 * happened: saved, not saved and why, or which fields to fix. It never shows
 * success without a 2xx from the server.
 */
export function ContactForm() {
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  // Read after mount rather than during render, so the server-rendered page
  // and the first client render agree.
  useEffect(() => {
    const outcome = new URLSearchParams(window.location.search).get('sent')
    if (outcome && NO_SCRIPT_OUTCOMES[outcome]) setStatus(NO_SCRIPT_OUTCOMES[outcome])
  }, [])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setStatus({ kind: 'sending' })

    try {
      const res = await fetch(CONTACT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: data.get('name'),
          email: data.get('email'),
          subject: data.get('subject'),
          message: data.get('message'),
          privacyNoticeVersion: CONTACT_PRIVACY_NOTICE_VERSION,
        }),
      })
      const payload = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; fields?: string[] }
        | null

      if (res.ok && payload?.ok) {
        setStatus({ kind: 'sent' })
        return
      }
      setStatus({
        kind: 'error',
        message: payload?.error ?? 'Your message was not saved. Please try again later.',
        fields: payload?.fields ?? [],
      })
    } catch {
      setStatus({
        kind: 'error',
        message: 'Your message was not sent. Check your connection and try again.',
        fields: [],
      })
    }
  }

  if (status.kind === 'sent') {
    return (
      <div role="status" className="py-8 text-center">
        <CheckCircle2 className="mx-auto mb-4 h-12 w-12 text-green-600" />
        <h3 className="mb-2 text-xl font-semibold text-gray-900">Message received</h3>
        <p className="text-gray-600">
          Your message is saved and a member of the MyVow team will read it and reply to the email
          address you gave. No automatic confirmation email is sent.
        </p>
      </div>
    )
  }

  const invalid = (name: string) => status.kind === 'error' && status.fields.includes(name)
  const sending = status.kind === 'sending'

  // method="post" and a real action matter even though the handler normally
  // takes over: before hydration, or with scripts off, a plain <form> would
  // submit by GET and put the sender's name, address and message in the URL,
  // where it would reach server logs and browser history. The route accepts
  // the form-encoded post and redirects back here with a status word only.
  return (
    <form onSubmit={handleSubmit} action={CONTACT_ENDPOINT} method="post" className="space-y-5">
      <input type="hidden" name="privacyNoticeVersion" value={CONTACT_PRIVACY_NOTICE_VERSION} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="name">Full name</Label>
          <Input
            id="name"
            name="name"
            placeholder="Your name"
            maxLength={120}
            autoComplete="name"
            required
            aria-invalid={invalid('name')}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            placeholder="you@example.com"
            maxLength={254}
            autoComplete="email"
            required
            aria-invalid={invalid('email')}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="subject">Subject</Label>
        {/* Rendered from CONTACT_SUBJECTS, which the route validates against,
            so the options offered and the values accepted cannot drift. */}
        <select
          id="subject"
          name="subject"
          defaultValue="general"
          required
          aria-invalid={invalid('subject')}
          className="w-full rounded-md border border-gray-300 bg-white p-2 text-sm"
        >
          {CONTACT_SUBJECTS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="message">Message</Label>
        <Textarea
          id="message"
          name="message"
          rows={6}
          placeholder="How can we help you?"
          maxLength={MAX_MESSAGE_LENGTH}
          required
          aria-invalid={invalid('message')}
        />
      </div>

      <div
        className="space-y-1.5 rounded-lg bg-gray-50 p-4 text-sm text-gray-600"
        aria-label="How we use this information"
      >
        <p className="font-semibold text-gray-900">How we use this information</p>
        <p>{CONTACT_PRIVACY_NOTICE.collected}</p>
        <p>{CONTACT_PRIVACY_NOTICE.purpose}</p>
        <p>{CONTACT_PRIVACY_NOTICE.access}</p>
        <p className="mt-1">
          Read our{' '}
          <Link
            href={CONTACT_PRIVACY_NOTICE.policyHref}
            className="font-medium text-plum-800 underline"
          >
            privacy policy
          </Link>
          .
        </p>
      </div>

      {status.kind === 'error' && (
        <div
          role="alert"
          className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p>{status.message}</p>
            {status.fields.length > 0 && (
              <p className="mt-1">Check: {status.fields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}.</p>
            )}
          </div>
        </div>
      )}

      <Button
        type="submit"
        disabled={sending}
        className="w-full bg-plum-800 hover:bg-plum-900"
      >
        {sending ? 'Sending...' : 'Send message'}
      </Button>
    </form>
  )
}
