'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CheckCircle2, AlertCircle } from 'lucide-react'
import {
  BRIEFING_PRIVACY_NOTICE,
  BRIEFING_PRIVACY_NOTICE_VERSION,
  MAX_WEEKLY_ATTENDANCE,
} from '@/lib/church/briefing-request-schema'

/** Where the form posts. Exported so a test can pin it to the real route. */
export const BRIEFING_ENDPOINT = '/api/church/briefing-requests'

export type Status =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent' }
  | { kind: 'error'; message: string; fields: string[] }

/**
 * Outcomes the route reports by redirect when the form was posted without
 * scripts (see the note on the form element). Only a status word travels in
 * the URL, never anything the person typed.
 */
export const NO_SCRIPT_OUTCOMES: Record<string, Status> = {
  sent: { kind: 'sent' },
  invalid: {
    kind: 'error',
    message: 'Some fields were missing or not valid. Please check them and send the form again.',
    fields: [],
  },
  stale: {
    kind: 'error',
    message: 'This page was out of date. Please send the form again.',
    fields: [],
  },
  limited: {
    kind: 'error',
    message: 'Too many requests have been sent. Please wait a while before trying again.',
    fields: [],
  },
  error: {
    kind: 'error',
    message: 'Your request was not saved because of a problem on our side. Please try again later.',
    fields: [],
  },
}

const FIELD_LABELS: Record<string, string> = {
  leaderName: 'name',
  email: 'email address',
  churchName: 'church name',
  weeklyAttendance: 'weekly attendance',
}

/**
 * The /church lead form.
 *
 * It used to be a bare <form> with no action or handler, so pressing the
 * button discarded what the pastor typed. Now it posts to a stored,
 * rate-limited route and says honestly what happened: saved, not saved and
 * why, or which fields to fix. It never shows success without a 2xx from the
 * server.
 */
export function BriefingRequestForm() {
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  // Read after mount rather than during render, so the server-rendered page
  // and the first client render agree.
  useEffect(() => {
    const outcome = new URLSearchParams(window.location.search).get('briefing')
    if (outcome && NO_SCRIPT_OUTCOMES[outcome]) setStatus(NO_SCRIPT_OUTCOMES[outcome])
  }, [])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setStatus({ kind: 'sending' })

    try {
      const res = await fetch(BRIEFING_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leaderName: data.get('leaderName'),
          email: data.get('email'),
          churchName: data.get('churchName'),
          weeklyAttendance: data.get('weeklyAttendance'),
          privacyNoticeVersion: BRIEFING_PRIVACY_NOTICE_VERSION,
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
        message: payload?.error ?? 'Your request was not saved. Please try again later.',
        fields: payload?.fields ?? [],
      })
    } catch {
      setStatus({
        kind: 'error',
        message: 'Your request was not sent. Check your connection and try again.',
        fields: [],
      })
    }
  }

  if (status.kind === 'sent') {
    return (
      <div role="status" className="py-8 text-center">
        <CheckCircle2 className="mx-auto mb-4 h-12 w-12 text-green-600" />
        <h3 className="mb-2 text-xl font-semibold text-gray-900">Request received</h3>
        <p className="text-gray-600">
          Your request is saved. A member of the MyVow team will reply to the email address you gave.
          No automatic confirmation email is sent.
        </p>
      </div>
    )
  }

  const invalid = (name: string) => status.kind === 'error' && status.fields.includes(name)
  const sending = status.kind === 'sending'

  // method="post" and a real action matter even though the handler normally
  // takes over: before hydration, or with scripts off, a plain <form> would
  // submit by GET and put the pastor's name and email in the URL. The route
  // accepts the form-encoded post and redirects back here.
  return (
    <form onSubmit={handleSubmit} action={BRIEFING_ENDPOINT} method="post" className="space-y-6">
      <input type="hidden" name="privacyNoticeVersion" value={BRIEFING_PRIVACY_NOTICE_VERSION} />
      <div className="space-y-2">
        <Label htmlFor="leaderName">Senior Pastor / Leader Name</Label>
        <Input id="leaderName" name="leaderName" placeholder="Enter name" maxLength={120} autoComplete="name" required aria-invalid={invalid('leaderName')} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">Church Email Address</Label>
        <Input id="email" name="email" type="email" placeholder="email@church.com" maxLength={254} autoComplete="email" required aria-invalid={invalid('email')} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="churchName">Church Name (optional)</Label>
        <Input id="churchName" name="churchName" placeholder="Enter church name" maxLength={200} autoComplete="organization" aria-invalid={invalid('churchName')} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="weeklyAttendance">Average Weekly Attendance</Label>
        <Input id="weeklyAttendance" name="weeklyAttendance" type="number" inputMode="numeric" min={1} max={MAX_WEEKLY_ATTENDANCE} step={1} placeholder="e.g. 500" required aria-invalid={invalid('weeklyAttendance')} />
      </div>

      <div className="space-y-1.5 rounded-lg bg-gray-50 p-4 text-sm text-gray-600" role="note" aria-label="How we use this information">
        <p className="font-semibold text-gray-900">How we use this information</p>
        <p>{BRIEFING_PRIVACY_NOTICE.collected}</p>
        <p>{BRIEFING_PRIVACY_NOTICE.purpose}</p>
        <p>{BRIEFING_PRIVACY_NOTICE.access}</p>
        <p className="mt-1">
          Read our{' '}
          <Link href={BRIEFING_PRIVACY_NOTICE.policyHref} className="font-medium text-plum-800 underline">
            privacy policy
          </Link>
          .
        </p>
      </div>

      {status.kind === 'error' && (
        <div role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p>{status.message}</p>
            {status.fields.length > 0 && (
              <p className="mt-1">
                Check: {status.fields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}.
              </p>
            )}
          </div>
        </div>
      )}

      <Button type="submit" size="lg" disabled={sending} className="mt-4 w-full whitespace-normal py-6 text-lg btn-gradient">
        {sending ? 'Sending...' : 'Request a Church Briefing'}
      </Button>
    </form>
  )
}
