'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { CheckCircle2, AlertCircle } from 'lucide-react'
import {
  CONTRIBUTOR_KINDS,
  CONTRIBUTOR_KIND_COPY,
  CONTRIBUTOR_PRIVACY_NOTICE,
  CONTRIBUTOR_PRIVACY_NOTICE_VERSION,
} from '@/lib/knowledge/contributor-schema'

/** Where the form posts. Exported so a test can pin it to the real route. */
export const REGISTER_ENDPOINT = '/api/knowledge/contributors'

type Status =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent'; contributorId: string }
  | { kind: 'error'; message: string; fields: string[] }

const FIELD_LABELS: Record<string, string> = {
  displayName: 'name',
  contactEmail: 'email address',
  kind: 'what you are',
  website: 'website',
  country: 'country',
}

/**
 * Contributor registration.
 *
 * Posts JSON and reports honestly what happened: registered, not registered
 * and why, or which fields to fix. It never shows success without a 2xx.
 *
 * There is no no-script fallback here, unlike the church briefing form, and
 * the reason is the account requirement rather than an oversight: this route
 * needs a signed-in session, so the person is already past a form that needs
 * scripts, and a form-encoded fallback would have nowhere useful to redirect.
 *
 * The notice sits above the button rather than below it. What is collected,
 * what it is used for and what becomes public are the things somebody handing
 * over an archive should read before they decide, not after.
 */
export function ContributorRegistrationForm({
  denominationSlug,
  denominationName,
  inviteToken,
}: {
  denominationSlug: string
  denominationName: string
  inviteToken?: string | null
}) {
  const router = useRouter()
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [kind, setKind] = useState<(typeof CONTRIBUTOR_KINDS)[number]>('CONGREGATION')

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setStatus({ kind: 'sending' })

    try {
      const res = await fetch(REGISTER_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          denominationSlug,
          kind,
          displayName: data.get('displayName'),
          legalName: data.get('legalName') || undefined,
          contactEmail: data.get('contactEmail'),
          website: data.get('website') || undefined,
          city: data.get('city') || undefined,
          region: data.get('region') || undefined,
          country: data.get('country') || undefined,
          holdingsDescription: data.get('holdingsDescription') || undefined,
          defaultAttributionText: data.get('defaultAttributionText') || undefined,
          inviteToken: inviteToken || undefined,
          privacyNoticeVersion: CONTRIBUTOR_PRIVACY_NOTICE_VERSION,
        }),
      })
      const payload = (await res.json().catch(() => null)) as
        | { contributorId?: string; error?: string; fields?: string[] }
        | null

      if (res.ok && payload?.contributorId) {
        setStatus({ kind: 'sent', contributorId: payload.contributorId })
        return
      }
      setStatus({
        kind: 'error',
        message: payload?.error ?? 'Your registration was not saved. Please try again later.',
        fields: payload?.fields ?? [],
      })
    } catch {
      setStatus({
        kind: 'error',
        message: 'Your registration was not sent. Check your connection and try again.',
        fields: [],
      })
    }
  }

  if (status.kind === 'sent') {
    return (
      <div role="status" className="py-8 text-center">
        <CheckCircle2 className="mx-auto mb-4 h-12 w-12 text-green-600" aria-hidden="true" />
        <h2 className="mb-2 text-xl font-semibold text-gray-900">Registered</h2>
        <p className="mx-auto max-w-prose text-gray-600">
          Your registration is with us. You can prepare material now; it can be submitted once we
          have verified who you are. We will email the address you gave.
        </p>
        <Button className="mt-6" onClick={() => router.push('/knowledge/portal')}>
          Open your portal
        </Button>
      </div>
    )
  }

  const invalid = (name: string) => status.kind === 'error' && status.fields.includes(name)
  const sending = status.kind === 'sending'

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-slate-900">What are you?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {CONTRIBUTOR_KINDS.map((option) => (
            <label
              key={option}
              className="flex cursor-pointer gap-3 rounded-lg border border-slate-200 p-3 hover:border-plum-300"
            >
              <input
                type="radio"
                name="kind"
                value={option}
                checked={kind === option}
                onChange={() => setKind(option)}
                className="mt-1 h-4 w-4"
              />
              <span>
                <span className="block text-sm font-medium text-slate-900">
                  {CONTRIBUTOR_KIND_COPY[option].label}
                </span>
                <span className="block text-xs text-slate-600">
                  {CONTRIBUTOR_KIND_COPY[option].detail}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor="displayName">Name, as you want it shown</Label>
        <Input
          id="displayName"
          name="displayName"
          maxLength={200}
          required
          autoComplete="organization"
          aria-invalid={invalid('displayName')}
          placeholder="e.g. Central Church of Christ, Nashville"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="legalName">Legal name, if it differs (optional)</Label>
        <Input id="legalName" name="legalName" maxLength={200} placeholder="e.g. Central Church of Christ, Inc." />
        <p className="text-xs text-slate-600">
          The entity that actually holds the rights. Only needed when it is not the name above.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="contactEmail">Contact email address</Label>
        <Input
          id="contactEmail"
          name="contactEmail"
          type="email"
          maxLength={254}
          required
          autoComplete="email"
          aria-invalid={invalid('contactEmail')}
        />
        <p className="text-xs text-slate-600">Never shown publicly. We use it to reply to you.</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="website">Website (optional)</Label>
        <Input id="website" name="website" type="url" maxLength={300} aria-invalid={invalid('website')} placeholder="https://" />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="city">Town or city (optional)</Label>
          <Input id="city" name="city" maxLength={120} autoComplete="address-level2" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="region">State or region (optional)</Label>
          <Input id="region" name="region" maxLength={120} autoComplete="address-level1" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="country">Country code (optional)</Label>
          <Input
            id="country"
            name="country"
            maxLength={2}
            placeholder="US"
            autoComplete="country"
            aria-invalid={invalid('country')}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="holdingsDescription">What do you hold? (optional)</Label>
        <Textarea
          id="holdingsDescription"
          name="holdingsDescription"
          rows={4}
          maxLength={2000}
          placeholder="e.g. About 900 cassette recordings of Sunday sermons, 1968 to 1994, and a bound set of the congregation's bulletins."
        />
        <p className="text-xs text-slate-600">
          Helps us understand what you have before we speak to you. You are not committing to
          contribute any of it.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="defaultAttributionText">How should we credit you? (optional)</Label>
        <Input
          id="defaultAttributionText"
          name="defaultAttributionText"
          maxLength={300}
          placeholder="e.g. Courtesy of the Central Church of Christ archive"
        />
        <p className="text-xs text-slate-600">
          Used as the starting point for each item&apos;s credit line. You can change it per item.
        </p>
      </div>

      <div
        className="space-y-1.5 rounded-lg bg-gray-50 p-4 text-sm text-gray-600"
        role="note"
        aria-label="How we use this information"
      >
        <p className="font-semibold text-gray-900">How we use this information</p>
        <p>{CONTRIBUTOR_PRIVACY_NOTICE.collected}</p>
        <p>{CONTRIBUTOR_PRIVACY_NOTICE.purpose}</p>
        <p>{CONTRIBUTOR_PRIVACY_NOTICE.access}</p>
        <p className="font-medium text-gray-900">{CONTRIBUTOR_PRIVACY_NOTICE.separate}</p>
        <p className="mt-1">
          Read our{' '}
          <Link
            href={CONTRIBUTOR_PRIVACY_NOTICE.policyHref}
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
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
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

      <Button type="submit" size="lg" disabled={sending} className="w-full btn-gradient">
        {sending ? 'Registering...' : `Register as a ${denominationName} contributor`}
      </Button>
    </form>
  )
}
