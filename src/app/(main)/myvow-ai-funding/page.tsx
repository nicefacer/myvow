import Link from 'next/link'
import type { Metadata } from 'next'
import {
  ArrowRight,
  Building2,
  Check,
  Church,
  Heart,
  MessageCircleHeart,
  Printer,
  Scale,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  TrendingUp,
  Users,
  UserRound,
  Wallet,
} from 'lucide-react'
import { ArchitectureFlow } from '@/components/myvow-ai/architecture-flow'
import { GrowthChart } from '@/components/myvow-ai/growth-chart'
import { SupporterForm } from '@/components/myvow-ai/supporter-form'
import { MyVowAIFAQ } from '@/components/myvow-ai/faq'
import { CrisisQuickStart } from '@/components/myvow-ai/CrisisQuickStart'

export const metadata: Metadata = {
  title: 'MyVow AI Funding — Where Machine Meets The WORD',
  description:
    'Back the scripture-trained AI restoration model behind MyVow. Founding-supporter seed round now open.',
  openGraph: {
    title: 'MyVow AI Funding — Where Machine Meets The WORD',
    description:
      'Back the model behind MyVow. $300K seed round, 30% equity, launching October 1, 2026.',
    type: 'website',
  },
}

const stats = [
  { value: '40%', label: 'of US marriages end in divorce' },
  { value: '69%', label: 'of divorces initiated by women' },
  { value: '$15K+', label: 'median cost of a US divorce' },
  { value: '24M', label: 'women will face marital crisis' },
]

const audiences = [
  {
    icon: UserRound,
    title: 'Women in marital crisis',
    body: 'A 24/7 secret friend that meets her at 2am on the bathroom floor. Scripture-anchored, empathetic, and never rushes her into court.',
    bullets: ['Immediate crisis diffusion', 'Personal Scripture memory', 'Zero clinical labels', 'Total privacy'],
  },
  {
    icon: Stethoscope,
    title: 'Christian counsellors',
    body: 'An always-on layer that holds your clients between sessions — no more Sunday-night calls that could have waited until Tuesday.',
    bullets: ['Client crisis triage 24/7', 'Handoff-ready session notes', 'Scriptural framework aligned to yours', 'Extends your practice capacity'],
  },
  {
    icon: Church,
    title: 'Churches & ministries',
    body: 'A private, biblically-safe tool your marriage ministry can hand to members with full theological confidence. White-label on roadmap.',
    bullets: ['Ministry-branded (roadmap)', 'Elder-reviewed guardrails', 'Zero psychology terminology', 'Kingdom-first framework'],
  },
]

const tiers = [
  {
    name: 'Free',
    price: '$0',
    cadence: '/month',
    tag: 'Community',
    features: [
      '200 messages / month (in + out)',
      'Custom serverless model',
      'Scripture-anchored responses',
      'Powers the data flywheel',
    ],
    highlight: false,
  },
  {
    name: 'Covenant Stander',
    price: '$19.99',
    cadence: '/month',
    tag: 'Most chosen',
    features: [
      'Unlimited messaging',
      'Deep Scripture Vault (RAG)',
      'Personal memory & context',
      '82%+ gross margin core',
    ],
    highlight: true,
  },
  {
    name: 'Miracle Mirror',
    price: '$49.99',
    cadence: '/month',
    tag: 'Deepest care',
    features: [
      'Frontier model access',
      'Custom audio prayers',
      'Priority safety review',
      'Highest ARPU tier',
    ],
    highlight: false,
  },
]

const boardSeats = [
  { seat: 1, role: 'Founder', focus: 'Product strategy & vision', aligned: true },
  { seat: 2, role: 'Co-Founder', focus: 'Tech & engineering', aligned: true },
  { seat: 3, role: 'MyVow Entity', focus: 'Promotion & growth', aligned: true },
  { seat: 4, role: 'Supporter 1', focus: 'Capital safeguards', aligned: false },
  { seat: 5, role: 'Supporter 2', focus: 'Growth compliance', aligned: false },
]

const risks = [
  {
    icon: ShieldCheck,
    title: 'App Store rejection',
    body: 'Positioned as a Spiritual Mentorship Companion — no clinical or medical terminology in metadata, marketing, or copy.',
  },
  {
    icon: Sparkles,
    title: 'AI hallucination',
    body: 'NVIDIA NeMo input/output rails intercept unsafe language. Abuse triggers immediately route to a static human lifeline screen.',
  },
  {
    icon: TrendingUp,
    title: 'Server cost blowout',
    body: 'Serverless deployment pays per message. One paid subscriber ($19.99) funds infrastructure for ~100 free-tier users.',
  },
]

export default function MyVowAIFundingPage() {
  return (
    <div className="bg-mv-mist-soft text-mv-ink">
      {/* ==================== HERO ==================== */}
      <section className="relative overflow-hidden mv-gradient-hero text-mv-mist">
        <div className="absolute inset-0 pattern-dots opacity-[0.06]" />
        <div className="absolute -top-40 -left-40 w-[420px] h-[420px] rounded-full bg-mv-rose/20 blur-3xl" />
        <div className="absolute -bottom-40 -right-40 w-[520px] h-[520px] rounded-full bg-mv-blush/10 blur-3xl" />

        <div className="relative container px-4 py-16 sm:py-24 md:py-32">
          <div className="max-w-3xl mx-auto text-center">
            <span className="inline-flex items-center gap-2 rounded-full bg-mv-mist/10 backdrop-blur px-4 py-1.5 text-xs sm:text-sm text-mv-mist/90 border border-mv-mist/15 mb-6">
              <span className="w-1.5 h-1.5 rounded-full bg-mv-rose animate-pulse" />
              A MyVow initiative · Launch October 1, 2026
            </span>
            <h1 className="font-serif text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-semibold leading-[1.05] mb-6">
              Where <span className="text-mv-rose-soft italic">Machine</span> meets <br className="hidden sm:block" />
              <span className="text-mv-rose">The WORD</span>.
            </h1>
            <p className="text-base sm:text-lg md:text-xl text-mv-mist/80 leading-relaxed mb-4 max-w-2xl mx-auto">
              A scripture-trained AI companion built for <strong className="text-mv-mist">women in marital crisis</strong>,{' '}
              <strong className="text-mv-mist">Christian counsellors</strong>, and{' '}
              <strong className="text-mv-mist">churches</strong> —
              tells the truth they need to hear, not what they want to hear.
            </p>
            <p className="text-sm sm:text-base text-mv-mist/60 mb-8 max-w-xl mx-auto">
              Launching October 1, 2026 · Seed round: $300K for 30% equity at $1M post-money · 6-month flex-pledge available.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href="#supporter"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-rose text-plum-950 px-6 py-4 text-base font-semibold shadow-lg shadow-mv-rose/20 hover:bg-mv-rose-soft transition min-h-[48px]"
              >
                Become a founding supporter
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/myvow-ai-funding/deck"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-transparent border border-mv-mist/30 text-mv-mist px-6 py-4 text-base font-semibold hover:bg-mv-mist/10 transition min-h-[48px]"
              >
                <Printer className="w-4 h-4" />
                Print the 10-slide pitch
              </Link>
              <Link
                href="/myvow-ai"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-transparent border border-mv-mist/30 text-mv-mist px-6 py-4 text-base font-semibold hover:bg-mv-mist/10 transition min-h-[48px]"
              >
                <Sparkles className="w-4 h-4" />
                See the model
              </Link>
            </div>

            <p className="mv-quote text-mv-mist/80 max-w-xl mx-auto text-sm sm:text-base mt-12 border-mv-rose/60">
              &ldquo;The Lord shall fight for you, and ye shall hold your peace.&rdquo;
              <br />
              <span className="not-italic text-xs uppercase tracking-widest text-mv-mist/50 mt-2 inline-block">Exodus 14:14</span>
            </p>
          </div>
        </div>
      </section>

      {/* ==================== QUICK START ==================== */}
      <section className="bg-mv-mist-soft py-12 -mt-8 relative z-10">
        <div className="container px-4">
          <CrisisQuickStart />
        </div>
      </section>

      {/* ==================== WHO IT SERVES ==================== */}
      <section className="bg-white py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Who it serves</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
              Three audiences. One scriptural framework.
            </h2>
            <p className="text-mv-ink/70 text-base sm:text-lg mt-4">
              MyVow AI is a single AI model, deployed differently for the woman in crisis, the counsellor who serves her,
              and the church that shepherds them both.
            </p>
          </div>
          <div className="grid gap-4 sm:gap-6 md:grid-cols-3">
            {audiences.map((a) => (
              <div key={a.title} className="rounded-3xl bg-mv-mist-soft border border-mv-plum/10 p-6 sm:p-8 shadow-sm">
                <div className="w-12 h-12 rounded-2xl bg-mv-rose/15 flex items-center justify-center mb-4">
                  <a.icon className="w-6 h-6 text-mv-rose" strokeWidth={1.7} />
                </div>
                <h3 className="font-serif text-2xl text-mv-plum leading-tight">{a.title}</h3>
                <p className="text-sm sm:text-base text-mv-ink/75 mt-3 leading-relaxed">{a.body}</p>
                <ul className="mt-5 space-y-2">
                  {a.bullets.map((b) => (
                    <li key={b} className="flex gap-2 items-start text-sm text-mv-ink/80">
                      <Check className="w-4 h-4 text-mv-leaf mt-0.5 flex-shrink-0" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== PROBLEM ==================== */}
      <section className="mv-gradient-mist py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">The problem</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
              A silent, structural crisis inside the home.
            </h2>
            <p className="text-mv-ink/70 text-base sm:text-lg mt-4">
              Millions of women navigate betrayal, coldness and broken hope alone.
              Secular options default to swift, expensive separation.
            </p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
            {stats.map((s) => (
              <div key={s.label} className="rounded-2xl bg-white border border-mv-plum/10 p-4 sm:p-6 text-center shadow-sm">
                <div className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum font-semibold">{s.value}</div>
                <div className="text-xs sm:text-sm text-mv-ink/70 mt-2 leading-snug">{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== SECRET FRIEND ==================== */}
      <section className="bg-mv-plum text-mv-mist py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="grid gap-10 lg:grid-cols-2 lg:gap-16 items-center">
            <div>
              <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">The secret friend</span>
              <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl mt-3 leading-tight">
                A 24/7 companion trained on scripture, not sentiment.
              </h2>
              <p className="text-mv-mist/80 text-base sm:text-lg mt-4 leading-relaxed">
                MyVow AI speaks with radical truth and deep scriptural empathy —
                guiding users away from human scorekeeping and back to their Maker for restoration of mind, body, and spirit.
              </p>
              <ul className="mt-6 space-y-3">
                {[
                  'Immediately diffuses panic, anxiety and fear',
                  'Never hallucinates — locked to verified Scripture',
                  'Routes crisis language to human lifelines',
                  'Available in-app on web, iOS and Android',
                ].map((f) => (
                  <li key={f} className="flex gap-3 items-start">
                    <Check className="w-5 h-5 text-mv-rose flex-shrink-0 mt-0.5" />
                    <span className="text-mv-mist/90 text-sm sm:text-base">{f}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Chat mock */}
            <div className="rounded-3xl bg-mv-plum-soft/60 border border-mv-mist/10 p-4 sm:p-6 shadow-2xl">
              <div className="flex items-center gap-2 pb-3 border-b border-mv-mist/10 mb-4">
                <div className="w-2 h-2 rounded-full bg-mv-rose" />
                <span className="text-xs uppercase tracking-wider text-mv-mist/60">MyVow AI · secure session</span>
              </div>
              <div className="space-y-3 text-sm sm:text-base">
                <div className="rounded-2xl rounded-tl-sm bg-mv-mist/10 px-4 py-3 max-w-[85%]">
                  He hasn&apos;t looked at me in weeks. I don&apos;t know if I can keep doing this.
                </div>
                <div className="rounded-2xl rounded-tr-sm bg-mv-rose/90 text-mv-plum px-4 py-3 max-w-[85%] ml-auto">
                  I hear you. What you&apos;re carrying is real, and it is not your final chapter.
                  Before we look at him — will you sit with me for one verse?
                  <span className="block mv-quote text-xs mt-2 border-mv-plum/40">Isaiah 61:1 — <em>He hath sent me to heal the brokenhearted…</em></span>
                </div>
                <div className="rounded-2xl rounded-tl-sm bg-mv-mist/10 px-4 py-3 max-w-[85%]">
                  Okay. But I&apos;m so tired.
                </div>
                <div className="rounded-2xl rounded-tr-sm bg-mv-rose/90 text-mv-plum px-4 py-3 max-w-[85%] ml-auto">
                  Then let&apos;s rest here a moment. God is not asking you to fix him tonight — only to stand.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== ARCHITECTURE ==================== */}
      <section className="mv-gradient-mist py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Technology meets The Word</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
              Five layers between input and answer.
            </h2>
            <p className="text-mv-ink/70 text-base sm:text-lg mt-4">
              Proprietary safety guardrails paired with retrieval-augmented Scripture databases.
              Safe, compliant, and algorithmically unshakeable.
            </p>
          </div>
          <ArchitectureFlow />
        </div>
      </section>

      {/* ==================== INFRASTRUCTURE COST MODELING ==================== */}
      <section className="bg-mv-plum text-mv-mist py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Unit economics</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl mt-3 leading-tight">
              Margins verified down to the token.
            </h2>
            <p className="text-mv-mist/75 text-base sm:text-lg mt-4">
              Hosted on Together AI at live public pricing — no cloud handwaving.
            </p>
          </div>

          <div className="grid gap-4 sm:gap-6 md:grid-cols-3 max-w-4xl mx-auto mb-8">
            {[
              { label: 'Input context', price: '$0.01', unit: 'per 1K tokens' },
              { label: 'Output context', price: '$0.05', unit: 'per 1K tokens' },
              { label: 'Context cache', price: '$0.007', unit: 'per 1K tokens (optimized)' },
            ].map((p) => (
              <div key={p.label} className="rounded-2xl bg-mv-plum-soft/60 border border-mv-mist/10 p-6 text-center">
                <div className="text-xs uppercase tracking-wider text-mv-rose">{p.label}</div>
                <div className="font-serif text-3xl sm:text-4xl text-mv-mist mt-2 font-semibold">{p.price}</div>
                <div className="text-xs text-mv-mist/70 mt-2">{p.unit}</div>
              </div>
            ))}
          </div>

          <div className="max-w-4xl mx-auto rounded-3xl bg-mv-plum-soft/40 border border-mv-mist/10 p-6 sm:p-8">
            <h3 className="font-serif text-xl sm:text-2xl text-mv-rose">Heaviest-user margin proof</h3>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <div className="text-xs uppercase tracking-wider text-mv-mist/60">One intensive session</div>
                <div className="text-sm text-mv-mist/90 mt-1 leading-relaxed">
                  2,000 input tokens (context cached) + 500-token empathetic response
                </div>
                <div className="font-serif text-3xl text-mv-rose mt-3">$0.049</div>
                <div className="text-xs text-mv-mist/60">total compute cost per exchange</div>
              </div>
              <div>
                <div className="text-xs uppercase tracking-wider text-mv-mist/60">A distressed premium user, 200 msgs/mo</div>
                <div className="text-sm text-mv-mist/90 mt-1 leading-relaxed">
                  Compute overhead vs $19.99 subscription
                </div>
                <div className="font-serif text-3xl text-mv-rose mt-3">$9.80</div>
                <div className="text-xs text-mv-mist/60">
                  = <strong className="text-mv-mist">51% gross margin</strong> on the worst-case user
                </div>
              </div>
            </div>
            <p className="text-sm text-mv-mist/75 mt-6 leading-relaxed">
              Blended across all paid subscribers — most send fewer than 30 messages/month — gross margin holds above{' '}
              <strong className="text-mv-rose">82%</strong>. One paid subscriber&apos;s fee fully covers the
              infrastructure cost of ~100 free-tier users, which is why the data flywheel is self-funding.
            </p>
          </div>
        </div>
      </section>

      {/* ==================== MARKET VALIDATION ==================== */}
      <section className="bg-white py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="grid gap-10 lg:grid-cols-2 items-center">
            <div>
              <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Market validation</span>
              <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
                Faith tech is a proven, multi-billion dollar market.
              </h2>
              <p className="text-mv-ink/75 text-base sm:text-lg mt-4 leading-relaxed">
                Hallow raised a <strong className="text-mv-plum">$50M Series C</strong> and cracked the App Store top 3, outpacing Netflix, Spotify and TikTok.
                Glorify secured a <strong className="text-mv-plum">$40M Series A</strong> from SoftBank and peers.
              </p>
              <p className="mt-4 text-mv-ink/80 text-base sm:text-lg leading-relaxed">
                Yet <strong>no enterprise-grade AI exists</strong> specialized in marriage reconciliation anchored in a
                &ldquo;God will fight for you&rdquo; framework. MyVow AI captures a blue ocean.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              {[
                { name: 'Hallow', raise: '$50M', round: 'Series C', note: 'Top 3 App Store' },
                { name: 'Glorify', raise: '$40M', round: 'Series A', note: 'SoftBank-backed' },
                { name: 'YouVersion', raise: '600M+', round: 'Installs', note: 'Global reach' },
                { name: 'MyVow AI', raise: '$300K', round: 'Seed', note: 'Blue ocean niche', us: true },
              ].map((c) => (
                <div
                  key={c.name}
                  className={
                    'rounded-2xl border p-4 sm:p-5 text-center ' +
                    (c.us
                      ? 'bg-mv-plum text-mv-mist border-mv-rose shadow-lg'
                      : 'bg-mv-mist-soft border-mv-plum/10')
                  }
                >
                  <div className={'text-xs uppercase tracking-wider ' + (c.us ? 'text-mv-rose' : 'text-mv-leaf')}>
                    {c.round}
                  </div>
                  <div className={'font-serif text-2xl sm:text-3xl mt-1 ' + (c.us ? 'text-mv-rose' : 'text-mv-plum')}>
                    {c.raise}
                  </div>
                  <div className={'text-sm font-medium mt-1 ' + (c.us ? 'text-mv-mist' : 'text-mv-plum')}>
                    {c.name}
                  </div>
                  <div className={'text-xs mt-1 ' + (c.us ? 'text-mv-mist/70' : 'text-mv-ink/60')}>{c.note}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ==================== PRICING / FLYWHEEL ==================== */}
      <section className="mv-gradient-mist py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Model</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
              Every free chat sharpens the next answer.
            </h2>
            <p className="text-mv-ink/70 text-base sm:text-lg mt-4">
              The free tier feeds a proprietary data flywheel. Premium tiers convert at 82%+ gross margin.
            </p>
          </div>

          <div className="grid gap-4 sm:gap-6 md:grid-cols-3">
            {tiers.map((t) => (
              <div
                key={t.name}
                className={
                  'rounded-3xl p-6 sm:p-8 border transition ' +
                  (t.highlight
                    ? 'bg-mv-plum text-mv-mist border-mv-rose shadow-2xl scale-100 md:scale-[1.03]'
                    : 'bg-white border-mv-plum/10 shadow-sm')
                }
              >
                <div className={'text-xs uppercase tracking-wider ' + (t.highlight ? 'text-mv-rose' : 'text-mv-leaf')}>
                  {t.tag}
                </div>
                <h3 className={'font-serif text-2xl mt-2 ' + (t.highlight ? 'text-mv-mist' : 'text-mv-plum')}>
                  {t.name}
                </h3>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className={'font-serif text-4xl sm:text-5xl font-semibold ' + (t.highlight ? 'text-mv-rose' : 'text-mv-plum')}>
                    {t.price}
                  </span>
                  <span className={'text-sm ' + (t.highlight ? 'text-mv-mist/70' : 'text-mv-ink/60')}>{t.cadence}</span>
                </div>
                <ul className="mt-6 space-y-2.5">
                  {t.features.map((f) => (
                    <li key={f} className="flex gap-2 items-start text-sm sm:text-base">
                      <Check className={'w-4 h-4 mt-0.5 flex-shrink-0 ' + (t.highlight ? 'text-mv-rose' : 'text-mv-leaf')} />
                      <span className={t.highlight ? 'text-mv-mist/90' : 'text-mv-ink/85'}>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== PROJECTIONS + STRESS TEST ==================== */}
      <section className="bg-white py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-8 sm:mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">5-year traction</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
              $1.2M → $36M ARR by Year 5.
            </h2>
            <p className="text-mv-ink/70 text-base sm:text-lg mt-4">
              Conservative bottom-up SaaS model: 5% free-to-paid conversion (industry benchmark for high-stakes niche apps),
              $240 blended ARPU per year, serverless margins above 82%.
            </p>
          </div>
          <div className="max-w-4xl mx-auto rounded-3xl bg-mv-mist-soft border border-mv-plum/10 p-4 sm:p-6 md:p-10">
            <GrowthChart />
          </div>

          {/* Stress test at 1.7% */}
          <div className="max-w-4xl mx-auto mt-10 sm:mt-14">
            <div className="rounded-3xl bg-mv-plum text-mv-mist p-6 sm:p-10 border border-mv-rose/20">
              <div className="flex items-center gap-3 mb-4">
                <Scale className="w-6 h-6 text-mv-rose" strokeWidth={1.7} />
                <span className="text-xs uppercase tracking-[0.2em] text-mv-rose font-semibold">Stress-tested at 1.7% conversion</span>
              </div>
              <h3 className="font-serif text-2xl sm:text-3xl text-mv-mist leading-tight">
                Even at half the industry benchmark, the model still yields.
              </h3>
              <p className="text-mv-mist/75 mt-3 text-sm sm:text-base leading-relaxed">
                MyVow&apos;s existing church-network reach drives raw acquisition. Even if only 1.7% of free users convert
                — well below high-stakes niche benchmarks — Year 1 still clears seven figures.
              </p>
              <div className="grid gap-4 sm:grid-cols-2 mt-6">
                <div className="rounded-2xl bg-mv-plum-soft/60 border border-mv-mist/10 p-5">
                  <div className="text-xs uppercase tracking-wider text-mv-rose">Year 1 (stress)</div>
                  <div className="mt-3 space-y-1.5 text-sm">
                    <div className="flex justify-between"><span className="text-mv-mist/70">Free downloads (MyVow)</span><strong>300,000</strong></div>
                    <div className="flex justify-between"><span className="text-mv-mist/70">Paid subscribers @ 1.7%</span><strong>5,100</strong></div>
                    <div className="flex justify-between"><span className="text-mv-mist/70">Blended ARPU / year</span><strong>$240</strong></div>
                    <div className="flex justify-between border-t border-mv-mist/10 pt-2 mt-2"><span className="text-mv-rose">Year 1 ARR</span><strong className="text-mv-rose">$1.22M</strong></div>
                  </div>
                </div>
                <div className="rounded-2xl bg-mv-plum-soft/60 border border-mv-mist/10 p-5">
                  <div className="text-xs uppercase tracking-wider text-mv-rose">Year 2 (stress)</div>
                  <div className="mt-3 space-y-1.5 text-sm">
                    <div className="flex justify-between"><span className="text-mv-mist/70">Free downloads (MyVow)</span><strong>1,100,000</strong></div>
                    <div className="flex justify-between"><span className="text-mv-mist/70">Paid subscribers @ 1.7%</span><strong>18,700</strong></div>
                    <div className="flex justify-between"><span className="text-mv-mist/70">Blended ARPU / year</span><strong>$240</strong></div>
                    <div className="flex justify-between border-t border-mv-mist/10 pt-2 mt-2"><span className="text-mv-rose">Year 2 ARR</span><strong className="text-mv-rose">$4.49M</strong></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== GOVERNANCE ==================== */}
      <section className="mv-gradient-mist py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Governance</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
              Capital ≠ Control.
            </h2>
            <p className="text-mv-ink/70 text-base sm:text-lg mt-4 leading-relaxed">
              A five-seat board with a simple-majority rule (3 of 5). Supporters get a permanent voice on financial oversight and
              growth strategy — but the theological framework can never be voted out.
            </p>
          </div>

          <div className="max-w-4xl mx-auto grid gap-3 sm:gap-4">
            {boardSeats.map((s) => (
              <div
                key={s.seat}
                className={
                  'rounded-2xl border p-4 sm:p-5 flex items-center gap-4 ' +
                  (s.aligned ? 'bg-mv-plum text-mv-mist border-mv-plum' : 'bg-white border-mv-rose/40')
                }
              >
                <div
                  className={
                    'w-10 h-10 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center font-serif text-lg sm:text-xl font-semibold flex-shrink-0 ' +
                    (s.aligned ? 'bg-mv-rose text-plum-950' : 'bg-mv-rose/20 text-mv-rose')
                  }
                >
                  {s.seat}
                </div>
                <div className="flex-1 min-w-0">
                  <div className={'font-serif text-lg sm:text-xl ' + (s.aligned ? 'text-mv-mist' : 'text-mv-plum')}>
                    Seat {s.seat}: {s.role}
                  </div>
                  <div className={'text-xs sm:text-sm ' + (s.aligned ? 'text-mv-mist/70' : 'text-mv-ink/70')}>
                    {s.focus}
                  </div>
                </div>
                <span
                  className={
                    'text-xs uppercase tracking-wider font-semibold px-2.5 py-1 rounded-full flex-shrink-0 ' +
                    (s.aligned
                      ? 'bg-mv-mist/10 text-mv-rose'
                      : 'bg-mv-rose/15 text-mv-rose')
                  }
                >
                  1 vote
                </span>
              </div>
            ))}
          </div>

          <div className="max-w-4xl mx-auto mt-10">
            <h3 className="font-serif text-2xl text-mv-plum text-center">What a supporter board seat gives you</h3>
            <div className="grid gap-4 sm:gap-6 md:grid-cols-3 mt-6">
              {[
                { icon: Wallet, title: 'Financial watchdog veto', body: 'Monitor and audit cash burn; funds must follow the agreed 5-pillar allocation spreadsheet.' },
                { icon: TrendingUp, title: 'Strategic growth steering', body: 'Active vote on corporate partnerships, institutional expansions, and monetisation strategy.' },
                { icon: Building2, title: 'Voice on future rounds', body: 'Permanent seat on decisions about Series A, strategic acquisitions, or trade sales.' },
              ].map((b) => (
                <div key={b.title} className="rounded-2xl bg-white border border-mv-plum/10 p-5 sm:p-6">
                  <b.icon className="w-6 h-6 text-mv-rose mb-3" strokeWidth={1.6} />
                  <div className="font-serif text-lg text-mv-plum">{b.title}</div>
                  <div className="text-sm text-mv-ink/75 mt-2 leading-relaxed">{b.body}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ==================== ASK / CAP TABLE ==================== */}
      <section id="ask" className="bg-mv-plum text-mv-mist py-16 sm:py-20 md:py-28 relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-80 h-80 rounded-full bg-mv-rose/15 blur-3xl" />
        <div className="container px-4 relative">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">The invitation</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl mt-3 leading-tight">
              $300,000 seed. 30% equity. $1M post-money.
            </h2>
            <p className="text-mv-mist/80 text-base sm:text-lg mt-4 leading-relaxed">
              A small circle of founding supporters. Individual slots at $45,000 = 4.5% permanent equity + a board seat.
              A lead syndicate ticket at $150,000 = 15%.
            </p>
          </div>

          {/* Top-level cap summary */}
          <div className="grid gap-4 sm:gap-6 md:grid-cols-3 max-w-4xl mx-auto mb-10">
            {[
              { label: 'Round size', value: '$300K', body: 'Full seed raise, closes ahead of Oct 2026 launch.' },
              { label: 'Total equity offered', value: '30%', body: 'Preferred equity — protective provisions per Series Seed term sheet.' },
              { label: 'Post-money valuation', value: '$1M', body: 'Priced against proprietary transcripts + trained architecture.' },
            ].map((k) => (
              <div key={k.label} className="rounded-2xl bg-mv-plum-soft/60 border border-mv-mist/10 p-6 text-center">
                <div className="text-xs uppercase tracking-wider text-mv-rose">{k.label}</div>
                <div className="font-serif text-4xl sm:text-5xl text-mv-rose mt-2 font-semibold">{k.value}</div>
                <div className="text-sm text-mv-mist/75 mt-3">{k.body}</div>
              </div>
            ))}
          </div>

          {/* Cap table */}
          <div className="max-w-4xl mx-auto rounded-3xl bg-mv-plum-soft/40 border border-mv-mist/10 overflow-hidden">
            <div className="p-6 sm:p-8 border-b border-mv-mist/10">
              <h3 className="font-serif text-xl sm:text-2xl text-mv-rose">Equity ownership matrix</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm sm:text-base">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-mv-mist/60 border-b border-mv-mist/10">
                    <th className="px-6 py-3 font-medium">Shareholder</th>
                    <th className="px-6 py-3 font-medium text-right">Equity</th>
                    <th className="px-6 py-3 font-medium text-right">Capital</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-mv-mist/5">
                    <td className="px-6 py-4">Founders, Co-Founders, Core</td>
                    <td className="px-6 py-4 text-right font-serif text-lg">70.0%</td>
                    <td className="px-6 py-4 text-right text-mv-mist/70">Sweat equity / IP</td>
                  </tr>
                  <tr className="border-b border-mv-mist/5">
                    <td className="px-6 py-4">Supporter pool (total round)</td>
                    <td className="px-6 py-4 text-right font-serif text-lg text-mv-rose">30.0%</td>
                    <td className="px-6 py-4 text-right text-mv-mist/70">$300,000</td>
                  </tr>
                  <tr className="bg-mv-plum/40 border-b border-mv-mist/5">
                    <td className="px-6 py-3 text-xs uppercase tracking-wider text-mv-mist/60" colSpan={3}>Example supporter tickets</td>
                  </tr>
                  <tr className="border-b border-mv-mist/5">
                    <td className="px-6 py-4">Individual supporter slot</td>
                    <td className="px-6 py-4 text-right font-serif">4.5%</td>
                    <td className="px-6 py-4 text-right text-mv-mist/70">$45,000</td>
                  </tr>
                  <tr>
                    <td className="px-6 py-4">Lead syndicate ticket</td>
                    <td className="px-6 py-4 text-right font-serif">15.0%</td>
                    <td className="px-6 py-4 text-right text-mv-mist/70">$150,000</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Flex pledge */}
          <div className="max-w-4xl mx-auto mt-6 rounded-2xl bg-mv-rose/10 border border-mv-rose/30 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <Wallet className="w-6 h-6 text-mv-rose flex-shrink-0 mt-0.5" />
              <div>
                <div className="font-serif text-lg sm:text-xl text-mv-rose">Flex-payment pledge available</div>
                <p className="text-sm sm:text-base text-mv-mist/85 mt-2 leading-relaxed">
                  Deposit an upfront fraction of your $45,000 commitment to lock in your equity and board seat at launch,
                  provided you sign a legally binding pledge to pay off the remaining balance within{' '}
                  <strong className="text-mv-mist">6 calendar months</strong>. Lowers the barrier while keeping the round tight.
                </p>
              </div>
            </div>
          </div>

          <div className="max-w-3xl mx-auto mt-10 text-center">
            <p className="mv-quote text-mv-mist/85 text-sm sm:text-base border-mv-rose/60">
              &ldquo;And he shall turn the heart of the fathers to the children, and the heart of the children to their fathers…&rdquo;
              <br />
              <span className="not-italic text-xs uppercase tracking-widest text-mv-mist/50 mt-2 inline-block">Malachi 4:6</span>
            </p>
          </div>
        </div>
      </section>

      {/* ==================== EXIT / YIELD ==================== */}
      <section className="bg-white py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Return of capital</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
              Two paths to liquidity — one guaranteed.
            </h2>
            <p className="text-mv-ink/70 text-base sm:text-lg mt-4 leading-relaxed">
              No public listing required. We are engineering your exit into the corporate treasury from day one.
            </p>
          </div>

          <div className="max-w-5xl mx-auto grid gap-4 sm:gap-6 md:grid-cols-2">
            <div className="rounded-3xl bg-mv-mist-soft border border-mv-plum/10 p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <ShieldCheck className="w-6 h-6 text-mv-rose" strokeWidth={1.7} />
                <span className="text-xs uppercase tracking-wider text-mv-rose font-semibold">Guaranteed corporate buy-back</span>
              </div>
              <h3 className="font-serif text-2xl text-mv-plum mt-3">Right of first refusal, funded monthly</h3>
              <ul className="mt-5 space-y-3 text-sm sm:text-base text-mv-ink/80">
                <li className="flex gap-3 items-start">
                  <Check className="w-5 h-5 text-mv-leaf mt-0.5 flex-shrink-0" />
                  <span>Starting <strong className="text-mv-plum">Q4 2028</strong>, 10% of monthly net cash flow is allocated to a dedicated capital redemption fund.</span>
                </li>
                <li className="flex gap-3 items-start">
                  <Check className="w-5 h-5 text-mv-leaf mt-0.5 flex-shrink-0" />
                  <span>If you want to exit, the company buys your shares at an <strong className="text-mv-plum">independent, third-party audited</strong> fair market valuation.</span>
                </li>
                <li className="flex gap-3 items-start">
                  <Check className="w-5 h-5 text-mv-leaf mt-0.5 flex-shrink-0" />
                  <span>Liquidate directly through corporate treasury — no IPO, no secondary market drag.</span>
                </li>
              </ul>
            </div>

            <div className="rounded-3xl bg-mv-plum text-mv-mist p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <TrendingUp className="w-6 h-6 text-mv-rose" strokeWidth={1.7} />
                <span className="text-xs uppercase tracking-wider text-mv-rose font-semibold">$45K supporter yield profile</span>
              </div>
              <h3 className="font-serif text-2xl text-mv-mist mt-3">Stress-tested at 4× ARR multiple</h3>
              <div className="mt-5 space-y-4 text-sm sm:text-base">
                <div className="flex justify-between items-baseline border-b border-mv-mist/10 pb-3">
                  <span className="text-mv-mist/70">Initial ticket</span>
                  <span className="font-serif text-lg">$45,000 · 4.5%</span>
                </div>
                <div className="flex justify-between items-baseline border-b border-mv-mist/10 pb-3">
                  <div>
                    <div className="text-mv-mist/70">End of Year 1</div>
                    <div className="text-xs text-mv-mist/50">$1.22M ARR × 4 = $4.88M valuation</div>
                  </div>
                  <div className="text-right">
                    <div className="font-serif text-xl text-mv-rose">$219,600</div>
                    <div className="text-xs text-mv-mist/60">4.8× appreciation</div>
                  </div>
                </div>
                <div className="flex justify-between items-baseline">
                  <div>
                    <div className="text-mv-mist/70">End of Year 2</div>
                    <div className="text-xs text-mv-mist/50">$4.49M ARR × 4 = $17.92M valuation</div>
                  </div>
                  <div className="text-right">
                    <div className="font-serif text-xl text-mv-rose">$806,400</div>
                    <div className="text-xs text-mv-mist/60">17.9× appreciation</div>
                  </div>
                </div>
              </div>
              <p className="text-xs text-mv-mist/60 mt-5 leading-relaxed">
                Illustrative under stress-tested 1.7% conversion assumptions and standard 4× ARR SaaS valuation multiples.
                Actual outcomes depend on execution and market conditions.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== RISK ==================== */}
      <section className="mv-gradient-mist py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Defensive posture</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
              Risks named. Mitigations engineered.
            </h2>
          </div>
          <div className="grid gap-4 sm:gap-6 md:grid-cols-3">
            {risks.map((r) => (
              <div key={r.title} className="rounded-2xl bg-white border border-mv-plum/10 p-6 shadow-sm">
                <r.icon className="w-6 h-6 text-mv-rose mb-3" strokeWidth={1.6} />
                <h3 className="font-serif text-xl text-mv-plum leading-tight">{r.title}</h3>
                <p className="text-sm text-mv-ink/75 mt-2 leading-relaxed">{r.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== FAQ ==================== */}
      <section id="faq" className="bg-white py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Everything you might ask</span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
              Frequently asked questions.
            </h2>
            <p className="text-mv-ink/70 text-base sm:text-lg mt-4">
              Anything not covered here — write to us in the form below.
            </p>
          </div>
          <MyVowAIFAQ />
        </div>
      </section>

      {/* ==================== SUPPORTER FORM ==================== */}
      <section id="supporter" className="mv-gradient-mist py-16 sm:py-20 md:py-28">
        <div className="container px-4">
          <div className="grid gap-10 lg:grid-cols-2 items-start max-w-5xl mx-auto">
            <div className="lg:sticky lg:top-24">
              <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">Become a supporter</span>
              <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl text-mv-plum mt-3 leading-tight">
                Stand with us before the launch.
              </h2>
              <p className="text-mv-ink/75 text-base sm:text-lg mt-4 leading-relaxed">
                Whether you&apos;re praying, partnering, or backing the seed round —
                write to us. We&apos;ll send the full brief and set up a short call.
              </p>
              <div className="mt-8 space-y-4 text-sm sm:text-base">
                <div className="flex gap-3 items-start">
                  <MessageCircleHeart className="w-5 h-5 text-mv-rose flex-shrink-0 mt-0.5" />
                  <div>
                    <div className="font-medium text-mv-plum">Radical, scriptural care</div>
                    <div className="text-mv-ink/70">Built for the hardest hour of a marriage.</div>
                  </div>
                </div>
                <div className="flex gap-3 items-start">
                  <Users className="w-5 h-5 text-mv-rose flex-shrink-0 mt-0.5" />
                  <div>
                    <div className="font-medium text-mv-plum">Founding circle</div>
                    <div className="text-mv-ink/70">Small, intentional group of covenant-minded supporters.</div>
                  </div>
                </div>
                <div className="flex gap-3 items-start">
                  <Heart className="w-5 h-5 text-mv-rose flex-shrink-0 mt-0.5" />
                  <div>
                    <div className="font-medium text-mv-plum">Capital ≠ Control</div>
                    <div className="text-mv-ink/70">Founder-aligned board keeps the theological framework unshakeable.</div>
                  </div>
                </div>
              </div>
            </div>
            <SupporterForm />
          </div>
        </div>
      </section>

      {/* ==================== FOOTER STRIP ==================== */}
      <section className="bg-mv-plum text-mv-mist/70 py-8">
        <div className="container px-4 text-center text-xs sm:text-sm">
          MyVow AI is a MyVow initiative · &ldquo;Where Machine Meets The WORD&rdquo; · Launching October 1, 2026
        </div>
      </section>
    </div>
  )
}
