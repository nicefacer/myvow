import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ArrowRight, CircleSlash, Phone, Quote, ShieldCheck } from 'lucide-react'
import { CRISIS_HOTLINES } from '@/lib/crisis-lock'
import {
  USE_CASES,
  categoryOf,
  relatedUseCases,
  findUseCase,
} from '@/lib/chatrestore-use-cases'

/**
 * One use case, in full.
 *
 * The page order is deliberate and is the same on every use case: the
 * situation in the reader's words, then what the product does, then what comes
 * back, then how to start, then -- at the same weight as the rest, never in
 * small print -- what it will not do, and the numbers to call instead. A
 * restoration product that buries the limits section is the thing this layout
 * exists to prevent.
 */

export function generateStaticParams() {
  return USE_CASES.map((useCase) => ({ slug: useCase.slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const useCase = findUseCase(slug)
  if (!useCase) return { title: 'Not found' }
  return { title: useCase.title, description: useCase.summary }
}

export default async function AiUseCasePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const useCase = findUseCase(slug)
  if (!useCase) notFound()

  const category = categoryOf(useCase)
  const related = relatedUseCases(useCase)

  return (
    <article>
      {/* ---------------------------------------------------------------- Hero */}
      <section className="border-b border-white/10">
        <div className="container mx-auto max-w-4xl px-4 py-14 md:py-20">
          <Link
            href="/use-cases"
            className="inline-flex items-center gap-2 text-sm text-white/70 hover:text-mv-rose"
          >
            <ArrowLeft className="h-4 w-4" /> All use cases
          </Link>

          <div className="mt-8 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-mv-rose/15">
              <useCase.icon className="h-6 w-6 text-mv-rose-ink" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">
                {category.label}
              </p>
              <p className="text-xs uppercase tracking-wider text-white/35">{useCase.tag}</p>
            </div>
          </div>

          <h1 className="mt-6 font-serif text-3xl font-bold leading-tight md:text-5xl">
            {useCase.title}
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-white/65">{useCase.summary}</p>
        </div>
      </section>

      {/* ----------------------------------------------------------- Situation */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto max-w-4xl px-4 py-14 md:py-16">
          <h2 className="font-serif text-2xl font-bold md:text-3xl">Where this starts</h2>
          <div className="mt-5 space-y-4">
            {useCase.situation.map((paragraph) => (
              <p key={paragraph} className="leading-relaxed text-white/65">
                {paragraph}
              </p>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ Pipeline */}
      <section className="border-b border-white/10">
        <div className="container mx-auto max-w-4xl px-4 py-14 md:py-16">
          <h2 className="font-serif text-2xl font-bold md:text-3xl">What ChatRestore does</h2>
          <p className="mt-3 text-white/55">
            In this order, every time. The first stage is not the model.
          </p>

          <ol className="mt-10 grid gap-5 md:grid-cols-2">
            {useCase.pipeline.map((stage, index) => (
              <li key={stage.title} className="rounded-2xl border border-white/10 bg-mv-ink p-6">
                <span className="font-mono text-sm text-white/30">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3 className="mt-3 text-base font-semibold leading-snug">{stage.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-white/60">{stage.body}</p>
              </li>
            ))}
          </ol>

          {useCase.planned && (
            <p className="mt-8 rounded-xl border border-amber-400/25 bg-amber-400/5 p-5 text-sm leading-relaxed text-amber-100/80">
              <strong className="font-semibold text-amber-100">Not built yet:</strong>{' '}
              {useCase.planned}
            </p>
          )}
        </div>
      </section>

      {/* ------------------------------------------------------------- Returns */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto max-w-4xl px-4 py-14 md:py-16">
          <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <h2 className="font-serif text-2xl font-bold md:text-3xl">What you get back</h2>
              <p className="mt-4 leading-relaxed text-white/60">
                Every turn returns a validated structure rather than a paragraph that happens to
                contain these things. The{' '}
                <Link href="/about" className="text-mv-rose hover:underline">
                  response contract
                </Link>{' '}
                is the same on every use case; this is the part of it that carries the weight here.
              </p>
            </div>

            <ul className="grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10">
              {useCase.returns.map((item) => (
                <li key={item} className="flex gap-3 bg-mv-ink p-4 text-sm text-white/70">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-mv-rose" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- Openers */}
      <section className="border-b border-white/10">
        <div className="container mx-auto max-w-4xl px-4 py-14 md:py-16">
          <h2 className="font-serif text-2xl font-bold md:text-3xl">How to start</h2>
          <p className="mt-3 max-w-2xl text-white/55">
            There is no prompt to get right. These are openings that work, written the way a person
            types at the time of night they type them.
          </p>

          <ul className="mt-9 space-y-4">
            {useCase.openers.map((opener) => (
              <li
                key={opener}
                className="flex gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6"
              >
                <Quote className="h-4 w-4 shrink-0 text-mv-rose-ink" />
                <p className="text-sm leading-relaxed text-white/75">{opener}</p>
              </li>
            ))}
          </ul>

          <Link
            href="/app"
            className="mt-9 inline-flex items-center gap-2 rounded-lg bg-mv-rose px-5 py-3 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
          >
            Start a conversation <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* -------------------------------------------------------------- Limits */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto max-w-4xl px-4 py-14 md:py-16">
          <h2 className="font-serif text-2xl font-bold md:text-3xl">What it will not do</h2>

          <ul className="mt-8 space-y-4">
            {useCase.limits.map((limit) => (
              <li key={limit} className="flex gap-3.5 text-white/70">
                <CircleSlash className="mt-1 h-4 w-4 shrink-0 text-mv-rose" />
                <span className="leading-relaxed">{limit}</span>
              </li>
            ))}
          </ul>

          <div className="mt-10 rounded-2xl border border-white/10 bg-mv-ink p-7">
            <div className="flex items-center gap-3">
              <Phone className="h-5 w-5 text-mv-rose" />
              <p className="font-semibold text-white">If you need a person now</p>
            </div>
            <ul className="mt-5 grid gap-4 sm:grid-cols-3">
              {CRISIS_HOTLINES.map((hotline) => (
                <li key={hotline.number}>
                  <p className="text-xs uppercase tracking-wider text-white/70">{hotline.label}</p>
                  <a
                    href={hotline.href}
                    className="mt-1 block text-lg font-semibold text-mv-rose hover:underline"
                  >
                    {hotline.number}
                  </a>
                  <p className="mt-1 text-xs leading-relaxed text-white/70">{hotline.detail}</p>
                </li>
              ))}
            </ul>
          </div>

          <p className="mt-6 flex gap-3 text-sm leading-relaxed text-white/70">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-mv-rose" />
            <span>
              What the model is never allowed to decide, what the safety layer does before it runs,
              and how to report a harmful response are all written down in the{' '}
              <Link href="/responsible-ai" className="text-mv-rose hover:underline">
                Responsible AI Policy
              </Link>
              , alongside the{' '}
              <Link href="/usage-policy" className="text-mv-rose hover:underline">
                Usage Policy
              </Link>
              .
            </span>
          </p>
        </div>
      </section>

      {/* ------------------------------------------------------------- Related */}
      <section>
        <div className="container mx-auto max-w-4xl px-4 py-14 md:py-16">
          <h2 className="font-serif text-2xl font-bold md:text-3xl">Read next</h2>
          <ul className="mt-8 grid gap-5 md:grid-cols-3">
            {related.map((other) => (
              <li key={other.slug} className="flex">
                <Link
                  href={`/use-cases/${other.slug}`}
                  className="group flex w-full flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-6 transition-colors hover:border-mv-rose/40"
                >
                  <other.icon className="h-5 w-5 text-mv-rose-ink" />
                  <h3 className="mt-4 text-base font-semibold leading-snug group-hover:text-mv-rose-ink">
                    {other.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/55">{other.tag}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </article>
  )
}
