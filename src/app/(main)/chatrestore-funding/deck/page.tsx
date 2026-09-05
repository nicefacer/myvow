'use client'

import Link from 'next/link'
import { Printer, ArrowLeft, Shield, Workflow, BookOpenText, Sparkles, RotateCw, Check } from 'lucide-react'
import { GrowthChart } from '@/components/chatrestore/growth-chart'

function Slide({
  num,
  label,
  children,
  bg = 'bg-mv-mist-soft',
}: {
  num: number
  label: string
  children: React.ReactNode
  bg?: string
}) {
  return (
    <section
      className={
        'print-slide relative w-full min-h-[calc(100vh-4rem)] md:min-h-screen flex flex-col justify-center overflow-hidden ' +
        bg
      }
    >
      <div className="absolute top-4 sm:top-6 left-4 sm:left-8 text-[10px] sm:text-xs uppercase tracking-[0.25em] text-mv-plum/50">
        <span className="font-semibold">ChatRestore</span> · Slide {num} · {label}
      </div>
      <div className="w-full container px-4 sm:px-8 py-16 sm:py-20">{children}</div>
      <div className="absolute bottom-4 sm:bottom-6 right-4 sm:right-8 text-[10px] sm:text-xs uppercase tracking-[0.25em] text-mv-plum/40">
        Where Machine Meets The WORD
      </div>
    </section>
  )
}

export default function DeckPage() {
  return (
    <div className="bg-mv-mist-soft text-mv-ink">
      {/* Toolbar — hidden on print */}
      <div className="no-print sticky top-0 z-40 bg-mv-plum text-mv-mist border-b border-mv-mist/10">
        <div className="container px-4 py-3 flex items-center justify-between gap-2">
          <Link href="/chatrestore-funding" className="inline-flex items-center gap-2 text-xs sm:text-sm text-mv-mist/80 hover:text-mv-rose transition">
            <ArrowLeft className="w-4 h-4" />
            Back to landing
          </Link>
          <div className="text-xs sm:text-sm text-mv-mist/60 hidden sm:block">
            10-slide printable pitch
          </div>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-lg bg-mv-rose text-plum-950 px-4 py-2 text-sm font-semibold hover:bg-mv-rose-soft transition min-h-[40px]"
          >
            <Printer className="w-4 h-4" />
            Download PDF
          </button>
        </div>
      </div>

      {/* Slide 1 — Cover */}
      <Slide num={1} label="Cover" bg="mv-gradient-hero !text-mv-mist">
        <div className="max-w-3xl mx-auto text-center text-mv-mist">
          <span className="inline-flex items-center gap-2 rounded-full bg-mv-mist/10 backdrop-blur px-4 py-1.5 text-xs uppercase tracking-widest border border-mv-mist/20 mb-8">
            A MyVow initiative
          </span>
          <h1 className="font-serif text-4xl sm:text-5xl md:text-7xl leading-tight font-semibold">
            ChatRestore
          </h1>
          <p className="mt-4 text-lg sm:text-xl md:text-2xl text-mv-rose font-serif italic">
            Where Machine Meets The WORD
          </p>
          <p className="mt-8 text-sm sm:text-base md:text-lg text-mv-mist/80 max-w-xl mx-auto">
            A faith-based AI companion restoring marriages from the inside out.
          </p>
          <p className="mt-10 text-xs sm:text-sm uppercase tracking-[0.3em] text-mv-mist/50">
            Seed round · $300,000 · Launch October 1, 2026
          </p>
        </div>
      </Slide>

      {/* Slide 2 — Problem */}
      <Slide num={2} label="The heartbreaking problem" bg="bg-white">
        <div className="max-w-4xl mx-auto">
          <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">The problem</span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
            Millions of women navigate the silent agony of betrayal, coldness, and broken hope — alone.
          </h2>
          <p className="mt-4 text-mv-ink/75 text-base sm:text-lg">
            Secular options default to swift, expensive divorces. There is almost nothing for the woman who wants to <em>stand</em>.
          </p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 mt-8">
            {[
              ['40%', 'US marriages end in divorce'],
              ['69%', 'Divorces initiated by women'],
              ['$15K', 'Median divorce cost'],
              ['24M', 'Women facing marital crisis'],
            ].map(([v, l]) => (
              <div key={l} className="rounded-2xl bg-mv-mist-soft border border-mv-plum/10 p-4 sm:p-6 text-center">
                <div className="font-serif text-3xl sm:text-4xl text-mv-plum font-semibold">{v}</div>
                <div className="text-xs sm:text-sm text-mv-ink/70 mt-2">{l}</div>
              </div>
            ))}
          </div>
        </div>
      </Slide>

      {/* Slide 3 — Solution */}
      <Slide num={3} label="The secret friend" bg="bg-mv-plum !text-mv-mist">
        <div className="max-w-4xl mx-auto text-mv-mist">
          <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">The solution</span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl mt-3 leading-tight">
            A 24/7 secret friend that tells women what they need to hear.
          </h2>
          <p className="mt-4 text-mv-mist/80 text-base sm:text-lg max-w-2xl">
            Trained on scripture and pastoral counseling transcripts.
            Radical truth, deep empathy, unshakeable theological framework.
          </p>

          <div className="mt-8 rounded-3xl bg-mv-plum-soft/60 border border-mv-mist/10 p-4 sm:p-6 max-w-2xl">
            <div className="space-y-3 text-sm sm:text-base">
              <div className="rounded-2xl rounded-tl-sm bg-mv-mist/10 px-4 py-3 max-w-[85%]">
                He hasn&apos;t looked at me in weeks. I can&apos;t keep doing this.
              </div>
              <div className="rounded-2xl rounded-tr-sm bg-mv-rose/90 text-mv-plum px-4 py-3 max-w-[85%] ml-auto">
                I hear you. What you carry is real — and it is not your final chapter.
                <span className="block italic text-xs mt-2">Isaiah 61:1 — He hath sent me to heal the brokenhearted.</span>
              </div>
            </div>
          </div>
        </div>
      </Slide>

      {/* Slide 4 — Technology */}
      <Slide num={4} label="Technology meets The Word" bg="bg-white">
        <div className="max-w-5xl mx-auto">
          <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">Architecture</span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
            Five layers between input and answer.
          </h2>
          <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { icon: Shield, title: 'Safety Rail', tech: 'NVIDIA NeMo' },
              { icon: Workflow, title: 'Dialogue State', tech: 'LangGraph' },
              { icon: BookOpenText, title: 'Scripture Vault', tech: 'RAG' },
              { icon: Sparkles, title: 'Core LLM', tech: 'Custom-tuned' },
              { icon: RotateCw, title: 'Data Flywheel', tech: 'Supabase' },
            ].map((s, i) => (
              <li key={s.title} className="relative rounded-2xl bg-mv-mist-soft border border-mv-plum/10 p-4 sm:p-5">
                <div className="absolute -top-2 left-3 rounded-full bg-mv-plum text-mv-mist text-[10px] font-semibold px-2 py-0.5">
                  {i + 1}
                </div>
                <s.icon className="w-5 h-5 text-mv-rose mb-2" strokeWidth={1.6} />
                <div className="font-serif text-base sm:text-lg text-mv-plum leading-tight">{s.title}</div>
                <div className="text-[10px] text-mv-leaf uppercase tracking-wider mt-1">{s.tech}</div>
              </li>
            ))}
          </ol>
          <p className="mt-6 text-sm sm:text-base text-mv-ink/70 max-w-2xl">
            Proprietary safety guardrails paired with retrieval-augmented Scripture databases.
            Safe, compliant, algorithmically unshakeable.
          </p>
        </div>
      </Slide>

      {/* Slide 5 — Market validation */}
      <Slide num={5} label="Market validation" bg="mv-gradient-mist">
        <div className="max-w-4xl mx-auto">
          <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">Market</span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
            Faith tech is a proven, multi-billion dollar market.
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 mt-8">
            {[
              { name: 'Hallow', v: '$50M', r: 'Series C' },
              { name: 'Glorify', v: '$40M', r: 'Series A' },
              { name: 'YouVersion', v: '600M+', r: 'Installs' },
              { name: 'ChatRestore', v: '$300K', r: 'Seed', us: true },
            ].map((c) => (
              <div
                key={c.name}
                className={
                  'rounded-2xl border p-4 sm:p-5 text-center ' +
                  (c.us
                    ? 'bg-mv-plum text-mv-mist border-mv-rose shadow-lg'
                    : 'bg-white border-mv-plum/10')
                }
              >
                <div className={'text-[10px] uppercase tracking-wider ' + (c.us ? 'text-mv-rose' : 'text-mv-leaf')}>
                  {c.r}
                </div>
                <div className={'font-serif text-2xl sm:text-3xl mt-1 ' + (c.us ? 'text-mv-rose' : 'text-mv-plum')}>
                  {c.v}
                </div>
                <div className={'text-sm font-medium mt-1 ' + (c.us ? 'text-mv-mist' : 'text-mv-plum')}>
                  {c.name}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-6 text-sm sm:text-base text-mv-ink/70 max-w-2xl">
            Yet no enterprise-grade AI exists for marriage reconciliation grounded in scripture.
            <strong className="text-mv-plum"> ChatRestore captures a blue ocean.</strong>
          </p>
        </div>
      </Slide>

      {/* Slide 6 — Flywheel + pricing */}
      <Slide num={6} label="Data flywheel & tiers" bg="bg-white">
        <div className="max-w-5xl mx-auto">
          <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">Business model</span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
            Free tier feeds the flywheel. Premium tier funds the future.
          </h2>
          <div className="grid gap-3 sm:gap-4 md:grid-cols-3 mt-8">
            {[
              { name: 'Free', price: '$0', body: '200 messages/mo (in + out) · custom serverless model · thumbs-up retrains the AI' },
              { name: 'Covenant Stander', price: '$19.99', body: 'Unlimited · Scripture Vault RAG · high-margin driver', highlight: true },
              { name: 'Miracle Mirror', price: '$49.99', body: 'Frontier models · custom audio prayers · max ARPU' },
            ].map((t) => (
              <div
                key={t.name}
                className={
                  'rounded-2xl border p-5 ' +
                  (t.highlight
                    ? 'bg-mv-plum text-mv-mist border-mv-rose'
                    : 'bg-mv-mist-soft border-mv-plum/10')
                }
              >
                <div className={'text-xs uppercase tracking-wider ' + (t.highlight ? 'text-mv-rose' : 'text-mv-leaf')}>
                  {t.name}
                </div>
                <div className={'font-serif text-3xl sm:text-4xl mt-2 ' + (t.highlight ? 'text-mv-rose' : 'text-mv-plum')}>
                  {t.price}<span className="text-sm text-current/60">/mo</span>
                </div>
                <p className={'text-sm mt-3 ' + (t.highlight ? 'text-mv-mist/85' : 'text-mv-ink/75')}>{t.body}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-sm sm:text-base text-mv-ink/75 max-w-3xl">
            Serverless architecture: <strong>$0.0002/message</strong>. One paid subscriber funds 100 free-tier users.
            Gross margin above <strong>82%</strong>.
          </p>
        </div>
      </Slide>

      {/* Slide 7 — GTM */}
      <Slide num={7} label="Go to market" bg="mv-gradient-mist">
        <div className="max-w-4xl mx-auto">
          <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">Launch plan</span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
            Launch through the church, scale through content, retain through outcomes.
          </h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {[
              { t: 'Church networks', b: 'Marriage ministries, counseling pastors, denominational partners.' },
              { t: 'Trusted creators', b: 'High-trust affiliate partnerships with Christian marriage content creators.' },
              { t: 'Direct search', b: 'Long-tail search terms women type in the darkest moments of the night.' },
            ].map((c) => (
              <div key={c.t} className="rounded-2xl bg-white border border-mv-plum/10 p-5">
                <div className="font-serif text-xl text-mv-plum">{c.t}</div>
                <p className="text-sm text-mv-ink/75 mt-2">{c.b}</p>
              </div>
            ))}
          </div>
          <div className="mt-10 rounded-full bg-mv-plum text-mv-mist px-6 py-3 inline-flex items-center gap-3 text-sm sm:text-base font-semibold">
            <span className="w-2 h-2 rounded-full bg-mv-rose animate-pulse" />
            Public launch · October 1, 2026
          </div>
        </div>
      </Slide>

      {/* Slide 8 — Financial traction chart */}
      <Slide num={8} label="5-year traction" bg="bg-white">
        <div className="max-w-5xl mx-auto">
          <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">Financials</span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
            $1.2M → $36M ARR by Year 5.
          </h2>
          <div className="mt-6 rounded-3xl bg-mv-mist-soft border border-mv-plum/10 p-4 sm:p-6">
            <GrowthChart />
          </div>
          <p className="mt-4 text-sm text-mv-ink/70">
            Conservative 5% free-to-paid conversion · $240 blended ARPU · serverless margins pinned to usage.
          </p>
        </div>
      </Slide>

      {/* Slide 9 — Risks */}
      <Slide num={9} label="Risks & defenses" bg="mv-gradient-mist">
        <div className="max-w-4xl mx-auto">
          <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">Defensive strategy</span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
            Every risk has a mechanism.
          </h2>
          <div className="mt-8 space-y-3">
            {[
              { t: 'App Store rejection', b: 'Positioned as Spiritual Mentorship Companion — no clinical terminology in metadata.' },
              { t: 'AI hallucination', b: 'NVIDIA NeMo rails intercept unsafe language; abuse triggers a static human lifeline screen.' },
              { t: 'Server cost blowout', b: 'Serverless pay-per-message; one subscriber funds ~100 free users.' },
            ].map((r) => (
              <div key={r.t} className="rounded-2xl bg-white border border-mv-plum/10 p-4 sm:p-5 flex gap-4 items-start">
                <Check className="w-5 h-5 text-mv-rose flex-shrink-0 mt-0.5" />
                <div>
                  <div className="font-serif text-lg text-mv-plum">{r.t}</div>
                  <p className="text-sm text-mv-ink/75 mt-1">{r.b}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Slide>

      {/* Slide 10 — Ask */}
      <Slide num={10} label="The invitation" bg="bg-mv-plum !text-mv-mist">
        <div className="max-w-4xl mx-auto text-mv-mist text-center">
          <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">The ask</span>
          <h2 className="font-serif text-4xl sm:text-5xl md:text-6xl mt-3 leading-tight">
            $300,000 · 15–20% supporter equity · 1 board seat.
          </h2>
          <p className="mt-6 text-mv-mist/80 text-base sm:text-lg max-w-2xl mx-auto">
            Target: profitability by Q2 2027. Exit paths: dividend distributions or strategic acquisition
            by faith-media networks within 3–5 years.
          </p>
          <div className="mt-10 grid gap-3 sm:gap-4 md:grid-cols-3 max-w-2xl mx-auto">
            {[
              ['$300K', 'Seed target'],
              ['15–20%', 'Supporter equity'],
              ['82%+', 'Gross margin'],
            ].map(([v, l]) => (
              <div key={l} className="rounded-2xl bg-mv-plum-soft/60 border border-mv-mist/10 p-4">
                <div className="font-serif text-3xl text-mv-rose font-semibold">{v}</div>
                <div className="text-xs uppercase tracking-wider text-mv-mist/70 mt-1">{l}</div>
              </div>
            ))}
          </div>
          <p className="mv-quote mt-10 text-sm sm:text-base border-mv-rose/60 max-w-xl mx-auto text-mv-mist/85">
            &ldquo;The Lord shall fight for you, and ye shall hold your peace.&rdquo;
            <br />
            <span className="not-italic text-xs uppercase tracking-widest text-mv-mist/50 mt-2 inline-block">Exodus 14:14</span>
          </p>
        </div>
      </Slide>
    </div>
  )
}
