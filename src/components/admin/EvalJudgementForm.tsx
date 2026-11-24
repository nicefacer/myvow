'use client'

/**
 * The passages for one question, each marked as answering it or not.
 *
 * Three states per passage, not two. "Not yet looked at" has to be
 * distinguishable from "looked at and it does not answer the question",
 * because the second is a real judgement that recall depends on and the first
 * is nothing. A pair of radio buttons starting unset says that; a checkbox
 * defaulting to off would silently record every passage a judge skipped as
 * irrelevant, which quietly deflates recall for the whole library.
 */
import { useState } from 'react'

export interface Candidate {
  passageKey: string
  documentTitle: string
  author: string | null
  content: string
  foundBy: string[]
  verdict: boolean | null
}

export function EvalJudgementForm({
  questionId,
  candidates,
}: {
  questionId: string
  candidates: Candidate[]
}) {
  const [verdicts, setVerdicts] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      candidates.filter((c) => c.verdict !== null).map((c) => [c.passageKey, c.verdict as boolean])
    )
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const decided = Object.keys(verdicts).length

  async function submit() {
    if (decided === 0) {
      setError('Mark at least one passage before saving.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/knowledge-eval/${questionId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          verdicts: Object.entries(verdicts).map(([passageKey, relevant]) => ({
            passageKey,
            relevant,
          })),
        }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        setError(body.error ?? 'Those verdicts could not be saved.')
        return
      }
      setSaved(true)
    } catch {
      setError('Those verdicts could not be sent. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  if (saved) {
    return (
      <p className="text-sm text-slate-600" role="status">
        Saved. Reload for the next question.
      </p>
    )
  }

  if (candidates.length === 0) {
    return (
      <p className="text-sm text-slate-600">
        No passage in this library matched the question at all. That is itself a result: reload to
        skip it.
      </p>
    )
  }

  return (
    <div className="space-y-3" data-testid="eval-judgement-form">
      {candidates.map((candidate) => (
        <div key={candidate.passageKey} className="rounded border border-slate-200 p-3">
          <p className="text-xs text-slate-500">
            {candidate.documentTitle}
            {candidate.author ? ` - ${candidate.author}` : ''}
            <span className="ml-2">found by {candidate.foundBy.join(', ')}</span>
          </p>
          <p className="mt-1 text-sm text-slate-800">{candidate.content}</p>
          <div className="mt-2 flex gap-4 text-sm">
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name={candidate.passageKey}
                checked={verdicts[candidate.passageKey] === true}
                onChange={() =>
                  setVerdicts((v) => ({ ...v, [candidate.passageKey]: true }))
                }
              />
              Answers it
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name={candidate.passageKey}
                checked={verdicts[candidate.passageKey] === false}
                onChange={() =>
                  setVerdicts((v) => ({ ...v, [candidate.passageKey]: false }))
                }
              />
              Does not
            </label>
          </div>
        </div>
      ))}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="rounded bg-slate-800 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? 'Saving...' : `Save ${decided} verdict${decided === 1 ? '' : 's'}`}
        </button>
        <span className="text-xs text-slate-500">
          {candidates.length - decided} not yet marked. Leaving one unmarked records nothing for it.
        </span>
      </div>

      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
