'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { chatrestoreSiteHref } from '@/lib/site-urls'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Loader2,
  Lock,
  RotateCcw,
  Sparkles,
  X as XIcon,
} from 'lucide-react'

type Day = {
  id: string
  dayNumber: number
  emotionalFocus: string
  scripture: string
  scriptureReference: string
  actionItem: string
  communicationAction: string
  boundaryAction: string
  prayer: string
  reflectionPrompt: string
  progressCheck: string
  completedAt: string | null
  skippedAt: string | null
  userReflection: string | null
}

type Plan = {
  id: string
  pathway: string
  status: string
  startDate: string
  days: Day[]
}

type Response = {
  plan: Plan | null
  tier: 'PAID' | 'FREE'
  profile: { activePathway: string | null; pathwayDay: number | null }
}

export function PlanView() {
  const [data, setData] = useState<Response | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [openDay, setOpenDay] = useState<number>(1)
  // Why there is no plan to show, when the server would not send one.
  // 'paused': the member's counseling is closed (a panic or a safety lock) and
  // the plan, which is built from her case, is withheld until a verification
  // code reopens it. 'error': anything else. Before this, an error body was stored
  // as if it were a plan response and the page rendered an empty shell.
  const [unavailable, setUnavailable] = useState<'paused' | 'error' | null>(null)

  async function load() {
    setLoading(true)
    try {
      const res = await fetch('/api/chatrestore/plan', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json) {
        setData(null)
        setUnavailable(json?.code === 'CONVERSATION_CLOSED' ? 'paused' : 'error')
        return
      }
      setUnavailable(null)
      const plan = json as Response
      setData(plan)
      // Open the first not-yet-done day, else day 1
      const firstOpen = plan.plan?.days.find((d) => !d.completedAt && !d.skippedAt)?.dayNumber ?? 1
      setOpenDay(firstOpen)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  async function generate(force = false) {
    setGenerating(true)
    try {
      const res = await fetch('/api/chatrestore/plan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ force }),
      })
      if (res.status === 402) {
        alert('The 7-Day Restoration Plan is available on the Covenant Stander tier. Upgrade to unlock.')
        return
      }
      // A refusal (closed counseling, an expired session) is picked up by the
      // reload, which shows the matching state rather than a stale plan.
      await load()
    } finally {
      setGenerating(false)
    }
  }

  async function markDay(dayId: string, action: 'complete' | 'skip' | 'reopen') {
    // Optimistic UI
    setData((prev) => {
      if (!prev?.plan) return prev
      const now = new Date().toISOString()
      return {
        ...prev,
        plan: {
          ...prev.plan,
          days: prev.plan.days.map((d) =>
            d.id === dayId
              ? {
                  ...d,
                  completedAt: action === 'complete' ? now : action === 'reopen' ? null : d.completedAt,
                  skippedAt: action === 'skip' ? now : action === 'reopen' ? null : d.skippedAt,
                }
              : d
          ),
        },
      }
    })
    await fetch(`/api/chatrestore/plan/${dayId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action }),
    })
    // Refetch so plan status (COMPLETED) is picked up if 7/7 done
    void load()
  }

  const stats = useMemo(() => {
    if (!data?.plan) return { done: 0, skipped: 0, remaining: 7 }
    const done = data.plan.days.filter((d) => d.completedAt).length
    const skipped = data.plan.days.filter((d) => d.skippedAt).length
    return { done, skipped, remaining: 7 - done - skipped }
  }, [data])

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-mv-rose-ink" />
      </div>
    )
  }

  // ---------------- PAUSED ----------------
  // One screen for a panic and a safety lock alike, naming nothing from the
  // plan. The chat page is where the code step lives.
  if (unavailable === 'paused') {
    return (
      <div className="max-w-2xl mx-auto text-center px-4 py-16">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-mv-rose/15 flex items-center justify-center mb-6">
          <Lock className="w-8 h-8 text-mv-rose-ink" />
        </div>
        <h1 className="font-serif text-3xl sm:text-4xl text-mv-plum leading-tight">
          This is paused.
        </h1>
        <p className="text-mv-ink/70 text-base sm:text-lg mt-4 leading-relaxed">
          Enter a verification code to continue.
        </p>
        <div className="mt-8 flex justify-center">
          <Link
            href="/chatrestore/chat"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-plum text-mv-mist px-6 py-4 text-base font-semibold shadow-lg min-h-[48px]"
          >
            Unlock
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    )
  }

  if (unavailable === 'error') {
    return (
      <div className="max-w-2xl mx-auto text-center px-4 py-16">
        <p role="alert" className="text-mv-ink/70 text-base sm:text-lg leading-relaxed">
          Your plan could not be loaded. Please refresh the page, or sign in again.
        </p>
      </div>
    )
  }

  // ---------------- FREE TIER LOCK ----------------
  if (data && data.tier === 'FREE' && !data.plan) {
    return (
      <div className="max-w-2xl mx-auto text-center px-4 py-16">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-mv-rose/15 flex items-center justify-center mb-6">
          <Lock className="w-8 h-8 text-mv-rose-ink" />
        </div>
        <h1 className="font-serif text-3xl sm:text-4xl text-mv-plum leading-tight">
          Your 7-Day Restoration Plan awaits.
        </h1>
        <p className="text-mv-ink/70 text-base sm:text-lg mt-4 leading-relaxed">
          A personalized daily walk — scripture, a prayer, a boundary, one small action —
          drawn from your assessment and pathway. Included with{' '}
          <strong className="text-mv-plum">Covenant Stander</strong>.
        </p>
        <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href={chatrestoreSiteHref('/pricing')}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-plum text-mv-mist px-6 py-4 text-base font-semibold shadow-lg min-h-[48px]"
          >
            Upgrade to unlock
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/chatrestore/chat"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-mv-plum/20 text-mv-plum px-6 py-4 text-base font-semibold min-h-[48px]"
          >
            Continue in chat
          </Link>
        </div>
      </div>
    )
  }

  // ---------------- NO PLAN YET (paid) ----------------
  if (data && !data.plan) {
    return (
      <div className="max-w-2xl mx-auto text-center px-4 py-16">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-mv-rose/15 flex items-center justify-center mb-6">
          <Sparkles className="w-8 h-8 text-mv-rose-ink" />
        </div>
        <h1 className="font-serif text-3xl sm:text-4xl text-mv-plum leading-tight">
          Ready to walk this out one day at a time?
        </h1>
        <p className="text-mv-ink/70 text-base sm:text-lg mt-4 leading-relaxed">
          Your assessment gives us what we need to shape a 7-day plan for your specific situation.
          {data.profile.activePathway && (
            <>
              <br className="hidden sm:block" />
              We&apos;ll start from your active pathway:{' '}
              <strong className="text-mv-plum">{data.profile.activePathway}</strong>.
            </>
          )}
        </p>
        <button
          onClick={() => generate(false)}
          disabled={generating}
          className="mt-8 inline-flex items-center justify-center gap-2 rounded-xl bg-mv-plum text-mv-mist px-6 py-4 text-base font-semibold shadow-lg disabled:opacity-60 min-h-[48px]"
        >
          {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          Generate my 7-Day Plan
        </button>
      </div>
    )
  }

  if (!data?.plan) return null
  const plan = data.plan

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 sm:py-16">
      {/* Header */}
      <div className="mb-8 sm:mb-10">
        <div className="text-xs uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
          Your 7-Day Restoration Plan
        </div>
        <h1 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-2 leading-tight">
          {plan.pathway}
        </h1>
        <p className="text-mv-ink/70 text-sm sm:text-base mt-3">
          Started {new Date(plan.startDate).toLocaleDateString()} · {plan.status === 'COMPLETED' ? 'Completed' : 'In progress'}
        </p>

        {/* Stats */}
        <div className="mt-6 grid grid-cols-3 gap-3">
          <div className="rounded-2xl bg-white border border-mv-plum/10 p-4 text-center">
            <div className="font-serif text-3xl text-mv-plum">{stats.done}</div>
            <div className="text-xs uppercase tracking-wider text-mv-ink/65 mt-1">Completed</div>
          </div>
          <div className="rounded-2xl bg-white border border-mv-plum/10 p-4 text-center">
            <div className="font-serif text-3xl text-mv-leaf">{stats.skipped}</div>
            <div className="text-xs uppercase tracking-wider text-mv-ink/65 mt-1">Skipped</div>
          </div>
          <div className="rounded-2xl bg-white border border-mv-plum/10 p-4 text-center">
            <div className="font-serif text-3xl text-mv-rose-ink">{stats.remaining}</div>
            <div className="text-xs uppercase tracking-wider text-mv-ink/65 mt-1">To go</div>
          </div>
        </div>
      </div>

      {/* Days */}
      <div className="space-y-3">
        {plan.days.map((d) => (
          <DayCard
            key={d.id}
            day={d}
            isOpen={openDay === d.dayNumber}
            onToggle={() => setOpenDay(openDay === d.dayNumber ? -1 : d.dayNumber)}
            onMark={markDay}
          />
        ))}
      </div>

      {/* Regenerate */}
      <div className="mt-12 rounded-2xl bg-mv-mist-soft border border-mv-plum/10 p-6 text-center">
        <h3 className="font-serif text-xl text-mv-plum">Need a fresh 7 days?</h3>
        <p className="text-sm text-mv-ink/70 mt-2">
          {plan.status === 'COMPLETED'
            ? 'You finished this plan. Generating a new one will start a fresh week and archive this one in your history.'
            : "Generating a new plan will archive this one and start over — usually best after you've walked through most of the current days."}
        </p>
        <button
          onClick={() => {
            if (confirm('This will archive your current plan and generate a fresh 7 days. Continue?')) generate(true)
          }}
          disabled={generating}
          className="mt-4 inline-flex items-center gap-2 rounded-xl border border-mv-plum/20 bg-white text-mv-plum px-5 py-3 text-sm font-semibold hover:bg-mv-mist min-h-[44px] disabled:opacity-60"
        >
          {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
          Generate a new plan
        </button>
      </div>
    </div>
  )
}

function DayCard({
  day,
  isOpen,
  onToggle,
  onMark,
}: {
  day: Day
  isOpen: boolean
  onToggle: () => void
  onMark: (id: string, action: 'complete' | 'skip' | 'reopen') => void
}) {
  const done = Boolean(day.completedAt)
  const skipped = Boolean(day.skippedAt)

  const statusPill = done ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-mv-leaf/15 text-mv-leaf text-xs font-semibold px-2.5 py-1">
      <Check className="w-3 h-3" /> Done
    </span>
  ) : skipped ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-mv-ink/10 text-mv-ink/60 text-xs font-semibold px-2.5 py-1">
      Skipped
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-mv-rose/15 text-mv-rose-ink text-xs font-semibold px-2.5 py-1">
      Open
    </span>
  )

  return (
    <div
      className={
        'rounded-2xl border overflow-hidden transition ' +
        (isOpen
          ? 'bg-white border-mv-rose shadow-lg'
          : done
            ? 'bg-white/70 border-mv-plum/10'
            : 'bg-white border-mv-plum/10 shadow-sm')
      }
    >
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-4 px-4 sm:px-6 py-4 sm:py-5 min-h-[64px] text-left"
        aria-expanded={isOpen}
      >
        <div
          className={
            'w-10 h-10 sm:w-12 sm:h-12 rounded-xl font-serif text-lg sm:text-xl font-semibold flex items-center justify-center flex-shrink-0 ' +
            (done ? 'bg-mv-leaf/20 text-mv-leaf' : 'bg-mv-plum text-mv-rose-soft')
          }
        >
          {day.dayNumber}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs uppercase tracking-wider text-mv-ink/65 font-semibold">Day {day.dayNumber}</span>
            {statusPill}
          </div>
          <div className="font-serif text-base sm:text-lg text-mv-plum leading-snug mt-0.5 truncate">
            {day.emotionalFocus}
          </div>
        </div>
        <ChevronDown
          className={'w-5 h-5 text-mv-rose-ink flex-shrink-0 transition-transform ' + (isOpen ? 'rotate-180' : '')}
        />
      </button>

      {isOpen && (
        <div className="border-t border-mv-plum/10 px-4 sm:px-6 py-5 sm:py-6 space-y-5 text-sm sm:text-base">
          {/* Scripture */}
          <div className="rounded-xl bg-mv-mist-soft border-l-4 border-mv-rose px-4 py-3">
            <div className="text-xs uppercase tracking-wider text-mv-rose-ink font-semibold">Scripture</div>
            <p className="italic text-mv-plum mt-1 leading-relaxed">&ldquo;{day.scripture}&rdquo;</p>
            <div className="text-xs text-mv-ink/65 mt-1">{day.scriptureReference}</div>
          </div>

          <Field label="Today's action" body={day.actionItem} />
          <Field label="Communication" body={day.communicationAction} />
          <Field label="Boundary" body={day.boundaryAction} />

          <div className="rounded-xl bg-mv-plum text-mv-mist px-4 py-4">
            <div className="text-xs uppercase tracking-wider text-mv-rose-soft font-semibold">Prayer</div>
            <p className="mt-1 leading-relaxed">{day.prayer}</p>
          </div>

          <Field label="Reflection" body={day.reflectionPrompt} />
          <Field label="How you'll know" body={day.progressCheck} muted />

          {/* Actions */}
          <div className="pt-2 flex flex-wrap gap-2">
            {!done && !skipped && (
              <>
                <button
                  onClick={() => onMark(day.id, 'complete')}
                  className="inline-flex items-center gap-2 rounded-xl bg-mv-plum text-mv-mist px-4 py-3 text-sm font-semibold min-h-[44px] hover:bg-mv-plum-soft"
                >
                  <Check className="w-4 h-4" /> Mark today complete
                </button>
                <button
                  onClick={() => onMark(day.id, 'skip')}
                  className="inline-flex items-center gap-2 rounded-xl border border-mv-plum/20 bg-white text-mv-plum px-4 py-3 text-sm font-semibold min-h-[44px] hover:bg-mv-mist-soft"
                >
                  <XIcon className="w-4 h-4" /> Skip for now
                </button>
              </>
            )}
            {(done || skipped) && (
              <button
                onClick={() => onMark(day.id, 'reopen')}
                className="inline-flex items-center gap-2 rounded-xl border border-mv-plum/20 bg-white text-mv-plum px-4 py-3 text-sm font-semibold min-h-[44px] hover:bg-mv-mist-soft"
              >
                <RotateCcw className="w-4 h-4" /> Reopen this day
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Field({ label, body, muted = false }: { label: string; body: string; muted?: boolean }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-mv-rose-ink font-semibold">{label}</div>
      <p className={'mt-1 leading-relaxed ' + (muted ? 'text-mv-ink/65' : 'text-mv-ink/85')}>{body}</p>
    </div>
  )
}
