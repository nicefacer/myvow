import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { PIPELINE, RESPONSE_SHAPE, AUDIENCES, COMMITMENTS } from '@/lib/ai-about'

export const metadata = {
  title: 'About',
  description:
    'What ChatRestore is, the pipeline every message travels through, the response contract it must satisfy, and the commitments behind it.',
}

/**
 * The product-site About page. Content comes from lib/ai-about.ts, which the
 * light main-site page at /chatrestore renders from as well.
 */
export default function AiAboutPage() {
  return (
    <>
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20 md:py-24">
          <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">
            About ChatRestore
          </p>
          <h1 className="mt-4 max-w-3xl font-serif text-4xl font-bold leading-tight md:text-5xl">
            The model behind the marriage
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/65">
            ChatRestore is a purpose-built restoration model. It is not a general assistant with a
            Christian prompt attached — it is Qwen3.6-35B-A3B specialised for this one job, wrapped in a safety layer
            that runs first, a Scripture vault that enforces its own citations, and a response
            contract the model is not allowed to break.
          </p>
        </div>
      </section>

      {/* ------------------------------------------------------------ Pipeline */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">
            What happens to every message
          </h2>
          <p className="mt-3 max-w-2xl text-white/55">
            Four stages, in this order, every time. The first one is not the model.
          </p>

          <ol className="mt-12 grid gap-6 md:grid-cols-2">
            {PIPELINE.map((stage) => (
              <li
                key={stage.step}
                className="rounded-2xl border border-white/10 bg-mv-ink p-7"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-mv-rose/15">
                    <stage.icon className="h-5 w-5 text-mv-rose-ink" />
                  </div>
                  <span className="font-mono text-sm text-white/35">{stage.step}</span>
                </div>
                <h3 className="mt-5 text-lg font-semibold">{stage.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-white/60">{stage.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------------ Response shape */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <h2 className="font-serif text-3xl font-bold md:text-4xl">The response contract</h2>
              <p className="mt-4 leading-relaxed text-white/60">
                Every turn returns this schema. Not a paragraph that happens to contain these
                things — a validated object with these fields, or the turn fails. It is what makes
                the output something a counsellor can pick up mid-case.
              </p>
            </div>

            <ul className="grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-2">
              {RESPONSE_SHAPE.map((field) => (
                <li key={field.label} className="bg-mv-ink p-4">
                  <p className="text-sm font-semibold text-white">{field.label}</p>
                  <p className="mt-1 text-xs text-white/45">{field.hint}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------- Audiences */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">Who it is for</h2>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {AUDIENCES.map((aud) => (
              <div key={aud.title} className="rounded-2xl border border-white/10 bg-mv-ink p-7">
                <aud.icon className="h-6 w-6 text-mv-rose" />
                <h3 className="mt-5 text-lg font-semibold leading-snug">{aud.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-white/60">{aud.body}</p>
                <ul className="mt-5 space-y-2">
                  {aud.points.map((point) => (
                    <li key={point} className="flex gap-2.5 text-sm text-white/55">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-mv-rose" />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- Commitments */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold md:text-4xl">What we commit to</h2>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {COMMITMENTS.map((c) => (
              <div key={c.title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-7">
                <c.icon className="h-6 w-6 text-mv-rose-ink" />
                <h3 className="mt-5 text-lg font-semibold">{c.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-white/60">{c.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="container mx-auto px-4 py-20 text-center">
        <h2 className="font-serif text-3xl font-bold">Want the technical detail?</h2>
        <p className="mx-auto mt-3 max-w-lg text-white/60">
          The model card covers the base model, the training pipeline and how we evaluate it.
        </p>
        <Link
          href="/model"
          className="mt-8 inline-flex items-center gap-2 rounded-xl bg-mv-rose px-6 py-3 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
        >
          Read the model card <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    </>
  )
}
