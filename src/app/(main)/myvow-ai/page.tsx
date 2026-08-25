import Link from 'next/link'
import type { Metadata } from 'next'
import {
  ArrowRight,
  Brain,
  BookOpenText,
  Check,
  Church,
  Gauge,
  HeartHandshake,
  LifeBuoy,
  Lock,
  MessageCircleHeart,
  ScrollText,
  ShieldCheck,
  Siren,
  Sparkles,
  Stethoscope,
  UserRound,
  Waypoints,
} from 'lucide-react'

export const metadata: Metadata = {
  title: 'MyVow AI — The Model Behind The Marriage',
  description:
    'MyVow AI is a purpose-built, scripture-anchored restoration model: a safety layer, a scripture vault, and structured guidance for every message — not a general-purpose chatbot.',
  openGraph: {
    title: 'MyVow AI — The Model Behind The Marriage',
    description:
      'A purpose-built, scripture-anchored AI model for marriage restoration. Safety-first, scripture-grounded, human-escalated.',
    type: 'website',
  },
}

/* ---------------------------------------------------------------------------
   The pipeline every message travels through. Mirrors the real orchestrator in
   lib/covenant-orchestrator.ts — keep these in step with the implementation.
   --------------------------------------------------------------------------- */
const pipeline = [
  {
    icon: ShieldCheck,
    step: '01',
    title: 'Safety classification',
    body: 'Before a single word is generated, deterministic rules — not the model — classify the message for risk. Abuse, self-harm and danger short-circuit the whole pipeline straight to a crisis response.',
  },
  {
    icon: BookOpenText,
    step: '02',
    title: 'Scripture grounding',
    body: 'The relevant biblical principle and its references are retrieved and injected into context, so the answer is anchored to the WORD rather than improvised around it.',
  },
  {
    icon: Waypoints,
    step: '03',
    title: 'Structured guidance',
    body: 'The model returns a fixed schema — never a loose paragraph. Facts, unknowns, risk level, grounding action, next steps, what to avoid, scripture, assignment and prayer.',
  },
  {
    icon: LifeBuoy,
    step: '04',
    title: 'Human escalation',
    body: 'Every response carries an escalation verdict. When a case needs a person, it is flagged for review and routed to a counsellor instead of being answered away.',
  },
]

/* Fields the model must return on every turn — the structured-response contract. */
const responseShape = [
  { label: 'Situation summary', hint: 'What it heard, reflected back' },
  { label: 'Confirmed facts', hint: 'What is actually established' },
  { label: 'Important unknowns', hint: 'What it refuses to assume' },
  { label: 'Risk level', hint: 'low · moderate · high · urgent' },
  { label: 'Grounding action', hint: 'One thing to do right now' },
  { label: 'Next steps', hint: 'Ordered, concrete, doable' },
  { label: 'Actions to avoid', hint: 'The damage-control layer' },
  { label: 'Biblical principle', hint: 'With chapter and verse' },
  { label: 'Practical assignment', hint: 'Work between sessions' },
  { label: 'Personalised prayer', hint: 'Written for her situation' },
]

const audiences = [
  {
    icon: UserRound,
    title: 'For the woman in crisis',
    body: 'A companion that meets her at 2am without a waiting room, a referral form, or a clinical label — and that tells her the truth she needs rather than the truth she wants.',
    points: ['Available every hour', 'Remembers her story', 'No clinical labels', 'Private by default'],
  },
  {
    icon: Stethoscope,
    title: 'For the Christian counsellor',
    body: 'A layer that holds clients between sessions and hands you back structured, handoff-ready notes instead of a transcript you have to read cover to cover.',
    points: ['24/7 triage', 'Handoff-ready notes', 'Aligned to your framework', 'Extends your capacity'],
  },
  {
    icon: Church,
    title: 'For churches & ministries',
    body: 'Pastoral care that scales past the size of your staff, with escalation paths that keep a human in the loop exactly where a human is needed.',
    points: ['Scales pastoral care', 'Escalation built in', 'Doctrinally aligned', 'Congregation-wide access'],
  },
]

const plans = [
  {
    name: 'Free',
    price: '$0',
    cadence: '/month',
    tag: 'Start here',
    features: [
      '200 messages per month',
      'Scripture-anchored responses',
      'Full safety pipeline',
      'Crisis escalation included',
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
      'Deep Scripture Vault retrieval',
      'Personal memory & context',
      '7-day restoration plan',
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
      'Direct counsellor routing',
    ],
    highlight: false,
  },
]

const commitments = [
  {
    icon: Lock,
    title: 'Private by default',
    body: 'Conversations are yours. You can export everything we hold, or delete your footprint entirely, from your own settings page.',
  },
  {
    icon: Siren,
    title: 'Safety over fluency',
    body: 'Risk detection runs on rules, not on model judgement. A fluent answer never outranks a safe one.',
  },
  {
    icon: HeartHandshake,
    title: 'A human is always reachable',
    body: 'MyVow AI is built to hand off, not to hold on. Escalation to a real counsellor is part of the design, not a fallback.',
  },
]

export default function MyVowAIPage() {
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
              The model we are building
            </span>

            <h1 className="font-serif text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-semibold leading-[1.05] mb-6">
              This is <span className="text-mv-rose">MyVow AI</span>.
            </h1>

            <p className="text-base sm:text-lg md:text-xl text-mv-mist/80 leading-relaxed mb-4 max-w-2xl mx-auto">
              Not a general-purpose chatbot with a Bible verse bolted on. A purpose-built restoration
              model with a safety layer in front of it, a scripture vault behind it, and a fixed
              answer shape it is never allowed to break.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center mt-8">
              <Link
                href="/myvow-ai/chat"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-rose text-plum-950 px-6 py-4 text-base font-semibold shadow-lg shadow-mv-rose/20 hover:bg-mv-rose-soft transition min-h-[48px]"
              >
                <MessageCircleHeart className="w-4 h-4" />
                Start a conversation
              </Link>
              <Link
                href="#how-it-works"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-transparent border border-mv-mist/30 text-mv-mist px-6 py-4 text-base font-semibold hover:bg-mv-mist/10 transition min-h-[48px]"
              >
                <Brain className="w-4 h-4" />
                How the model works
              </Link>
            </div>

            <p className="mv-quote text-mv-mist/80 max-w-xl mx-auto text-sm sm:text-base mt-12 border-mv-rose/60 text-left">
              &ldquo;By wisdom a house is built, and through understanding it is established.&rdquo;
              <span className="block mt-2 not-italic text-mv-mist/50 text-xs">Proverbs 24:3</span>
            </p>
          </div>
        </div>
      </section>

      {/* ==================== WHAT MAKES IT DIFFERENT ==================== */}
      <section className="container px-4 py-16 sm:py-24">
        <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-16">
          <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">
            The difference
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mt-3 mb-5">
            A general model guesses. This one is constrained.
          </h2>
          <p className="text-base sm:text-lg text-mv-ink/70 leading-relaxed">
            Marriage crisis is the wrong place for an improvising assistant. Every constraint below
            exists because an unconstrained answer, at the wrong moment, does real harm.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 max-w-5xl mx-auto">
          {[
            {
              icon: Gauge,
              title: 'It refuses to assume',
              body: 'The model must separate what has actually been confirmed from what it still does not know — and say so out loud.',
            },
            {
              icon: ScrollText,
              title: 'It cites, not paraphrases',
              body: 'Scripture arrives with references attached and an explanation of why that passage applies to this situation.',
            },
            {
              icon: ShieldCheck,
              title: 'It cannot talk past a crisis',
              body: 'When risk is detected, generation stops and a crisis response takes over. The model does not get a vote.',
            },
            {
              icon: Sparkles,
              title: 'It remembers her, not everyone',
              body: 'Personal context is scoped to one person’s journey, so guidance builds across weeks instead of restarting each session.',
            },
            {
              icon: Waypoints,
              title: 'It always names next steps',
              body: 'Every response ends somewhere actionable — a grounding action, an assignment, and an ordered path forward.',
            },
            {
              icon: HeartHandshake,
              title: 'It knows when to stop',
              body: 'Escalation is a first-class output. Cases needing a person are flagged rather than absorbed.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-2xl border border-mv-plum/10 bg-white p-6 hover:border-mv-rose/40 hover:shadow-lg hover:shadow-mv-plum/5 transition-all"
            >
              <div className="w-11 h-11 rounded-xl bg-mv-mist flex items-center justify-center mb-4">
                <item.icon className="w-5 h-5 text-mv-plum" />
              </div>
              <h3 className="font-semibold text-lg text-mv-plum mb-2">{item.title}</h3>
              <p className="text-sm text-mv-ink/70 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ==================== HOW IT WORKS ==================== */}
      <section id="how-it-works" className="mv-gradient-mist border-y border-mv-plum/10">
        <div className="container px-4 py-16 sm:py-24">
          <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-16">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">
              How it works
            </span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mt-3 mb-5">
              Four gates, every single message
            </h2>
            <p className="text-base sm:text-lg text-mv-ink/70 leading-relaxed">
              Nothing reaches you until it has passed all four.
            </p>
          </div>

          <ol className="max-w-4xl mx-auto space-y-4">
            {pipeline.map((stage) => (
              <li
                key={stage.step}
                className="relative rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-8 flex flex-col sm:flex-row gap-5 sm:gap-7"
              >
                <div className="flex sm:flex-col items-center sm:items-start gap-4 sm:gap-3 shrink-0">
                  <div className="w-12 h-12 rounded-xl bg-mv-plum flex items-center justify-center">
                    <stage.icon className="w-5 h-5 text-mv-rose" />
                  </div>
                  <span className="font-serif text-2xl font-semibold text-mv-plum/25">{stage.step}</span>
                </div>
                <div>
                  <h3 className="font-semibold text-lg sm:text-xl text-mv-plum mb-2">{stage.title}</h3>
                  <p className="text-sm sm:text-base text-mv-ink/70 leading-relaxed">{stage.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ==================== RESPONSE SHAPE ==================== */}
      <section className="container px-4 py-16 sm:py-24">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center max-w-6xl mx-auto">
          <div>
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">
              The answer contract
            </span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mt-3 mb-5">
              What comes back, every time
            </h2>
            <p className="text-base sm:text-lg text-mv-ink/70 leading-relaxed mb-6">
              MyVow AI does not return prose and hope for the best. It returns a structured record —
              the same fields in the same order, whether the message arrives at noon or at 3am. That
              structure is what makes the conversation reviewable by a human counsellor later.
            </p>
            <Link
              href="/myvow-ai/plan"
              className="inline-flex items-center gap-2 text-mv-plum font-semibold hover:text-mv-rose transition"
            >
              See how it becomes a 7-day plan
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="rounded-2xl border border-mv-plum/10 bg-white overflow-hidden">
            <div className="bg-mv-plum px-5 py-3 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-mv-rose" />
              <span className="text-xs uppercase tracking-wider text-mv-mist/70">
                MyVow AI · structured response
              </span>
            </div>
            <ul className="divide-y divide-mv-plum/10">
              {responseShape.map((field) => (
                <li key={field.label} className="flex items-baseline justify-between gap-4 px-5 py-3">
                  <span className="text-sm font-medium text-mv-plum">{field.label}</span>
                  <span className="text-xs text-mv-ink/50 text-right">{field.hint}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ==================== AUDIENCES ==================== */}
      <section className="mv-gradient-mist border-y border-mv-plum/10">
        <div className="container px-4 py-16 sm:py-24">
          <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-16">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">
              Who it serves
            </span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mt-3">
              One model, three postures
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-5 max-w-6xl mx-auto">
            {audiences.map((aud) => (
              <div key={aud.title} className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-8">
                <div className="w-12 h-12 rounded-xl bg-mv-mist flex items-center justify-center mb-5">
                  <aud.icon className="w-5 h-5 text-mv-plum" />
                </div>
                <h3 className="font-serif text-xl font-semibold text-mv-plum mb-3">{aud.title}</h3>
                <p className="text-sm text-mv-ink/70 leading-relaxed mb-5">{aud.body}</p>
                <ul className="space-y-2">
                  {aud.points.map((p) => (
                    <li key={p} className="flex items-start gap-2 text-sm text-mv-ink/75">
                      <Check className="w-4 h-4 text-mv-leaf shrink-0 mt-0.5" />
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== PLANS ==================== */}
      <section id="pricing" className="container px-4 py-16 sm:py-24">
        <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-16">
          <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">
            Plans
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mt-3 mb-5">
            Start free. Stay as long as you need.
          </h2>
          <p className="text-base sm:text-lg text-mv-ink/70 leading-relaxed">
            The free tier is a real tier, not a trial — crisis escalation and the full safety
            pipeline are never behind a paywall.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-5 max-w-5xl mx-auto items-start">
          {plans.map((plan) => (
            <div
              key={plan.name}
              className={
                plan.highlight
                  ? 'rounded-2xl border-2 border-mv-rose bg-white p-7 shadow-xl shadow-mv-plum/10 md:-translate-y-3'
                  : 'rounded-2xl border border-mv-plum/10 bg-white p-7'
              }
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-serif text-xl font-semibold text-mv-plum">{plan.name}</h3>
                <span
                  className={
                    plan.highlight
                      ? 'text-[10px] uppercase tracking-wider font-bold px-2.5 py-1 rounded-full bg-mv-rose text-plum-950'
                      : 'text-[10px] uppercase tracking-wider font-bold px-2.5 py-1 rounded-full bg-mv-mist text-mv-plum/70'
                  }
                >
                  {plan.tag}
                </span>
              </div>

              <div className="flex items-baseline gap-1 mb-6">
                <span className="font-serif text-4xl font-semibold text-mv-plum">{plan.price}</span>
                <span className="text-sm text-mv-ink/50">{plan.cadence}</span>
              </div>

              <ul className="space-y-2.5 mb-7">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-mv-ink/75">
                    <Check className="w-4 h-4 text-mv-leaf shrink-0 mt-0.5" />
                    {f}
                  </li>
                ))}
              </ul>

              <Link
                href="/myvow-ai/chat"
                className={
                  plan.highlight
                    ? 'flex items-center justify-center gap-2 w-full rounded-xl bg-mv-plum text-mv-mist px-5 py-3.5 text-sm font-semibold hover:bg-mv-plum-soft transition min-h-[48px]'
                    : 'flex items-center justify-center gap-2 w-full rounded-xl border border-mv-plum/20 text-mv-plum px-5 py-3.5 text-sm font-semibold hover:bg-mv-mist transition min-h-[48px]'
                }
              >
                Get started
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* ==================== COMMITMENTS ==================== */}
      <section className="mv-gradient-mist border-y border-mv-plum/10">
        <div className="container px-4 py-16 sm:py-24">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose font-semibold">
              Our commitments
            </span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mt-3">
              What we will not trade away
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-5 max-w-5xl mx-auto">
            {commitments.map((c) => (
              <div key={c.title} className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
                <div className="w-11 h-11 rounded-xl bg-mv-plum flex items-center justify-center mb-4">
                  <c.icon className="w-5 h-5 text-mv-rose" />
                </div>
                <h3 className="font-semibold text-lg text-mv-plum mb-2">{c.title}</h3>
                <p className="text-sm text-mv-ink/70 leading-relaxed">{c.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== CLOSING CTA ==================== */}
      <section className="mv-gradient-hero text-mv-mist">
        <div className="container px-4 py-16 sm:py-24 text-center">
          <div className="max-w-2xl mx-auto">
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold mb-5">
              The first message is the hardest.
            </h2>
            <p className="text-base sm:text-lg text-mv-mist/75 leading-relaxed mb-8">
              You do not need the right words. Start wherever you are — MyVow AI will meet you there.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href="/myvow-ai/chat"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-rose text-plum-950 px-6 py-4 text-base font-semibold shadow-lg shadow-mv-rose/20 hover:bg-mv-rose-soft transition min-h-[48px]"
              >
                <MessageCircleHeart className="w-4 h-4" />
                Talk to MyVow AI
              </Link>
              <Link
                href="/myvow-ai-funding"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-transparent border border-mv-mist/30 text-mv-mist px-6 py-4 text-base font-semibold hover:bg-mv-mist/10 transition min-h-[48px]"
              >
                <Sparkles className="w-4 h-4" />
                Help fund the model
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
