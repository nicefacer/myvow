import Link from 'next/link'
import { ArrowRight, Check, Clock, Lock } from 'lucide-react'
import {
  MARKETPLACE_BENEFITS,
  TAKE_RATE_LABEL,
  TAKE_RATE_SHORT_TERMS,
} from '@/lib/coach-marketplace'

/**
 * Condensed clinician CTA for the directory page.
 *
 * A summary of the full pitch on /coach — the same eight benefits, reduced to
 * their headlines. Rendered as a server component with no client JS: it is
 * static markup, so it costs the page nothing at runtime.
 *
 * Placement is handled by CoachDirectory, which pins it to the top-right of
 * the hero from `lg` up and lets it stack in normal flow below that.
 */
export function MarketplaceSummaryCard() {
  return (
    <aside
      aria-labelledby="clinician-cta-heading"
      className="rounded-2xl border border-mv-plum/15 bg-white p-5 shadow-sm sm:p-6 lg:p-5"
    >
      <span className="inline-flex items-center gap-1.5 rounded-full bg-mv-plum/[0.07] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-mv-plum">
        <Lock className="h-3 w-3" />
        For licensed clinicians
      </span>

      <h2
        id="clinician-cta-heading"
        className="mt-3 font-serif text-lg font-bold leading-snug text-mv-plum"
      >
        Why counsellors list here
      </h2>

      <ul className="mt-3.5 space-y-1.5">
        {/* This card shows titles only, so a tick beside a title is the whole
            claim a reader gets. A benefit that is partly on the roadmap must
            not get a tick here, or the short form asserts more than the long
            form it summarises. */}
        {MARKETPLACE_BENEFITS.map((benefit) => (
          <li key={benefit.title} className="flex gap-2">
            {benefit.status === 'planned' ? (
              <Clock className="mt-[3px] h-3.5 w-3.5 shrink-0 text-mv-ink/65" aria-hidden />
            ) : (
              <Check className="mt-[3px] h-3.5 w-3.5 shrink-0 text-mv-rose-ink" aria-hidden />
            )}
            <span className="text-[13px] leading-snug text-mv-ink/75">
              {benefit.title}
              {benefit.status === 'planned' && (
                <span className="text-mv-ink/65"> (partly on the roadmap)</span>
              )}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-4 border-t border-mv-plum/10 pt-4">
        <Link
          href="/coach#for-clinicians"
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-mv-plum underline-offset-2 hover:text-mv-rose-ink hover:underline"
        >
          What a listing requires <ArrowRight className="h-3.5 w-3.5" />
        </Link>

        <div className="mt-3 flex items-baseline gap-2">
          <span className="font-serif text-3xl font-bold text-mv-plum">{TAKE_RATE_LABEL}</span>
          <span className="text-xs leading-tight text-mv-ink/65">
            {TAKE_RATE_SHORT_TERMS}
          </span>
        </div>

        <Link
          href="/coach/apply"
          className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-mv-plum px-5 text-sm font-semibold text-white transition-colors hover:bg-mv-plum-soft active:scale-[0.99]"
        >
          Apply to join the marketplace <ArrowRight className="h-4 w-4" />
        </Link>

        <p className="mt-2 text-center text-[11px] text-mv-ink/65">
          Roughly 15 minutes. Licence details required.
        </p>
      </div>
    </aside>
  )
}
