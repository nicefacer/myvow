import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { USE_CASES, groupUseCasesByCategory } from '@/lib/chatrestore-use-cases'

/**
 * The use-case index: one card per situation, grouped by who is in it.
 *
 * It exists because every other page on this subdomain describes the product
 * from the inside -- the pipeline, the model card, the benchmarks, the price.
 * None of them answers the only question a visitor in a bad week is actually
 * asking, which is whether this is for the thing happening in their house
 * right now. The cards are written in the reader's situation, not ours, and
 * each one opens a page that says plainly what the product does and where it
 * stops.
 *
 * All copy lives in src/lib/chatrestore-use-cases.ts. Nothing is written here.
 */
export const metadata: Metadata = {
  title: 'Use cases',
  description:
    'What ChatRestore is actually used for: standing for a marriage alone, the 2am hour, the fortnight after a disclosure, rebuilding trust, pastoral triage, congregation-wide care, and holding a client between sessions.',
}

export default function AiUseCasesPage() {
  const groups = groupUseCasesByCategory()

  return (
    <>
      {/* ---------------------------------------------------------------- Hero */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20 md:py-24">
          <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">Use cases</p>
          <h1 className="mt-4 max-w-3xl font-serif text-4xl font-bold leading-tight md:text-5xl">
            What people actually bring to it
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/65">
            {USE_CASES.length} situations, written as they arrive rather than as features. Each one
            says what the product does in that hour, what comes back, and the point at which it
            stops and hands you a person.
          </p>

          <div className="mt-9 flex flex-wrap gap-3">
            <Link
              href="/app"
              className="inline-flex items-center gap-2 rounded-lg bg-mv-rose px-5 py-3 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
            >
              Open ChatRestore <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-5 py-3 text-sm font-semibold text-white/80 transition-colors hover:border-white/30 hover:text-white"
            >
              See pricing
            </Link>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- The cards */}
      {groups.map((group, index) => (
        <section
          key={group.category.id}
          className={
            index % 2 === 0
              ? 'border-b border-white/10 bg-white/[0.02]'
              : 'border-b border-white/10'
          }
        >
          <div className="container mx-auto px-4 py-16 md:py-20">
            <h2 className="font-serif text-2xl font-bold md:text-3xl">{group.category.label}</h2>
            <p className="mt-3 max-w-2xl text-white/55">{group.category.blurb}</p>

            <ul className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {group.useCases.map((useCase) => (
                <li key={useCase.slug} className="flex">
                  <Link
                    href={`/use-cases/${useCase.slug}`}
                    className="group flex w-full flex-col rounded-2xl border border-white/10 bg-mv-ink p-7 transition-colors hover:border-mv-rose/40"
                  >
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-mv-rose/15">
                      <useCase.icon className="h-5 w-5 text-mv-rose-ink" />
                    </div>
                    <p className="mt-5 text-xs font-medium uppercase tracking-wider text-white/35">
                      {useCase.tag}
                    </p>
                    <h3 className="mt-2 text-lg font-semibold leading-snug group-hover:text-mv-rose">
                      {useCase.title}
                    </h3>
                    <p className="mt-3 flex-1 text-sm leading-relaxed text-white/60">
                      {useCase.summary}
                    </p>
                    <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-mv-rose">
                      Read the use case <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}

      {/* ------------------------------------------------------ Safety footer */}
      <section>
        <div className="container mx-auto px-4 py-16">
          <div className="flex max-w-3xl gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-7">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-mv-rose-ink" />
            <div className="text-sm leading-relaxed text-white/60">
              <p className="font-semibold text-white">None of these is a substitute for a person.</p>
              <p className="mt-2">
                ChatRestore is not therapy, not legal advice and not an emergency service. If you
                are in immediate danger, call 911. The 988 Suicide &amp; Crisis Lifeline is
                reachable by call or text, and the National Domestic Violence Hotline is
                1-800-799-7233, both free and 24 hours a day. What the product is allowed to do, and
                what it is never allowed to decide, is written down in the{' '}
                <Link href="/responsible-ai" className="text-mv-rose hover:underline">
                  Responsible AI Policy
                </Link>
                .
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
