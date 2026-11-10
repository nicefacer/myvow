import Link from 'next/link'
import {
  ArrowRight,
  BookOpenText,
  Building2,
  Code2,
  Gauge,
  LifeBuoy,
  Lock,
  ShieldCheck,
  Sparkles,
  Waypoints,
} from 'lucide-react'
import { MYVOW_AI_TIERS } from '@/lib/pricing'
import { MODEL_CARD } from '@/lib/ai-model'

export const metadata = {
  title: 'ChatRestore — a restoration model, not a chatbot',
}

const PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Safety runs before the model',
    body: 'A deterministic classifier — plain rules, not a prompt — reads every message first. Abuse, self-harm and danger short-circuit straight to a crisis response. The model never gets the chance to improvise on those.',
  },
  {
    icon: BookOpenText,
    title: 'Scripture it can actually cite',
    body: 'Passages come from a retrieval vault with citation enforcement, so a reference either matches the text it claims or it does not ship. Invented verses are a product failure, not a quirk.',
  },
  {
    icon: Waypoints,
    title: 'Structured, not conversational',
    body: 'Every response returns the same schema: what it heard, what it knows, what it does not, the risk level, what to do next, what to avoid, and a prayer. Guidance you can act on, not a wall of sympathy.',
  },
  {
    icon: LifeBuoy,
    title: 'A human is always reachable',
    body: 'Escalation is a first-class path, not a fallback. When a case needs a person, the model routes it to one and says so plainly.',
  },
]

const AUDIENCES = [
  {
    icon: Sparkles,
    tag: 'For individuals',
    title: 'Stand for your marriage with something that never sleeps',
    body: 'Guidance at 3am, on the day it breaks, without waiting for an appointment. Free to start.',
    href: '/pricing',
    cta: 'See individual plans',
  },
  {
    icon: Building2,
    tag: 'For churches & practices',
    title: 'Give every counsellor the same standard of care',
    body: 'Seats, shared workspaces, case handoff, SSO, and reporting on where escalations are coming from.',
    href: '/pricing#enterprise',
    cta: 'See enterprise plans',
  },
  {
    icon: Code2,
    tag: 'For developers',
    title: 'Build on the model directly',
    body: 'One base model, Qwen3.6-35B-A3B under Apache 2.0; specialised models trained on different data are on the development roadmap.',
    href: '/pricing#api',
    cta: 'See API pricing',
  },
]

export default function AiLandingPage() {
  return (
    <>
      {/* ---------------------------------------------------------------- Hero */}
      <section className="relative overflow-hidden border-b border-white/10">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,hsl(var(--mv-rose)/0.22),transparent_70%)]"
        />
        <div className="container relative mx-auto px-4 py-20 text-center md:py-28">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-medium text-white/70">
            <Gauge className="h-3.5 w-3.5 text-mv-rose" />
            Meet your Specialised Trained Model
          </span>

          <h1 className="mx-auto mt-6 max-w-4xl font-serif text-4xl font-bold leading-[1.1] tracking-tight md:text-6xl">
            A restoration model.
            <span className="block text-mv-rose-ink">Not a chatbot.</span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-white/65">
            General-purpose assistants will tell a woman in a collapsing marriage whatever keeps the
            conversation pleasant. ChatRestore is built to do the harder thing: name the risk, ground
            the answer in Scripture it can cite, and hand her to a human when she needs one.
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/app"
              className="inline-flex items-center gap-2 rounded-xl bg-mv-rose px-6 py-3 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
            >
              Open ChatRestore <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/model"
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
            >
              Read the model card
            </Link>
          </div>

          <p className="mt-5 text-xs text-white/70">
            Free tier, no card required · Crisis escalation on every plan
          </p>
        </div>
      </section>

      {/* ------------------------------------------------------------- Pillars */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <h2 className="max-w-2xl font-serif text-3xl font-bold md:text-4xl">
            What makes it different
          </h2>
          <p className="mt-3 max-w-2xl text-white/55">
            Four decisions that a general assistant does not make, and cannot be prompted into
            making reliably.
          </p>

          <div className="mt-12 grid gap-6 md:grid-cols-2">
            {PILLARS.map((pillar) => (
              <div
                key={pillar.title}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-7 transition-colors hover:border-mv-rose/40"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-mv-rose/15">
                  <pillar.icon className="h-5 w-5 text-mv-rose-ink" />
                </div>
                <h3 className="mt-5 text-lg font-semibold">{pillar.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-white/60">{pillar.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- Model strip */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center">
            <div>
              <h2 className="font-serif text-3xl font-bold md:text-4xl">Built in the open</h2>
              <p className="mt-4 leading-relaxed text-white/60">
                ChatRestore is built on Qwen3.6-35B-A3B, an Apache 2.0 open-weights model, served
                through Together AI. Custom LoRA fine-tuning, a humanisation pass and DPO
                preference alignment are planned — trained on the open-source Bible first, then on
                rights-cleared pastoral material, counselor-authored examples, and expert rankings.
                The training and evaluation work is a goal of this round, not a completed result.
              </p>
              <Link
                href="/model"
                className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-mv-rose-ink hover:text-mv-rose-soft"
              >
                Full model card and benchmarks <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <dl className="grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-2">
              {/* The first six are the current facts (see MODEL_CARD's
                  ordering); the planned rows are shown in full on /ai/model
                  with their marker. */}
              {MODEL_CARD.slice(0, 6).map((spec) => (
                <div key={spec.label} className="bg-mv-ink p-5">
                  <dt className="text-xs uppercase tracking-wider text-white/70">{spec.label}</dt>
                  <dd className="mt-1.5 font-semibold text-white">
                    {spec.value}
                    {spec.status !== 'current' && (
                      <span className="ml-2 rounded-full border border-amber-300/50 bg-amber-300/10 px-2 py-0.5 align-middle text-[10px] font-medium uppercase tracking-wide text-amber-200">
                        {spec.status === 'in_development' ? 'In development' : 'Planned'}
                      </span>
                    )}
                  </dd>
                  {spec.note && <p className="mt-1 text-xs text-white/45">{spec.note}</p>}
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------- Audiences */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">Three ways in</h2>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {AUDIENCES.map((item) => (
              <div
                key={item.tag}
                className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-7"
              >
                <item.icon className="h-6 w-6 text-mv-rose-ink" />
                <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">
                  {item.tag}
                </p>
                <h3 className="mt-2 text-lg font-semibold leading-snug">{item.title}</h3>
                <p className="mt-3 flex-1 text-sm leading-relaxed text-white/60">{item.body}</p>
                <Link
                  href={item.href}
                  className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-white hover:text-mv-rose"
                >
                  {item.cta} <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- Pricing */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-serif text-3xl font-bold md:text-4xl">Start free</h2>
              <p className="mt-3 max-w-xl text-white/55">
                Individual plans. Enterprise seats and API rates are on the pricing page.
              </p>
            </div>
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 text-sm font-semibold text-mv-rose-ink hover:text-mv-rose-soft"
            >
              All plans <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {MYVOW_AI_TIERS.map((tier) => (
              <div
                key={tier.id}
                className={
                  tier.highlight
                    ? 'rounded-2xl border-2 border-mv-rose bg-mv-rose/[0.07] p-7'
                    : 'rounded-2xl border border-white/10 bg-white/[0.03] p-7'
                }
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">{tier.name}</h3>
                  {tier.highlight && (
                    <span className="rounded-full bg-mv-rose px-2.5 py-0.5 text-[11px] font-semibold text-plum-950">
                      {tier.tag}
                    </span>
                  )}
                </div>
                <p className="mt-4 text-3xl font-bold">
                  {tier.price}
                  <span className="text-sm font-normal text-white/45">{tier.cadence}</span>
                </p>
                <ul className="mt-6 space-y-2.5">
                  {tier.features.map((feature) => (
                    <li key={feature} className="flex gap-2.5 text-sm text-white/65">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-mv-rose" />
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------------- CTA */}
      <section className="container mx-auto px-4 py-24 text-center">
        <Lock className="mx-auto h-8 w-8 text-mv-rose-ink" />
        <h2 className="mx-auto mt-6 max-w-2xl font-serif text-3xl font-bold md:text-4xl">
          Your conversations are not our training data
        </h2>
        <p className="mx-auto mt-4 max-w-xl leading-relaxed text-white/60">
          The model is trained on licensed corpora and counsellor-authored exemplars. What you type
          stays yours, and you can export or delete it whenever you want.
        </p>
        <Link
          href="/app"
          className="mt-9 inline-flex items-center gap-2 rounded-xl bg-mv-rose px-7 py-3.5 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
        >
          Open ChatRestore <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    </>
  )
}
