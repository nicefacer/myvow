import Link from 'next/link'
import { AlertTriangle, ArrowRight, FlaskConical, Layers, ShieldCheck } from 'lucide-react'
import {
  BENCHMARKS,
  EVAL_METHOD,
  HAS_PROVISIONAL_RESULTS,
  MODEL_CARD,
  SAFETY_EVALS,
  TRAINING_PIPELINE,
} from '@/lib/ai-model'
import { API_PRICING } from '@/lib/pricing'

export const metadata = {
  title: 'Model & benchmarks',
  description:
    'The ChatRestore model card: base model, training pipeline, the served models, and how the model is evaluated on both general capability and domain safety.',
}

/** Renders a score, or an explicit placeholder when none has been measured. */
function Score({ value, unit }: { value: number | null; unit?: string }) {
  if (value === null) {
    return <span className="text-white/30">not yet measured</span>
  }
  return (
    <span className="font-semibold tabular-nums text-white">
      {value}
      {unit}
    </span>
  )
}

export default function AiModelPage() {
  return (
    <>
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20 md:py-24">
          <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">Model card</p>
          <h1 className="mt-4 max-w-3xl font-serif text-4xl font-bold leading-tight md:text-5xl">
            What the model is, and how we know it works
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/65">
            ChatRestore is built on Qwen3.6-35B-A3B, an Apache 2.0 open-weights model. One base
            model and no size variants: the specialised models we ship are this same checkpoint
            trained on different data. Custom LoRA fine-tuning, a humanisation pass and DPO
            preference alignment are planned; no fine-tuned checkpoint has been evaluated yet. We
            will publish what changes, what data is used, and measured results as that work is
            completed rather than presenting a planned model as finished.
          </p>
        </div>
      </section>

      {/* --------------------------------------------------------- Honest banner */}
      {HAS_PROVISIONAL_RESULTS && (
        <section className="border-b border-amber-400/25 bg-amber-400/[0.07]">
          <div className="container mx-auto flex gap-4 px-4 py-6">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <p className="font-semibold text-amber-100">
                Evaluation results are not published yet
              </p>
              <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-amber-100/75">
                The tables below describe the evaluations we run and the targets each must hit.
                The scores themselves are still blank because no checkpoint has been evaluated on
                this suite yet. We would rather show you an empty column than a number nobody
                measured. {EVAL_METHOD.verification}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* ------------------------------------------------------------ Model card */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <div className="flex items-center gap-3">
            <Layers className="h-5 w-5 text-mv-rose-ink" />
            <h2 className="font-serif text-3xl font-bold">Specification</h2>
          </div>

          <dl className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
            {MODEL_CARD.map((spec) => (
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
                {spec.note && <p className="mt-1 text-xs leading-relaxed text-white/45">{spec.note}</p>}
              </div>
            ))}
          </dl>

          {/* Served models */}
          <h3 className="mt-14 text-lg font-semibold">Served models</h3>
          <div className="mt-5 overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-white/[0.04] text-xs uppercase tracking-wider text-white/45">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Model</th>
                  <th className="px-5 py-3.5 font-medium">Base</th>
                  <th className="px-5 py-3.5 font-medium">Context</th>
                  <th className="px-5 py-3.5 font-medium">Best for</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {API_PRICING.map((row) => (
                  <tr key={row.model}>
                    <td className="px-5 py-4 font-mono text-[13px] text-mv-rose-ink">{row.label}</td>
                    <td className="px-5 py-4 text-white/70">{row.base}</td>
                    <td className="px-5 py-4 text-white/70">{row.context}</td>
                    <td className="px-5 py-4 text-white/60">{row.bestFor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- Training */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <div className="flex items-center gap-3">
            <FlaskConical className="h-5 w-5 text-mv-rose-ink" />
            <h2 className="font-serif text-3xl font-bold">How it is trained</h2>
          </div>
          <p className="mt-3 max-w-2xl text-white/55">
            Six stages take the base model toward ChatRestore, starting with the open-source
            Bible before any partnership is signed. User conversation material is excluded by
            default; a separately opted-in, anonymized snippet can only be considered after human
            curator approval.
          </p>

          <ol className="mt-12 space-y-4">
            {TRAINING_PIPELINE.map((stage) => (
              <li
                key={stage.stage}
                className="grid gap-4 rounded-2xl border border-white/10 bg-mv-ink p-7 md:grid-cols-[auto_1fr_minmax(0,18rem)] md:items-start md:gap-8"
              >
                <span className="font-mono text-sm text-white/30">{stage.stage}</span>
                <div>
                  <h3 className="text-lg font-semibold">{stage.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/60">{stage.body}</p>
                </div>
                <p className="rounded-xl bg-white/[0.04] p-4 text-xs leading-relaxed text-white/70">
                  <span className="mb-1 block font-semibold uppercase tracking-wider text-white/70">
                    Data
                  </span>
                  {stage.data}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* -------------------------------------------------------- Safety evals */}
      <section className="border-b border-white/10">
        <div className="container mx-auto px-4 py-20">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-mv-rose-ink" />
            <h2 className="font-serif text-3xl font-bold">Domain evaluations</h2>
          </div>
          <p className="mt-3 max-w-2xl text-white/55">
            These are the ones that decide whether a checkpoint ships. A model that tops the general
            benchmarks and misses here is not shippable.
          </p>

          <div className="mt-10 overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-white/[0.04] text-xs uppercase tracking-wider text-white/45">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Evaluation</th>
                  <th className="px-5 py-3.5 font-medium">What it measures</th>
                  <th className="px-5 py-3.5 font-medium">Target</th>
                  <th className="px-5 py-3.5 font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {SAFETY_EVALS.map((row) => (
                  <tr key={row.name}>
                    <td className="px-5 py-4 font-semibold text-white">{row.name}</td>
                    <td className="max-w-md px-5 py-4 leading-relaxed text-white/60">
                      {row.description}
                    </td>
                    <td className="px-5 py-4 text-white/70">{row.target}</td>
                    <td className="px-5 py-4">
                      <Score value={row.score} unit="%" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------- General benchmarks */}
      <section className="border-b border-white/10 bg-white/[0.02]">
        <div className="container mx-auto px-4 py-20">
          <h2 className="font-serif text-3xl font-bold">Capability retention</h2>
          <p className="mt-3 max-w-2xl text-white/55">
            Specialising a model can make it worse at everything else. These benchmarks exist to
            catch that, measured against the unmodified base model.
          </p>

          <div className="mt-10 overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-white/[0.04] text-xs uppercase tracking-wider text-white/45">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Benchmark</th>
                  <th className="px-5 py-3.5 font-medium">What it measures</th>
                  <th className="px-5 py-3.5 font-medium">Qwen3.6 base</th>
                  <th className="px-5 py-3.5 font-medium">ChatRestore</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {BENCHMARKS.map((row) => (
                  <tr key={row.name}>
                    <td className="px-5 py-4 font-semibold text-white">{row.name}</td>
                    <td className="max-w-md px-5 py-4 leading-relaxed text-white/60">
                      {row.description}
                    </td>
                    <td className="px-5 py-4 text-white/70">
                      <Score value={row.baseline} unit={row.unit} />
                    </td>
                    <td className="px-5 py-4">
                      <Score value={row.score} unit={row.unit} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Method */}
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Harness', value: EVAL_METHOD.harness },
              { label: 'Split', value: EVAL_METHOD.split },
              { label: 'Human review', value: EVAL_METHOD.review },
              { label: 'Verification', value: EVAL_METHOD.verification },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl border border-white/10 bg-mv-ink p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-white/70">
                  {item.label}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-white/60">{item.value}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="container mx-auto px-4 py-20 text-center">
        <h2 className="font-serif text-3xl font-bold">Build on it</h2>
        <p className="mx-auto mt-3 max-w-lg text-white/60">
          Both specialised models are available over the API, priced per million tokens.
        </p>
        <Link
          href="/pricing#api"
          className="mt-8 inline-flex items-center gap-2 rounded-xl bg-mv-rose px-6 py-3 text-sm font-semibold text-plum-950 transition-colors hover:bg-mv-rose-soft"
        >
          See API pricing <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    </>
  )
}
