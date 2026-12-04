'use client'

/**
 * The member's own control over whether their questions are kept.
 *
 * Opt-in, and the full wording is on the page rather than behind a link. What
 * is being asked for is that a leader of their own congregation may read a
 * question they typed to a marriage counselling assistant, and a one-line
 * "help us improve answers" with the detail a click away would not be consent
 * to that.
 *
 * Withdrawal says what it does -- deletes, not hides -- because that is the
 * only reason the button is worth pressing.
 */
import { useState } from 'react'

export function EvalConsentCard({
  termsText,
  termsSha256,
  consented,
  stale,
}: {
  termsText: string
  termsSha256: string
  consented: boolean
  stale: boolean
}) {
  const [on, setOn] = useState(consented)
  const [ticked, setTicked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  async function send(action: 'grant' | 'withdraw') {
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      const res = await fetch('/api/privacy/eval-consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'grant' ? { action, termsText, termsSha256, acknowledged: ticked } : { action }
        ),
      })
      const body = (await res.json().catch(() => ({}))) as {
        error?: string
        questionsDeleted?: number
      }
      if (!res.ok) {
        setError(body.error ?? 'That could not be saved.')
        return
      }
      setOn(action === 'grant')
      setTicked(false)
      setNote(
        action === 'grant'
          ? 'Thank you. You can turn this off again at any time.'
          : `Turned off. ${body.questionsDeleted ?? 0} question${
              body.questionsDeleted === 1 ? '' : 's'
            } deleted.`
      )
    } catch {
      setError('That could not be sent. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-testid="eval-consent">
      {stale && on ? (
        <p className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          We have changed what this covers since you agreed, so it is paused. Read it again below
          and turn it back on if you are happy with it.
        </p>
      ) : null}

      <p className="text-sm text-slate-700">
        Currently{' '}
        <span className="font-medium">{on && !stale ? 'on' : 'off'}</span>. Saying no changes
        nothing about the help you get.
      </p>

      <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
        {termsText}
      </pre>

      {on && !stale ? (
        <button
          type="button"
          onClick={() => send('withdraw')}
          disabled={busy}
          className="mt-3 rounded border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 disabled:opacity-50"
        >
          {busy ? 'Turning off...' : 'Turn off and delete what was kept'}
        </button>
      ) : (
        <div className="mt-3 space-y-2">
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={ticked}
              onChange={(e) => setTicked(e.target.checked)}
              className="mt-0.5"
            />
            <span>I have read the above and agree to my questions being kept.</span>
          </label>
          <button
            type="button"
            onClick={() => send('grant')}
            disabled={busy || !ticked}
            className="rounded bg-slate-800 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Turn on'}
          </button>
        </div>
      )}

      {note ? (
        <p className="mt-2 text-sm text-slate-600" role="status">
          {note}
        </p>
      ) : null}
      {error ? (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
