'use client'

/**
 * How wide this congregation's members research.
 *
 * The screen's job is to keep two things apart that are easy to confuse, and
 * the copy does most of that work:
 *
 *   What this church CONTRIBUTES is decided per source, when it publishes one.
 *   What its MEMBERS READ is decided here, once, for everybody.
 *
 * So the contribution counts are shown right beside the setting. Somebody
 * about to choose "our own material only" can see on the same screen that it
 * does not retract the sermons they have already published for research, which
 * is the question they would otherwise have to ask support.
 */

import React, { useCallback, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Loader2, Check } from 'lucide-react'

export interface TheologySettings {
  comparisonScope: 'SHARED' | 'OWN_ONLY'
  contributed: { tenant: number; sharedResearch: number; public: number }
  questions: { published: number; draft: number }
}

const CHOICES: Array<{
  value: 'SHARED' | 'OWN_ONLY'
  label: string
  detail: string
}> = [
  {
    value: 'SHARED',
    label: 'The wider corpus',
    detail:
      'Your members can read what other congregations, colleges and journals have published for research, alongside your own teaching. Everything is attributed to the person and work it came from.',
  },
  {
    value: 'OWN_ONLY',
    label: 'Our own material only',
    detail:
      'Your members see only this congregation’s own sources. Nothing from another church or institution appears in their briefs.',
  },
]

export function TheologyComparisonSettings({
  churchId,
  initial,
}: {
  churchId: string
  initial: TheologySettings
}) {
  const [scope, setScope] = useState(initial.comparisonScope)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = useCallback(
    async (next: 'SHARED' | 'OWN_ONLY') => {
      const previous = scope
      setScope(next)
      setBusy(true)
      setError(null)
      setSaved(false)
      try {
        const res = await fetch(`/api/church/${churchId}/theology/settings`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ comparisonScope: next }),
        })
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string }
          // Put the control back where it was. A toggle that stays moved after
          // a failed save tells the admin something untrue about their church.
          setScope(previous)
          setError(body.error ?? 'That could not be saved.')
          return
        }
        setSaved(true)
      } catch {
        setScope(previous)
        setError('That could not be saved. Check your connection and try again.')
      } finally {
        setBusy(false)
      }
    },
    [churchId, scope]
  )

  const contributed =
    initial.contributed.sharedResearch + initial.contributed.public

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base text-slate-800">Research scope</CardTitle>
        <CardDescription>
          How far your members&rsquo; theological research reaches when they compare sources.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <fieldset className="space-y-3" disabled={busy}>
          <legend className="sr-only">Research scope for this congregation</legend>
          {CHOICES.map((choice) => (
            <label
              key={choice.value}
              className={`flex cursor-pointer gap-3 rounded-md border p-3 ${
                scope === choice.value
                  ? 'border-plum-700 bg-plum-50/40'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <input
                type="radio"
                name="theology-comparison-scope"
                value={choice.value}
                checked={scope === choice.value}
                onChange={() => void save(choice.value)}
                className="mt-1"
              />
              <span>
                <span className="block text-sm font-medium text-slate-900">{choice.label}</span>
                <span className="block text-sm text-slate-600">{choice.detail}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div aria-live="polite" className="min-h-[1.25rem]">
          {busy ? (
            <p className="flex items-center gap-1.5 text-sm text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Saving
            </p>
          ) : null}
          {saved && !busy ? (
            <p className="flex items-center gap-1.5 text-sm text-emerald-700">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Saved
            </p>
          ) : null}
          {error ? <p className="text-sm text-rose-700">{error}</p> : null}
        </div>

        <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
          <h4 className="text-sm font-medium text-slate-800">
            This setting does not change what you share
          </h4>
          <p className="mt-1 text-sm text-slate-600">
            What your congregation contributes is decided one source at a time, when you publish
            it. You have {contributed === 1 ? '1 source' : `${contributed} sources`} published
            beyond this church
            {initial.contributed.tenant > 0
              ? `, and ${initial.contributed.tenant} kept to your own members`
              : ''}
            . Choosing &ldquo;our own material only&rdquo; above retracts none of them.
          </p>
          <p className="mt-1 text-sm text-slate-600">
            You have curated {initial.questions.published}{' '}
            {initial.questions.published === 1 ? 'question' : 'questions'}
            {initial.questions.draft > 0 ? `, with ${initial.questions.draft} still in draft` : ''}.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
