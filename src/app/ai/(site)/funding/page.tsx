import { ArrowRight, FileText, Wallet } from 'lucide-react'
import { RISKS } from '@/lib/ai-funding'
import { mainSiteUrl } from '@/lib/site-urls'

export const metadata = {
  title: 'Funding',
  description:
    'The MyVow ChatRestore pre-seed: the product, the validation plan, and the current fundraising target.',
}

/** The full prospectus and deck stay on the main site. */
const MAIN_SITE = mainSiteUrl()

const ROUND = [
  { label: 'Raising', value: '$350K' },
  { label: 'Target valuation cap', value: '< $4M' },
  { label: 'Stage', value: 'Pre-seed' },
  { label: 'Final instrument', value: 'To be agreed' },
]

export default function AiFundingPage() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-white/10">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_45%_at_50%_0%,hsl(var(--mv-rose)/0.18),transparent_70%)]"
        />
        <div className="container relative mx-auto px-4 py-20 md:py-24">
          <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">Funding</p>
          <h1 className="mt-4 max-w-3xl font-serif text-4xl font-bold leading-tight md:text-5xl">
            Where machine meets the Word
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/65">
            We are raising to complete domain adaptation and safety evaluation, launch a focused MVP,
            and measure real user demand. Current financing terms are a target, not a promise of
            returns or liquidity; definitive offering documents will govern any investment.
          </p>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ROUND.map((item) => (
              <div
                key={item.label}
                className="rounded-2xl border border-white/10 bg-white/[0.04] px-6 py-5"
              >
                <p className="text-2xl font-bold">{item.value}</p>
                <p className="mt-0.5 text-xs uppercase tracking-wider text-white/70">
                  {item.label}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-10 flex flex-wrap gap-3">
            <a
              href={`${MAIN_SITE}/chatrestore-funding`}
              className="inline-flex items-center gap-2 rounded-xl bg-mv-rose px-6 py-3 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
            >
              Request investor materials <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href={`${MAIN_SITE}/chatrestore-funding/deck`}
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
            >
              <FileText className="h-4 w-4" /> View the deck
            </a>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- The need */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">Why this problem</h2>
          <p className="mt-3 max-w-2xl text-white/55">
            Relationship distress is personal, faith context matters, and access to trusted human
            support can be limited between appointments. The first task is to validate this focused
            use case with real users&mdash;not to claim a market size we have not substantiated here.
          </p>
        </div>
      </section>

      {/* -------------------------------------------------------- Where it goes */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <div className="flex items-center gap-3">
            <Wallet className="h-5 w-5 text-mv-rose-ink" />
            <h2 className="font-serif text-3xl font-bold">What the money does</h2>
          </div>
          <p className="mt-3 max-w-2xl text-white/55">
            Capital is directed at product readiness, independent evaluation, trusted-channel
            testing, and the operating foundations needed to learn from launch.
          </p>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {[
              {
                title: 'Adapt and evaluate',
                body: 'Domain adaptation and a repeatable evaluation suite for quality, theological alignment, and safety.',
              },
              {
                title: 'Review safety independently',
                body: 'Red-team testing, independent review, clear escalation operations, and privacy and launch readiness.',
              },
              {
                title: 'Launch and validate',
                body: 'A focused MVP launch and tests of distribution through churches, counselors, and direct discovery; measure activation, retention, conversion, and cost to serve.',
              },
            ].map((item) => (
              <div key={item.title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-7">
                <h3 className="text-lg font-semibold">{item.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-white/60">{item.body}</p>
              </div>
            ))}
          </div>

          <a
            href={`${MAIN_SITE}/chatrestore-funding/deck`}
            className="mt-10 inline-flex items-center gap-2 text-sm font-semibold text-mv-rose-ink hover:text-mv-rose-soft"
          >
            Review the six-slide investor deck <ArrowRight className="h-4 w-4" />
          </a>
        </div>
      </section>

      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-16 text-center">
          <h2 className="font-serif text-3xl font-bold">Mission with accountability</h2>
          <p className="mx-auto mt-3 max-w-2xl text-white/55">
            MyVow is faith-led and committed to responsible product development. Governance rights,
            investor protections, and the financing instrument are not represented as finalized here;
            they will be described only in definitive offering documents.
          </p>
        </div>
      </section>

      {/* --------------------------------------------------------------- Risks */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">Risks we have named</h2>
          <p className="mt-3 max-w-2xl text-white/55">
            Key risks include safe and useful AI behavior, user adoption, and sustainable cost to
            serve. The mitigations below include work still to be completed in this round.
          </p>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {RISKS.map((risk) => (
              <div key={risk.title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-7">
                <risk.icon className="h-6 w-6 text-mv-rose-ink" />
                <h3 className="mt-5 text-lg font-semibold">{risk.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-white/60">{risk.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="container mx-auto px-4 py-20 text-center">
        <h2 className="font-serif text-3xl font-bold">Request an investor conversation</h2>
        <p className="mx-auto mt-3 max-w-lg leading-relaxed text-white/60">
          Ask for the product walkthrough, use-of-funds detail, and diligence materials.
        </p>
        <a
          href={`${MAIN_SITE}/chatrestore-funding`}
          className="mt-8 inline-flex items-center gap-2 rounded-xl bg-mv-rose px-7 py-3.5 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
        >
          View investor overview <ArrowRight className="h-4 w-4" />
        </a>
      </section>
    </>
  )
}
