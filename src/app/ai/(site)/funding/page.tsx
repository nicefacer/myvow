import Link from 'next/link'
import { ArrowRight, FileText, Scale, Wallet } from 'lucide-react'
import { MARKET_STATS, BOARD_SEATS, RISKS } from '@/lib/ai-funding'
import { mainSiteUrl } from '@/lib/site-urls'

export const metadata = {
  title: 'Funding',
  description:
    'The ChatRestore founding-supporter round: the ask, the governance, the risks we have named, and where the full prospectus lives.',
}

/** The full prospectus and deck stay on the main site. */
const MAIN_SITE = mainSiteUrl()

const ROUND = [
  { label: 'Raising', value: '$300K' },
  { label: 'Equity offered', value: '30%' },
  { label: 'Stage', value: 'Founding supporter' },
  { label: 'Target launch', value: '1 Oct 2026' },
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
          <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose">Funding</p>
          <h1 className="mt-4 max-w-3xl font-serif text-4xl font-bold leading-tight md:text-5xl">
            Where machine meets the Word
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/65">
            We are raising a founding-supporter round to finish training ChatRestore and take it to
            launch. This page is the summary. The full prospectus — cost model, projections, stress
            test, cap table and exit terms — is on the main site.
          </p>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ROUND.map((item) => (
              <div
                key={item.label}
                className="rounded-2xl border border-white/10 bg-white/[0.04] px-6 py-5"
              >
                <p className="text-2xl font-bold">{item.value}</p>
                <p className="mt-0.5 text-xs uppercase tracking-wider text-white/40">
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
              Read the full prospectus <ArrowRight className="h-4 w-4" />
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

      {/* ---------------------------------------------------------- The market */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">Why now</h2>
          <p className="mt-3 max-w-2xl text-white/55">
            The addressable need is not speculative. It is the largest under-served pastoral care
            market in the country.
          </p>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {MARKET_STATS.map((stat) => (
              <div
                key={stat.label}
                className="rounded-2xl border border-white/10 bg-mv-ink p-7 text-center"
              >
                <p className="font-serif text-4xl font-bold text-mv-rose">{stat.value}</p>
                <p className="mt-3 text-sm leading-relaxed text-white/55">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------- Where it goes */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <div className="flex items-center gap-3">
            <Wallet className="h-5 w-5 text-mv-rose" />
            <h2 className="font-serif text-3xl font-bold">What the money does</h2>
          </div>
          <p className="mt-3 max-w-2xl text-white/55">
            The round funds the model, not a marketing push. Detail and figures are in the
            prospectus.
          </p>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {[
              {
                title: 'Finish the training run',
                body: 'Continued pre-training, supervised fine-tuning and preference alignment across both Llama 3.1 variants, plus the counsellor review panel that produces the preference data.',
              },
              {
                title: 'Build the evaluation suite',
                body: 'The safety and domain evals that decide whether a checkpoint ships, and the independent verification that follows them.',
              },
              {
                title: 'Serve it reliably',
                body: 'Serverless inference so cost tracks usage, the crisis-escalation rota behind it, and the infrastructure to run in a customer network when required.',
              },
            ].map((item) => (
              <div key={item.title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-7">
                <h3 className="text-lg font-semibold">{item.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-white/60">{item.body}</p>
              </div>
            ))}
          </div>

          <Link
            href="/milestones"
            className="mt-10 inline-flex items-center gap-2 text-sm font-semibold text-mv-rose hover:text-mv-rose-soft"
          >
            See what has already shipped <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* ---------------------------------------------------------- Governance */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <div className="flex items-center gap-3">
            <Scale className="h-5 w-5 text-mv-rose" />
            <h2 className="font-serif text-3xl font-bold">Governance</h2>
          </div>
          <p className="mt-3 max-w-2xl text-white/55">
            Five board seats. Two are held by supporters, so capital has a real voice without
            control of the mission.
          </p>

          <div className="mt-10 overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-white/[0.04] text-xs uppercase tracking-wider text-white/45">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Seat</th>
                  <th className="px-5 py-3.5 font-medium">Role</th>
                  <th className="px-5 py-3.5 font-medium">Focus</th>
                  <th className="px-5 py-3.5 font-medium">Held by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {BOARD_SEATS.map((seat) => (
                  <tr key={seat.seat}>
                    <td className="px-5 py-4 font-mono text-white/40">{seat.seat}</td>
                    <td className="px-5 py-4 font-semibold text-white">{seat.role}</td>
                    <td className="px-5 py-4 text-white/60">{seat.focus}</td>
                    <td className="px-5 py-4">
                      <span
                        className={
                          seat.aligned
                            ? 'rounded-full bg-white/[0.07] px-2.5 py-1 text-xs text-white/55'
                            : 'rounded-full bg-mv-rose/15 px-2.5 py-1 text-xs font-semibold text-mv-rose'
                        }
                      >
                        {seat.aligned ? 'Founding team' : 'Supporter'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------------- Risks */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">Risks we have named</h2>
          <p className="mt-3 max-w-2xl text-white/55">
            The three most likely ways this fails, and what we have done about each. The prospectus
            carries the full list.
          </p>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {RISKS.map((risk) => (
              <div key={risk.title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-7">
                <risk.icon className="h-6 w-6 text-mv-rose" />
                <h3 className="mt-5 text-lg font-semibold">{risk.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-white/60">{risk.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="container mx-auto px-4 py-20 text-center">
        <h2 className="font-serif text-3xl font-bold">Become a founding supporter</h2>
        <p className="mx-auto mt-3 max-w-lg leading-relaxed text-white/60">
          The prospectus has the terms, the cap table and the supporter form.
        </p>
        <a
          href={`${MAIN_SITE}/chatrestore-funding`}
          className="mt-8 inline-flex items-center gap-2 rounded-xl bg-mv-rose px-7 py-3.5 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
        >
          Read the full prospectus <ArrowRight className="h-4 w-4" />
        </a>
      </section>
    </>
  )
}
