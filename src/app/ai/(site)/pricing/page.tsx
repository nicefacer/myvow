import Link from 'next/link'
import { ArrowRight, Check, Mail } from 'lucide-react'
import {
  API_AVAILABLE,
  API_PRICING,
  API_VOLUME_DISCOUNTS,
  ENTERPRISE_TIERS,
  MYVOW_AI_TIERS,
} from '@/lib/pricing'

export const metadata = {
  title: 'Pricing',
  description:
    'ChatRestore pricing: free and paid individual plans, per-seat enterprise plans for churches and practices, and indicative per-token rates for the Qwen3.6-35B-A3B model it runs on Together AI.',
}

const FAQ = [
  {
    q: 'Is the free plan really free?',
    a: 'Yes. 12 messages in any 3 hours, no card. The full safety pipeline and crisis escalation are on every plan including this one — those are never a paid feature.',
  },
  {
    q: 'What counts as a seat?',
    a: 'One named person with their own login. Seats can be reassigned when someone leaves, but two people cannot share one.',
  },
  {
    q: 'How will API usage be billed?',
    a: 'When the API opens, per million tokens, input and output metered separately, billed monthly in arrears, with volume commitments reducing the rate. No keys are issued yet.',
  },
  {
    q: 'Can we run the model ourselves?',
    a: 'That is planned for the Enterprise plan, not available yet. It is Qwen3.6-35B-A3B served on Together AI, and its Apache 2.0 licence puts no restriction on where it runs, so a VPC or on-premise deployment is a normal path to build; talk to us if you need it and we will tell you the timeline.',
  },
  {
    q: 'Do you train on our conversations?',
    a: 'No, on any plan. When we fine-tune, it will start with the open-source Bible and other open-licence corpora, then licensed corpora and counsellor-authored exemplars, never your conversations. Today the MVP runs the base Qwen3.6-35B-A3B checkpoint and no fine-tuning has happened at all.',
  },
]

export default function AiPricingPage() {
  return (
    <>
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20 text-center md:py-24">
          <h1 className="font-serif text-4xl font-bold leading-tight md:text-5xl">Pricing</h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-white/65">
            One model, three ways to buy it: for yourself, for your team, or by the token.
          </p>
          <nav className="mt-8 flex flex-wrap justify-center gap-2">
            {[
              { href: '#individual', label: 'Individual' },
              { href: '#enterprise', label: 'Enterprise' },
              { href: '#api', label: 'API' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-lg border border-white/15 px-4 py-2 text-sm font-medium text-white/75 transition-colors hover:border-mv-rose/50 hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>
      </section>

      {/* ---------------------------------------------------------- Individual */}
      <section id="individual" className="scroll-mt-20 border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">For individuals</h2>
          <p className="mt-3 max-w-2xl text-white/55">
            For the woman standing for her marriage. Cancel any time, from your own settings page.
          </p>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {MYVOW_AI_TIERS.map((tier) => (
              <div
                key={tier.id}
                className={
                  tier.highlight
                    ? 'relative flex flex-col rounded-2xl border-2 border-mv-rose bg-mv-rose/[0.07] p-7'
                    : 'relative flex flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-7'
                }
              >
                {tier.highlight && (
                  <span className="absolute -top-3 left-7 rounded-full bg-mv-rose px-3 py-1 text-[11px] font-semibold text-plum-950">
                    {tier.tag}
                  </span>
                )}
                <h3 className="text-lg font-semibold">{tier.name}</h3>
                <p className="mt-4 text-4xl font-bold">
                  {tier.price}
                  <span className="text-sm font-normal text-white/45">{tier.cadence}</span>
                </p>
                <ul className="mt-7 flex-1 space-y-3">
                  {tier.features.map((feature) => (
                    <li key={feature} className="flex gap-2.5 text-sm text-white/70">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-mv-rose" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <Link
                  href="/app"
                  className={
                    tier.highlight
                      ? 'mt-8 rounded-xl bg-mv-rose py-3 text-center text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft'
                      : 'mt-8 rounded-xl border border-white/20 py-3 text-center text-sm font-semibold text-white transition-colors hover:bg-white/10'
                  }
                >
                  {tier.id === 'FREE' ? 'Start free' : `Choose ${tier.name}`}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- Enterprise */}
      <section id="enterprise" className="scroll-mt-20 border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">For organisations</h2>
          <p className="mt-3 max-w-2xl text-white/55">
            Per seat, billed annually. For churches, counselling practices, ministries and health
            systems.
          </p>

          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-white/45">
            On HIPAA: the BAA and HIPAA obligations cover one thing -- sessions with a licensed
            clinical therapist booked through the marketplace. ChatRestore, pastoral coaching,
            courses and community are spiritual and educational support, not healthcare, so HIPAA
            does not reach them. That is not the same as unprotected: those lanes are covered by our
            privacy notice, by AES-256-GCM envelope encryption of sensitive records, and by a
            pseudonym that keeps a member&rsquo;s identity apart from their counselling content. Clergy
            and pastoral coaches are mandated reporters for abuse in many states, so confidentiality
            has the same limits there that it does in a church office.
          </p>

          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {ENTERPRISE_TIERS.map((tier) => (
              <div
                key={tier.id}
                className={
                  tier.highlight
                    ? 'relative flex flex-col rounded-2xl border-2 border-mv-rose bg-mv-rose/[0.07] p-7'
                    : 'relative flex flex-col rounded-2xl border border-white/10 bg-mv-ink p-7'
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold">{tier.name}</h3>
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-white/60">
                    {tier.seats}
                  </span>
                </div>
                <p className="mt-3 text-sm text-white/55">{tier.blurb}</p>
                <p className="mt-5 text-4xl font-bold">
                  {tier.price}
                  <span className="text-sm font-normal text-white/45">{tier.cadence}</span>
                </p>
                <ul className="mt-7 flex-1 space-y-3">
                  {tier.features.map((feature) => (
                    <li key={feature} className="flex gap-2.5 text-sm text-white/70">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-mv-rose" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <a
                  href={tier.ctaHref}
                  className={
                    tier.highlight
                      ? 'mt-8 rounded-xl bg-mv-rose py-3 text-center text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft'
                      : 'mt-8 rounded-xl border border-white/20 py-3 text-center text-sm font-semibold text-white transition-colors hover:bg-white/10'
                  }
                >
                  {tier.cta}
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------------- API */}
      <section id="api" className="scroll-mt-20 border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">API pricing</h2>
          <p className="mt-3 max-w-2xl text-white/55">
            Per 1M tokens, indicative. Both are the same base model — Qwen3.6-35B-A3B on Together
            AI — specialised by training data rather than parameter count, and the safety pipeline
            runs in front of both. Domain fine-tuning is planned, not yet done.
          </p>

          {!API_AVAILABLE && (
            <div
              role="note"
              className="mt-6 max-w-2xl rounded-xl border border-amber-300/40 bg-amber-300/[0.07] px-5 py-4 text-sm leading-relaxed text-amber-100"
            >
              <span className="font-semibold">The public API is not open yet.</span> These models
              power ChatRestore inside MyVow today; a per-token API you can buy keys against is a
              later step. The rates below are indicative of where it would land, not a price anyone
              can purchase at now.
            </div>
          )}

          <div className="mt-10 overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-white/[0.04] text-xs uppercase tracking-wider text-white/45">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Model</th>
                  <th className="px-5 py-3.5 font-medium">Base</th>
                  <th className="px-5 py-3.5 font-medium">Context</th>
                  <th className="px-5 py-3.5 font-medium">Input / 1M</th>
                  <th className="px-5 py-3.5 font-medium">Output / 1M</th>
                  <th className="px-5 py-3.5 font-medium">Best for</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {API_PRICING.map((row) => (
                  <tr key={row.model}>
                    <td className="px-5 py-4 font-mono text-[13px] text-mv-rose-ink">{row.label}</td>
                    <td className="px-5 py-4 text-white/70">{row.base}</td>
                    <td className="px-5 py-4 text-white/70">{row.context}</td>
                    <td className="px-5 py-4 font-semibold tabular-nums text-white">{row.input}</td>
                    <td className="px-5 py-4 font-semibold tabular-nums text-white">{row.output}</td>
                    <td className="px-5 py-4 text-white/60">{row.bestFor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="mt-14 text-lg font-semibold">Volume commitments</h3>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {API_VOLUME_DISCOUNTS.map((row) => (
              <div key={row.threshold} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <p className="text-sm text-white/60">{row.threshold}</p>
                <p className="mt-2 text-lg font-semibold text-mv-rose-ink">{row.discount}</p>
              </div>
            ))}
          </div>

          <p className="mt-8 max-w-2xl text-sm leading-relaxed text-white/45">
            No API keys are being issued yet. When the API opens, these rates are where we expect
            list pricing to land; they are indicative until then, not a committed price.
          </p>
        </div>
      </section>

      {/* ------------------------------------------------------------- Contact */}
      <section id="contact" className="scroll-mt-20 border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <div className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-mv-ink p-9 text-center">
            <Mail className="mx-auto h-7 w-7 text-mv-rose" />
            <h2 className="mt-5 font-serif text-2xl font-bold">Talk to us about seats or keys</h2>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-white/60">
              Tell us the size of your team and what you are trying to cover. We will come back with
              a plan and a quote, not a sales sequence.
            </p>
            <Link
              href="/contact"
              className="mt-7 inline-flex items-center gap-2 rounded-xl bg-mv-rose px-6 py-3 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
            >
              Contact us <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------------- FAQ */}
      <section className="container mx-auto px-4 py-20">
        <h2 className="font-serif text-3xl font-bold">Questions</h2>
        <dl className="mt-10 grid gap-6 md:grid-cols-2">
          {FAQ.map((item) => (
            <div key={item.q} className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
              <dt className="font-semibold text-white">{item.q}</dt>
              <dd className="mt-2.5 text-sm leading-relaxed text-white/60">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  )
}
