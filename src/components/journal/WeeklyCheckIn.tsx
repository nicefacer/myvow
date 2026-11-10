'use client'

import { useId, useState } from 'react'
import { Target, CheckCircle2, TrendingUp, TrendingDown } from 'lucide-react'
import { saveWeeklyCheckInAction } from '@/app/actions/journal'
import {
  CHECK_IN_DIMENSIONS,
  CHECK_IN_NOTE_MAX,
  SCORE_LABELS,
  averageScore,
  trendBetween,
  type CheckInScores,
  type CheckInView,
} from '@/lib/weekly-check-in-shared'

type Props = {
  /** Newest first. */
  initial: CheckInView[]
  /** ISO date (YYYY-MM-DD) of the current week's Monday. */
  currentWeekStart: string
  /** Injected in tests; defaults to the server action. */
  save?: typeof saveWeeklyCheckInAction
}

const EMPTY: CheckInScores = {
  emotionalStability: 0,
  boundaryConsistency: 0,
  communication: 0,
  spiritualPractice: 0,
  hope: 0,
}

function formatWeek(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function WeeklyCheckIn({ initial, currentWeekStart, save = saveWeeklyCheckInAction }: Props) {
  const [history, setHistory] = useState<CheckInView[]>(initial)
  const thisWeek = history.find((c) => c.weekStart === currentWeekStart) ?? null
  const [open, setOpen] = useState(false)
  const [scores, setScores] = useState<CheckInScores>(EMPTY)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const noteId = useId()

  const complete = CHECK_IN_DIMENSIONS.every((d) => scores[d.key] >= 1)
  const trend = trendBetween(history)

  function start() {
    setScores(thisWeek ? pick(thisWeek) : EMPTY)
    setNote(thisWeek?.note ?? '')
    setError(null)
    setJustSaved(false)
    setOpen(true)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!complete || saving) return
    setSaving(true)
    setError(null)
    const result = await save({ ...scores, note })
    setSaving(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setHistory((prev) => [result.checkIn, ...prev.filter((c) => c.weekStart !== result.checkIn.weekStart)])
    setOpen(false)
    setJustSaved(true)
  }

  return (
    <div className="bg-white rounded-3xl p-6 shadow-sm border border-mv-plum/10">
      <h3 className="text-lg font-serif font-bold text-mv-plum mb-4 flex items-center gap-2">
        <Target className="w-5 h-5 text-mv-rose-ink" /> Weekly Check-In
      </h3>

      {!open && (
        <>
          <p className="text-sm text-mv-ink/70 mb-4">
            Regularly assessing your emotional stability and boundary consistency helps AI tailor your restoration pathway.
          </p>

          {justSaved && (
            <p role="status" className="mb-3 flex items-center gap-2 text-sm font-semibold text-mv-leaf">
              <CheckCircle2 className="w-4 h-4" /> Check-in saved. Thank you for showing up for yourself.
            </p>
          )}

          {thisWeek && (
            <div className="mb-4 rounded-2xl bg-mv-mist-soft p-4 text-sm">
              <p className="font-semibold text-mv-plum">
                This week: {averageScore(thisWeek)} / 5 overall
              </p>
              <ul className="mt-2 space-y-1">
                {CHECK_IN_DIMENSIONS.map((d) => (
                  <li key={d.key} className="flex items-center justify-between gap-2">
                    <span className="text-mv-ink/70">{d.label}</span>
                    <span className="flex items-center gap-1 font-medium text-mv-ink">
                      {thisWeek[d.key]}/5
                      {trend && trend[d.key] > 0 && (
                        <TrendingUp className="w-3.5 h-3.5 text-mv-leaf" aria-label="up from last check-in" />
                      )}
                      {trend && trend[d.key] < 0 && (
                        <TrendingDown className="w-3.5 h-3.5 text-mv-rose-ink" aria-label="down from last check-in" />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {history.length > 1 && (
            <div className="mb-4" role="group" aria-label="Recent weeks">
              <p className="text-xs font-semibold uppercase text-mv-ink/65 mb-2">Recent weeks</p>
              <div className="flex items-end gap-2 h-16">
                {history
                  .slice(0, 8)
                  .reverse()
                  .map((c) => {
                    const avg = averageScore(c)
                    return (
                      <div key={c.weekStart} className="flex flex-1 flex-col items-center gap-1">
                        <div
                          className="w-full rounded-md bg-mv-rose/60"
                          style={{ height: `${(avg / 5) * 48}px` }}
                          title={`Week of ${formatWeek(c.weekStart)}: ${avg}/5`}
                        />
                        <span className="text-[11px] text-mv-ink/65">{formatWeek(c.weekStart)}</span>
                      </div>
                    )
                  })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={start}
            className="w-full py-2.5 bg-mv-mist-soft text-mv-plum text-sm font-bold rounded-xl border border-mv-plum/10 hover:bg-mv-mist transition-colors"
          >
            {thisWeek ? "Update This Week's Check-In" : 'Start Progress Check-In'}
          </button>
        </>
      )}

      {open && (
        <form onSubmit={submit} className="space-y-5">
          <p className="text-sm text-mv-ink/70">
            Rate each area from 1 (struggling) to 5 (strong). Only you can see this.
          </p>
          {CHECK_IN_DIMENSIONS.map((d) => (
            <fieldset key={d.key}>
              <legend className="text-sm font-semibold text-mv-plum">{d.question}</legend>
              <div className="mt-2 grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={d.label}>
                {[1, 2, 3, 4, 5].map((n) => {
                  const selected = scores[d.key] === n
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={`${d.label}: ${n} ${SCORE_LABELS[n]}`}
                      // Roving tabindex (APG radio group): one tab stop per question,
                      // arrow keys move and select within it.
                      tabIndex={selected || (!scores[d.key] && n === 1) ? 0 : -1}
                      onKeyDown={(e) => {
                        const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
                        if (!delta) return
                        e.preventDefault()
                        const next = ((n - 1 + delta + 5) % 5) + 1
                        setScores((s) => ({ ...s, [d.key]: next }))
                        const group = e.currentTarget.parentElement
                        ;(group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next - 1])?.focus()
                      }}
                      onClick={() => setScores((s) => ({ ...s, [d.key]: n }))}
                      className={`min-h-[44px] rounded-lg border py-2 text-sm font-bold transition-colors ${
                        selected
                          ? 'bg-mv-plum text-mv-mist border-mv-plum'
                          : 'bg-white text-mv-ink/70 border-mv-plum/15 hover:border-mv-plum/40'
                      }`}
                    >
                      {n}
                    </button>
                  )
                })}
              </div>
              <p className="mt-1 text-xs text-mv-ink/65" aria-live="polite">
                {scores[d.key] ? SCORE_LABELS[scores[d.key]] : 'Not rated yet'}
              </p>
            </fieldset>
          ))}

          <div>
            <label htmlFor={noteId} className="text-sm font-semibold text-mv-plum">
              Anything you want to remember about this week? (optional)
            </label>
            <textarea
              id={noteId}
              value={note}
              maxLength={CHECK_IN_NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              className="mt-2 w-full bg-mv-mist-soft rounded-xl border border-mv-plum/10 p-3 text-sm text-mv-ink resize-none focus:ring-1 focus:ring-mv-rose focus:border-mv-rose"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm font-medium text-mv-rose-ink">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={saving}
              className="flex-1 py-2.5 text-sm font-bold rounded-xl border border-mv-plum/15 text-mv-ink/70"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!complete || saving}
              className="flex-1 py-2.5 text-sm font-bold rounded-xl bg-mv-rose text-plum-950 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Check-In'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

function pick(c: CheckInView): CheckInScores {
  return {
    emotionalStability: c.emotionalStability,
    boundaryConsistency: c.boundaryConsistency,
    communication: c.communication,
    spiritualPractice: c.spiritualPractice,
    hope: c.hope,
  }
}
