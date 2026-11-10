import Link from 'next/link'
import {
  ArrowRight,
  Brain,
  Check,
  Gauge,
  HeartHandshake,
  MessageCircleHeart,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Waypoints,
} from 'lucide-react'
import { MYVOW_AI_TIERS } from '@/lib/pricing'
import { PIPELINE, RESPONSE_SHAPE, AUDIENCES, COMMITMENTS } from '@/lib/ai-about'
import { mainSiteHref } from '@/lib/site-urls'

/**
 * The ChatRestore landing page, served at chatrestore.<host>/app to anyone not
 * signed in (middleware rewrites the guarded workspace to it). Signed-in
 * members get the workspace at the same address instead.
 *
 * Both front doors are ChatRestore's own, on this host: /signup for a new
 * visitor and /login for someone who has been here before. Neither is the
 * membership's -- ChatRestore has its own tiers and fees, and asking someone
 * who came for the model to sign in to a product they never asked for was the
 * wrong first thing to put in front of them.
 *
 * The hrefs are relative on purpose: both pages are served on this host (the
 * /ai prefix is added by middleware), and signing in here is what puts the
 * session cookie where the workspace can read it.
 *
 * Every conversion CTA on this page goes to SIGN_UP -- the hero, the three
 * plan buttons and the closing "Talk to ChatRestore". Only a signed-out
 * visitor ever sees this page (middleware serves the workspace to everyone
 * else), so the person reading "Start wherever you are" has no account to
 * sign in with, and a sign-in form is a wall rather than a first message.
 * SIGN_IN is offered beside them, in smaller type, for somebody who does.
 */
const SIGN_UP = '/signup'
const SIGN_IN = '/login?callbackUrl=%2Fapp'

export function ChatRestoreLanding() {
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
              This is <span className="text-mv-rose-soft">ChatRestore</span>.
            </h1>

            <p className="text-base sm:text-lg md:text-xl text-mv-mist/80 leading-relaxed mb-4 max-w-2xl mx-auto">
              Not a general-purpose chatbot with a Bible verse bolted on. A purpose-built restoration
              model with a safety layer in front of it, a scripture vault behind it, and a fixed
              answer shape it is never allowed to break.
            </p>

            <div className="flex flex-col flex-wrap sm:flex-row gap-3 justify-center mt-8">
              <Link
                href={SIGN_UP}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-rose text-plum-950 px-6 py-4 text-base font-semibold shadow-lg shadow-mv-rose/20 hover:bg-mv-rose-soft transition min-h-[48px]"
              >
                <MessageCircleHeart className="w-4 h-4" />
                Create your account
              </Link>
              <Link
                href="#how-it-works"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-transparent border border-mv-mist/30 text-mv-mist px-6 py-4 text-base font-semibold hover:bg-mv-mist/10 transition min-h-[48px]"
              >
                <Brain className="w-4 h-4" />
                How the model works
              </Link>
            </div>

            <p className="mt-5 text-sm text-mv-mist/70">
              Already have an account?{' '}
              <Link
                href={SIGN_IN}
                className="font-semibold text-mv-rose-soft hover:text-mv-rose-soft transition"
              >
                Sign in
              </Link>
            </p>

            <p className="mv-quote mv-quote--on-dark max-w-xl mx-auto text-sm sm:text-base mt-12 border-mv-rose/60 text-left">
              &ldquo;By wisdom a house is built, and through understanding it is established.&rdquo;
              <span className="block mt-2 not-italic text-mv-mist/70 text-xs">Proverbs 24:3</span>
            </p>
          </div>
        </div>
      </section>

      {/* ==================== PLANS ==================== */}
      <section id="pricing" className="container px-4 py-16 sm:py-24">
        <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-16">
          <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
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
          {MYVOW_AI_TIERS.map((plan) => (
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
                      ? 'text-[11px] uppercase tracking-wider font-bold px-2.5 py-1 rounded-full bg-mv-rose text-plum-950'
                      : 'text-[11px] uppercase tracking-wider font-bold px-2.5 py-1 rounded-full bg-mv-mist text-mv-plum/80'
                  }
                >
                  {plan.tag}
                </span>
              </div>

              <div className="flex items-baseline gap-1 mb-6">
                <span className="font-serif text-4xl font-semibold text-mv-plum">{plan.price}</span>
                <span className="text-sm text-mv-ink/65">{plan.cadence}</span>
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
                href={SIGN_UP}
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

      {/* ==================== WHAT MAKES IT DIFFERENT ==================== */}
      <section className="container px-4 py-16 sm:py-24">
        <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-16">
          <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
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
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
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
            {PIPELINE.map((stage) => (
              <li
                key={stage.step}
                className="relative rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-8 flex flex-col sm:flex-row gap-5 sm:gap-7"
              >
                <div className="flex sm:flex-col items-center sm:items-start gap-4 sm:gap-3 shrink-0">
                  <div className="w-12 h-12 rounded-xl bg-mv-plum flex items-center justify-center">
                    <stage.icon className="w-5 h-5 text-mv-rose-soft" />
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
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
              The answer contract
            </span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mt-3 mb-5">
              What comes back, every time
            </h2>
            <p className="text-base sm:text-lg text-mv-ink/70 leading-relaxed mb-6">
              ChatRestore does not return prose and hope for the best. It returns a structured record —
              the same fields in the same order, whether the message arrives at noon or at 3am. That
              structure is what makes the conversation reviewable by a human counsellor later.
            </p>
            <Link
              href={mainSiteHref('/chatrestore/plan')}
              className="inline-flex items-center gap-2 text-mv-plum font-semibold hover:text-mv-rose-ink transition"
            >
              See how it becomes a 7-day plan
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="rounded-2xl border border-mv-plum/10 bg-white overflow-hidden">
            <div className="bg-mv-plum px-5 py-3 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-mv-rose" />
              <span className="text-xs uppercase tracking-wider text-mv-mist/70">
                ChatRestore · structured response
              </span>
            </div>
            <ul className="divide-y divide-mv-plum/10">
              {RESPONSE_SHAPE.map((field) => (
                <li key={field.label} className="flex items-baseline justify-between gap-4 px-5 py-3">
                  <span className="text-sm font-medium text-mv-plum">{field.label}</span>
                  <span className="text-xs text-mv-ink/65 text-right">{field.hint}</span>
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
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
              Who it serves
            </span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mt-3">
              One model, three postures
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-5 max-w-6xl mx-auto">
            {AUDIENCES.map((aud) => (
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

      {/* ==================== COMMITMENTS ==================== */}
      <section className="mv-gradient-mist border-y border-mv-plum/10">
        <div className="container px-4 py-16 sm:py-24">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="text-xs sm:text-sm uppercase tracking-[0.2em] text-mv-rose-ink font-semibold">
              Our commitments
            </span>
            <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mt-3">
              What we will not trade away
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-5 max-w-5xl mx-auto">
            {COMMITMENTS.map((c) => (
              <div key={c.title} className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
                <div className="w-11 h-11 rounded-xl bg-mv-plum flex items-center justify-center mb-4">
                  <c.icon className="w-5 h-5 text-mv-rose-soft" />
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
              You do not need the right words. Start wherever you are — ChatRestore will meet you there.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href={SIGN_UP}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-rose text-plum-950 px-6 py-4 text-base font-semibold shadow-lg shadow-mv-rose/20 hover:bg-mv-rose-soft transition min-h-[48px]"
              >
                <MessageCircleHeart className="w-4 h-4" />
                Talk to ChatRestore
              </Link>
              <Link
                href="/funding"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-transparent border border-mv-mist/30 text-mv-mist px-6 py-4 text-base font-semibold hover:bg-mv-mist/10 transition min-h-[48px]"
              >
                <Sparkles className="w-4 h-4" />
                Help fund the model
              </Link>
            </div>

            <p className="mt-5 text-sm text-mv-mist/70">
              Already have an account?{' '}
              <Link
                href={SIGN_IN}
                className="font-semibold text-mv-rose-soft hover:text-mv-rose-soft transition"
              >
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}
