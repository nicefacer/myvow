import Link from 'next/link'
import type { Metadata } from 'next'
import { ArrowRight, BookOpenText, HeartHandshake, LockKeyhole, ShieldCheck } from 'lucide-react'
import { SupporterForm } from '@/components/chatrestore/supporter-form'
import { MyVowAIFAQ } from '@/components/chatrestore/faq'
import { PLAN_PRICE } from '@/lib/pricing'
import { chatAllowanceLabel } from '@/lib/chatrestore/caps'
import { companyUrl } from '@/lib/company'

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/chatrestore-funding') },
  title: 'MyVow | ChatRestore Pre-Seed',
  description: 'A focused pre-seed opportunity to build and validate faith-informed support for people navigating marital strain.',
  openGraph: {
    title: 'MyVow | ChatRestore Pre-Seed',
    description: 'Raising $350,000 to validate ChatRestore, a Scripture-anchored AI companion for marriage support.',
    type: 'website',
  },
}

const focusAreas = [
  { icon: BookOpenText, title: 'Faith-informed support', body: 'A Scripture-anchored companion for people seeking support through marital strain.' },
  { icon: ShieldCheck, title: 'Safety is part of the product', body: 'Risk-aware workflows, clear limits, and pathways toward human support.' },
  { icon: LockKeyhole, title: 'Privacy by design', body: 'Sensitive records use encryption and pseudonymous clinical identifiers; church access is deliberately restricted.' },
  { icon: HeartHandshake, title: 'Human care remains essential', body: 'ChatRestore is spiritual support\u2014not a substitute for therapy, pastoral judgment, or emergency services.' },
]

export default function MyVowFundingPage() {
  return (
    <div className="bg-mv-mist-soft text-mv-ink">
      <section className="relative overflow-hidden bg-mv-plum text-mv-mist">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-mv-rose/15 blur-3xl" />
        <div className="container relative mx-auto px-4 py-20 text-center sm:py-28">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-mv-rose-soft">MyVow &middot; ChatRestore</p>
          <h1 className="mx-auto mt-5 max-w-4xl font-serif text-4xl font-semibold leading-tight sm:text-6xl">
            Faith-informed support for the hardest seasons of marriage.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-mv-mist/75 sm:text-xl">
            We are building a Scripture-anchored AI companion that can make thoughtful support easier to reach between moments of human care&mdash;and we are raising to validate it responsibly.
          </p>
          <div className="mx-auto mt-9 flex max-w-3xl flex-wrap justify-center gap-3 text-sm">
            <span className="rounded-xl border border-white/15 bg-white/5 px-5 py-3"><strong className="text-mv-rose">$350,000</strong> pre-seed target</span>
            <span className="rounded-xl border border-white/15 bg-white/5 px-5 py-3">Target valuation cap: <strong className="text-mv-rose">below $4 million</strong></span>
          </div>
          <p className="mx-auto mt-3 max-w-2xl text-xs text-mv-mist/70">Financing instrument and final terms will be set in definitive documents.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/chatrestore-funding/deck" className="inline-flex items-center gap-2 rounded-xl bg-mv-rose px-6 py-3.5 font-semibold text-mv-ink hover:bg-mv-rose-soft">
              View six-slide investor deck <ArrowRight size={16} />
            </Link>
            <Link href="#supporter" className="inline-flex items-center gap-2 rounded-xl border border-white/25 px-6 py-3.5 font-semibold text-white hover:bg-white/10">
              Request a conversation
            </Link>
          </div>
        </div>
      </section>

      <section className="container mx-auto px-4 py-16 sm:py-20">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mv-rose-ink">The opportunity</p>
          <h2 className="mt-3 font-serif text-3xl text-mv-plum sm:text-4xl">Make support more reachable without pretending software is a person.</h2>
          <p className="mt-4 leading-relaxed text-mv-ink/70">People navigating relationship distress may seek help in the hours between appointments, conversations, and community support. MyVow is focused on a respectful, faith-informed first step&mdash;with safety boundaries and human care kept in view.</p>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {focusAreas.map(({ icon: Icon, title, body }) => (
            <article key={title} className="rounded-2xl border border-mv-plum/10 bg-white p-6 shadow-sm">
              <Icon className="h-6 w-6 text-mv-rose-ink" />
              <h3 className="mt-4 font-serif text-xl text-mv-plum">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-mv-ink/70">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="bg-white py-16 sm:py-20">
        <div className="container mx-auto grid max-w-6xl gap-10 px-4 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mv-rose-ink">What exists today</p>
            <h2 className="mt-3 font-serif text-3xl text-mv-plum sm:text-4xl">A substantial product foundation. Commercial proof is the next job.</h2>
            <p className="mt-4 leading-relaxed text-mv-ink/70">The codebase includes a working web application, AI chat and safety workflows, learning and community features, privacy controls, and counselor-marketplace foundations. The focused MVP is marriage support; expansion areas remain planned.</p>
            <p className="mt-4 leading-relaxed text-mv-ink/70">ChatRestore is built on Qwen3.6-35B-A3B (Apache 2.0), served through Together AI. In development: custom LoRA fine-tuning, a humanization pass and DPO preference alignment using the open-source Bible first, then rights-cleared proprietary counseling transcripts, counselor-authored examples, and expert rankings. User-contributed excerpts require opt-in, anonymization, and human curation before training use.</p>
            <p className="mt-4 leading-relaxed text-mv-ink/70">The thumbs-up/down feedback capture path exists; automatic retraining is not live. NVIDIA NeMo guardrail integration and independent evaluation are in development, alongside deterministic safety screening already in the product.</p>
          </div>
          <div className="rounded-3xl bg-mv-mist-soft p-7 sm:p-9">
            <h3 className="font-serif text-2xl text-mv-plum">The round buys evidence</h3>
            <ul className="mt-5 space-y-4 text-sm leading-relaxed text-mv-ink/75">
              <li><strong className="text-mv-plum">Product & evaluation:</strong> domain adaptation and repeatable quality, theological, and safety evaluations.</li>
              <li><strong className="text-mv-plum">Safety & trust:</strong> independent review, red-team testing, escalation readiness, privacy and launch readiness.</li>
              <li><strong className="text-mv-plum">Launch & learning:</strong> focused MVP launch and distribution tests with church and counselor channels.</li>
              <li><strong className="text-mv-plum">Operating discipline:</strong> measure activation, retention, paid conversion, cost to serve, and gross margin.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="container mx-auto px-4 py-16 sm:py-20">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mv-rose-ink">Business model</p>
          <h2 className="mt-3 font-serif text-3xl text-mv-plum sm:text-4xl">Start with one clear user offer; earn the right to expand.</h2>
          <p className="mt-4 leading-relaxed text-mv-ink/70">ChatRestore has a free entry tier and published paid subscription tiers. The operating model targets 82%+ gross margin, subject to validation against observed usage and provider costs. Church distribution and counseling-marketplace opportunities are part of the broader strategy; church billing and repeatable partner acquisition are not yet proven.</p>
        </div>
        <div className="mx-auto mt-8 grid max-w-3xl gap-4 sm:grid-cols-3">
          {[
            { name: 'Free', price: '$0', detail: 'Limited monthly access' },
            { name: 'Covenant Stander', price: PLAN_PRICE.STANDER, detail: 'Per month' },
            { name: 'Miracle Mirror', price: PLAN_PRICE.MIRACLE, detail: 'Per month' },
          ].map((tier) => (
            <div key={tier.name} className="rounded-2xl border border-mv-plum/10 bg-white p-5 text-center">
              <p className="text-xs font-semibold uppercase tracking-wider text-mv-rose-ink">{tier.name}</p>
              <p className="mt-2 font-serif text-3xl text-mv-plum">{tier.price}</p>
              <p className="mt-1 text-sm text-mv-ink/65">{tier.detail}</p>
            </div>
          ))}
        </div>
        <p className="mx-auto mt-6 max-w-3xl text-center text-sm leading-relaxed text-mv-ink/65">Illustrative, not actuals: the current scenario model uses 300,000 Year-1 downloads and charts growth from 5,000 paid subscribers / $1.2M ARR in Year 1 to 150,000 / $36M ARR in Year 5. The 1.7% conversion case is the conservative scenario; 5% is an upside assumption. Downloads, conversion, retention, and revenue are not yet demonstrated.</p>
      </section>

      <section className="bg-mv-plum py-16 text-mv-mist sm:py-20">
        <div className="container mx-auto max-w-4xl px-4 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mv-rose-soft">The invitation</p>
          <h2 className="mt-3 font-serif text-3xl sm:text-4xl">Back disciplined progress at the intersection of faith, care, and technology.</h2>
          <p className="mx-auto mt-5 max-w-2xl leading-relaxed text-mv-mist/75">We are seeking $350,000 in pre-seed capital at a target valuation cap below $4 million. This is a high-risk, early-stage investment; no return, liquidity, or outcome is guaranteed. Any investment would be made only under definitive offering documents.</p>
          <Link href="/chatrestore-funding/deck" className="mt-7 inline-flex items-center gap-2 rounded-xl bg-mv-rose px-6 py-3.5 font-semibold text-mv-ink hover:bg-mv-rose-soft">Review the six-slide deck <ArrowRight size={16} /></Link>
        </div>
      </section>

      <section className="bg-white py-16 sm:py-20">
        <div className="container mx-auto px-4">
          <div className="mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mv-rose-ink">Investor questions</p>
            <h2 className="mt-3 font-serif text-3xl text-mv-plum sm:text-4xl">Clear answers, including what remains unproven.</h2>
          </div>
          <div className="mt-8"><MyVowAIFAQ /></div>
        </div>
      </section>

      <section id="supporter" className="bg-mv-mist-soft py-16 sm:py-20">
        <div className="container mx-auto grid max-w-5xl gap-10 px-4 lg:grid-cols-2 lg:items-start">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-mv-rose-ink">Next step</p>
            <h2 className="mt-3 font-serif text-3xl text-mv-plum sm:text-4xl">Start with a thoughtful conversation.</h2>
            <p className="mt-4 leading-relaxed text-mv-ink/70">Request the product walkthrough, use-of-funds discussion, and diligence materials. We welcome faith-aligned investors and partners who value both mission and evidence.</p>
          </div>
          <SupporterForm />
        </div>
      </section>
      <footer className="bg-mv-plum px-4 py-6 text-center text-xs text-mv-mist/60">MyVow &middot; ChatRestore &middot; For discussion only; not an offer to sell securities.</footer>
    </div>
  )
}
