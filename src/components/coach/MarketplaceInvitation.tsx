import Link from 'next/link'
import { ArrowRight, Check, Lock } from 'lucide-react'
import {
  MARKETPLACE_BENEFITS,
  MARKETPLACE_STANDARDS,
  TAKE_RATE_LABEL,
  TAKE_RATE_SHORT_TERMS,
} from '@/lib/coach-marketplace'

/**
 * The clinician-facing pitch that closes the Matrimony+ landing page.
 *
 * It sits after the couple-facing pillars, so the copy must stand on its own
 * rather than referring to a directory beside it — the directory is a separate
 * page, linked from here.
 */
export function MarketplaceInvitation() {
  return (
    <section id="for-clinicians" className="scroll-mt-20 border-t border-mv-plum/10 bg-mv-plum">
      <div className="container mx-auto px-4 py-20 md:py-24">
        {/* ------------------------------------------------------------ Head */}
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-mv-rose-soft">
            <Lock className="h-3.5 w-3.5" />
            For licensed clinicians
          </span>

          <h2 className="mt-6 font-serif text-3xl font-bold leading-tight text-white md:text-5xl">
            Our counsellor directory is not open
          </h2>

          <p className="mt-5 text-lg leading-relaxed text-white/70">
            Every counsellor listed on Matrimony+ cleared licence verification and a written
            theological review before a single couple could see them. That is what the badge on a
            profile is worth — and it is why the couples who reach one arrive ready to begin.
          </p>

          <Link
            href="/coach/meet-your-coach"
            className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-mv-rose-soft hover:text-white"
          >
            See who is listed <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* -------------------------------------------------------- Benefits */}
        <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {MARKETPLACE_BENEFITS.map((benefit) => (
            <div
              key={benefit.title}
              className="rounded-2xl border border-white/10 bg-white/[0.06] p-6 transition-colors hover:border-mv-rose/40"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-mv-rose/20">
                <benefit.icon className="h-5 w-5 text-mv-rose-soft" />
              </div>
              <h3 className="mt-5 font-semibold leading-snug text-white">
                {benefit.title}
                {/* In the heading, not a corner badge, so it is read as part
                    of the claim and reaches a screen reader in order. */}
                {benefit.status === 'planned' && (
                  <span className="ml-2 rounded-full border border-amber-300/60 bg-amber-300/10 px-2 py-0.5 align-middle text-[11px] font-medium text-amber-200">
                    Partly on the roadmap
                  </span>
                )}
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-white/60">{benefit.body}</p>
            </div>
          ))}
        </div>

        {/* ------------------------------------------------- Standards + CTA */}
        <div className="mt-16 grid gap-8 rounded-3xl border border-white/10 bg-white/[0.04] p-8 md:p-12 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div>
            <h3 className="font-serif text-2xl font-bold text-white md:text-3xl">
              What a listing requires
            </h3>
            <p className="mt-3 text-white/60">
              We would rather turn away a qualified counsellor than publish one we have not checked.
            </p>

            <ul className="mt-7 space-y-3">
              {MARKETPLACE_STANDARDS.map((standard) => (
                <li key={standard} className="flex gap-3 text-sm text-white/75">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-mv-rose-soft" />
                  {standard}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl bg-white/[0.07] p-7 text-center">
            <p className="font-serif text-4xl font-bold text-white">{TAKE_RATE_LABEL}</p>
            <p className="mt-2 text-sm text-white/60">
              Flat {TAKE_RATE_SHORT_TERMS}, both deducted from each payment. No listing fee, no
              monthly fee, no charge until a milestone completes.
            </p>

            <Link
              href="/coach/apply"
              className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-mv-rose px-6 py-3.5 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
            >
              Apply to join the marketplace <ArrowRight className="h-4 w-4" />
            </Link>

            <p className="mt-3 text-xs text-white/45">
              Roughly 15 minutes. Licence details required.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
