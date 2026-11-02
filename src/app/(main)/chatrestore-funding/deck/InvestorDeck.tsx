'use client'

import { useState } from 'react'
import { PLAN_PRICE } from '@/lib/pricing'
import Link from 'next/link'
import { ArrowLeft, Check, Copy, Printer } from 'lucide-react'

const LINKEDIN_POST = `Faith should shape how we build technology\u2014not just how we market it.\n\nMyVow is building ChatRestore: a Scripture-anchored AI companion for people navigating marital strain, with safety boundaries and pathways to human support. The goal is practical and humble: make thoughtful support easier to reach between the moments when help is available.\n\nWe have built the product foundations: a working web application, AI chat and safety workflows, privacy controls, learning/community features, and counselor-marketplace foundations. The current AI runs on the base Qwen3.6-35B-A3B model (Apache 2.0) through Together AI. We are developing custom LoRA fine-tuning, a humanization pass and preference alignment on the open-source Bible first, then rights-cleared proprietary counseling transcripts, counselor-authored examples, and expert rankings; a thumbs-up/down feedback flow with opt-in, anonymized examples and human curation before training; and NVIDIA NeMo guardrails. These capabilities are in development, not yet represented as shipped or evaluated.\n\nOur operating model targets 82%+ gross margin, subject to real-usage validation. Illustrative scenarios model 300,000 Year-1 downloads and a five-year path from 5,000 paid subscribers / $1.2M ARR to 150,000 / $36M ARR. These are projections, not traction or guarantees; conversion, retention, and acquisition costs remain to be proven.\n\nWe are raising $350,000 in pre-seed capital, targeting a valuation cap below $4 million. This round is designed to build and evaluate the roadmap, launch the focused MVP, and measure real-world activation, retention, paid conversion, and trusted-channel distribution.\n\nI would value introductions to faith-aligned angels and impact investors who believe vulnerable people deserve technology built with both conviction and care.\n\nIf that is you\u2014or someone you know\u2014please message me.\n\n[Founder name] | [Contact / deck link]`

function Slide({
  number,
  title,
  dark = false,
  children,
}: {
  number: string
  title: string
  dark?: boolean
  children: React.ReactNode
}) {
  return (
    <section className={`deck-slide ${dark ? 'deck-slide-dark' : ''}`}>
      <div className="deck-kicker">MYVOW &middot; CHATRESTORE <span>PRE-SEED &middot; {number} / 6</span></div>
      <div className="deck-content">
        <p className="deck-eyebrow">{title}</p>
        {children}
      </div>
      <div className="deck-footer">Faith-led care. Built with measurable responsibility.</div>
    </section>
  )
}

export default function InvestorDeck() {
  const [copied, setCopied] = useState(false)

  async function copyLinkedInPost() {
    await navigator.clipboard.writeText(LINKEDIN_POST)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  return (
    <main className="investor-deck">
      <style jsx global>{`
        .investor-deck { --plum: #24152f; --rose: #d9a2a0; --cream: #fbf8f2; --ink: #28232b; --muted: #746b76; }
        .deck-toolbar { position: sticky; top: 0; z-index: 10; display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: .8rem max(1rem, calc((100vw - 1100px) / 2)); background: var(--plum); color: white; }
        .deck-toolbar a, .deck-toolbar button { color: white; font-size: .9rem; }
        .deck-toolbar button { display: inline-flex; align-items: center; gap: .55rem; border: 0; border-radius: .65rem; padding: .65rem 1rem; background: var(--rose); color: var(--plum); font-weight: 700; cursor: pointer; }
        .deck-slide { position: relative; display: flex; min-height: 76vh; flex-direction: column; justify-content: center; overflow: hidden; padding: clamp(2.2rem, 7vw, 6rem); background: var(--cream); color: var(--ink); border-bottom: 1px solid #e8e1e9; }
        .deck-slide-dark { background: var(--plum); color: var(--cream); }
        .deck-kicker, .deck-footer { position: absolute; left: clamp(2.2rem, 7vw, 6rem); right: clamp(2.2rem, 7vw, 6rem); color: var(--muted); font-size: .68rem; font-weight: 700; letter-spacing: .18em; text-transform: uppercase; }
        .deck-kicker { top: 1.5rem; display: flex; justify-content: space-between; }
        .deck-slide-dark .deck-kicker, .deck-slide-dark .deck-footer { color: #d6c8db; }
        .deck-footer { bottom: 1.5rem; letter-spacing: .08em; text-transform: none; }
        .deck-content { width: min(100%, 1050px); margin: 0 auto; }
        .deck-eyebrow { margin: 0 0 1rem; color: #8c536c; font-size: .75rem; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; }
        .deck-slide-dark .deck-eyebrow { color: var(--rose); }
        .deck-title { max-width: 950px; margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: clamp(2.35rem, 6vw, 5.3rem); line-height: 1.04; letter-spacing: -.035em; }
        .deck-subtitle { max-width: 760px; margin: 1.5rem 0 0; color: var(--muted); font-size: clamp(1rem, 2vw, 1.35rem); line-height: 1.55; }
        .deck-slide-dark .deck-subtitle { color: #e4dce8; }
        .deck-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; margin-top: 2rem; }
        .deck-card { border: 1px solid #e3dbe5; border-radius: 1rem; padding: 1.25rem; background: white; }
        .deck-slide-dark .deck-card { border-color: #594562; background: #30203b; }
        .deck-card h3 { margin: 0 0 .55rem; color: var(--plum); font-size: 1.05rem; }
        .deck-slide-dark .deck-card h3 { color: var(--rose); }
        .deck-card p { margin: 0; color: var(--muted); font-size: .94rem; line-height: 1.5; }
        .deck-slide-dark .deck-card p { color: #e4dce8; }
        .deck-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75rem 1.5rem; margin: 1.6rem 0 0; padding: 0; list-style: none; }
        .deck-list li { padding: .75rem 0; border-bottom: 1px solid #e5dde6; font-size: 1rem; line-height: 1.45; }
        .deck-slide-dark .deck-list li { border-color: #594562; }
        .deck-highlight { color: #854660; font-weight: 800; }
        .deck-slide-dark .deck-highlight { color: var(--rose); }
        .linkedin-panel { max-width: 880px; margin: 2rem auto; padding: 1.5rem; border: 1px solid #e3dbe5; border-radius: 1rem; background: white; }
        .linkedin-panel pre { white-space: pre-wrap; font: inherit; font-size: .92rem; line-height: 1.65; }
        .linkedin-panel button { display: inline-flex; align-items: center; gap: .5rem; padding: .7rem 1rem; border: 0; border-radius: .6rem; background: var(--plum); color: white; font-weight: 700; cursor: pointer; }
        @media (max-width: 700px) { .deck-grid { grid-template-columns: 1fr; } .deck-list { grid-template-columns: 1fr; } .deck-slide { min-height: 80vh; } }
        @media print {
          @page { size: landscape; margin: 0; }
          body { margin: 0 !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
          .no-print, .linkedin-panel { display: none !important; }
          .deck-slide { width: 13.333in; height: 7.5in; min-height: 7.5in; padding: .65in .8in; border: 0; break-after: page; page-break-after: always; }
          .deck-slide:nth-of-type(6) { break-after: auto; page-break-after: auto; }
          .deck-kicker, .deck-footer { left: .8in; right: .8in; }
          .deck-kicker { top: .3in; }
          .deck-footer { bottom: .3in; }
          .deck-title { font-size: 44pt; }
          .deck-subtitle { font-size: 17pt; }
          .deck-card { padding: .18in; }
          .deck-card p, .deck-list li { font-size: 12pt; }
        }
      `}</style>

      <nav className="deck-toolbar no-print" aria-label="Investor deck actions">
        <Link href="/chatrestore-funding" className="inline-flex items-center gap-2"><ArrowLeft size={16} /> Funding overview</Link>
        <span className="hidden sm:inline text-sm text-white/70">Six-slide investor deck + LinkedIn draft</span>
        <button onClick={() => window.print()}><Printer size={16} /> Save as PDF</button>
      </nav>

      <Slide number="01" title="The opportunity" dark>
        <h1 className="deck-title">Faith-informed support for the hardest seasons of marriage.</h1>
        <p className="deck-subtitle">ChatRestore is a Scripture-anchored AI companion being built to make thoughtful support more reachable between the moments when people can access human care.</p>
        <div className="deck-grid">
          <div className="deck-card"><h3>A deeply personal need</h3><p>People navigating marital strain often need a steady next step before a counselor or pastor is available.</p></div>
          <div className="deck-card"><h3>A trust-sensitive category</h3><p>Faith, privacy, safety, and humility must be designed into the product&mdash;not bolted on after growth.</p></div>
          <div className="deck-card"><h3>Our conviction</h3><p>Technology can extend access to care while honoring the role of trusted human relationships.</p></div>
        </div>
        <p className="deck-subtitle"><span className="deck-highlight">Pre-seed raise:</span> $350,000 &middot; target valuation cap below $4 million</p>
      </Slide>

      <Slide number="02" title="The problem">
        <h2 className="deck-title">Support is fragmented&mdash;and the difficult moment rarely waits.</h2>
        <p className="deck-subtitle">For people who want faith-aligned help with marriage strain, the path can feel split between private prayer, limited-access counseling, and general-purpose digital tools that do not understand their convictions.</p>
        <ul className="deck-list">
          <li><span className="deck-highlight">Between appointments:</span> meaningful support is not always available when distress surfaces.</li>
          <li><span className="deck-highlight">A fit problem:</span> generic tools are not designed around a user&rsquo;s faith context or pastoral boundaries.</li>
          <li><span className="deck-highlight">A trust problem:</span> sensitive conversations require privacy, clear limits, and safe escalation.</li>
          <li><span className="deck-highlight">A capacity problem:</span> pastors and counselors cannot be present in every in-between moment.</li>
        </ul>
      </Slide>

      <Slide number="03" title="The product" dark>
        <h2 className="deck-title">A focused companion, connected to human care.</h2>
        <p className="deck-subtitle">ChatRestore pairs Scripture-anchored conversation with risk-aware workflows and pathways to human support. It is spiritual support&mdash;not a replacement for therapy, pastoral judgment, or emergency services.</p>
        <div className="deck-grid">
          <div className="deck-card"><h3>Built foundations</h3><p>Working web product, AI chat, safety routing, learning/community features, privacy controls, and counselor-marketplace foundations.</p></div>
          <div className="deck-card"><h3>Trust by design</h3><p>Sensitive records use encryption and pseudonymous clinical identifiers; church views exclude individual counseling, AI, journal, and crisis activity.</p></div>
          <div className="deck-card"><h3>In development</h3><p>Custom LoRA fine-tuning and preference alignment on rights-cleared proprietary counseling transcripts, counselor-authored examples, and expert rankings. Thumbs-up/down feedback can inform training only after opt-in, anonymization, and human curation. Not yet shipped or evaluated.</p></div>
        </div>
      </Slide>

      <Slide number="04" title="The model & route to market">
        <h2 className="deck-title">A simple consumer offer. Trusted communities can lower the path to discovery.</h2>
        <div className="deck-grid">
          <div className="deck-card"><h3>Free entry</h3><p>Build access and learn what users value, with usage limits and safety workflows.</p></div>
          <div className="deck-card"><h3>Paid subscriptions</h3><p>Published ChatRestore tiers: {PLAN_PRICE.STANDER} and {PLAN_PRICE.MIRACLE} per month. Conversion, retention, and margins are validation goals&mdash;not claimed traction.</p></div>
          <div className="deck-card"><h3>Distribution to test</h3><p>Church and counselor referrals, faith-oriented content, and direct discovery. Church billing and partner acquisition are not yet proven.</p></div>
        </div>
        <div className="deck-card mt-5"><h3>Illustrative operating model &mdash; projections, not actuals</h3><p>82%+ gross-margin target, subject to usage validation. Scenarios model 300,000 Year-1 downloads; a five-year path from 5,000 paid subscribers / $1.2M ARR to 150,000 / $36M ARR. Acquisition, conversion, retention, and serving costs remain unproven; no forecast is guaranteed.</p></div>
        <p className="deck-subtitle">Near term: validate one focused marriage-support use case before expanding the product scope. The 5% conversion case is an upside assumption, not observed performance.</p>
      </Slide>

      <Slide number="05" title="What this round unlocks" dark>
        <h2 className="deck-title">$350,000 to move from substantial build to measured proof.</h2>
        <div className="deck-grid">
          <div className="deck-card"><h3>Product & evaluation</h3><p>Build custom LoRA weights and DPO preference alignment from rights-cleared proprietary counseling transcripts, counselor-authored examples, and expert rankings; evaluate quality and theological fit.</p></div>
          <div className="deck-card"><h3>Safety & trust</h3><p>Develop an NVIDIA NeMo guardrail layer alongside current deterministic screening; fund independent review, red-team testing, escalation operations, and launch readiness.</p></div>
          <div className="deck-card"><h3>Launch & learning</h3><p>Run a focused MVP launch and test trusted-channel distribution with churches and counselors.</p></div>
        </div>
        <ul className="deck-list">
          <li>Measure activation and repeat use.</li>
          <li>Establish cohort retention and paid conversion.</li>
          <li>Track cost per active user and gross margin.</li>
          <li>Earn partner trust before broad expansion.</li>
        </ul>
      </Slide>

      <Slide number="06" title="The invitation">
        <h2 className="deck-title">Help build care technology worthy of the trust it asks for.</h2>
        <p className="deck-subtitle"><span className="deck-highlight">Raising $350,000 pre-seed</span><br />Target valuation cap: below $4,000,000<br />Final instrument and terms to be set in definitive financing documents.</p>
        <div className="deck-grid">
          <div className="deck-card"><h3>Who we seek</h3><p>Faith-aligned angels and impact investors who value both mission and disciplined evidence.</p></div>
          <div className="deck-card"><h3>What success means</h3><p>A focused launch, independently reviewed safety, and clear evidence on engagement, retention, and willingness to pay.</p></div>
          <div className="deck-card"><h3>Next step</h3><p>Request the product walkthrough, use-of-funds detail, and diligence materials.</p></div>
        </div>
        <p className="deck-subtitle"><span className="deck-highlight">Contact:</span> [Founder name] &middot; [Email] &middot; [Deck / data-room link]</p>
      </Slide>

      <section className="linkedin-panel no-print" aria-labelledby="linkedin-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="deck-eyebrow">Companion asset</p><h2 id="linkedin-heading" className="m-0 font-serif text-2xl text-mv-plum">LinkedIn launch structure</h2></div>
          <button onClick={copyLinkedInPost}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Copied' : 'Copy post'}</button>
        </div>
        <pre className="mt-5">{LINKEDIN_POST}</pre>
        <p className="mb-0 text-sm text-mv-ink/60">Before posting: replace bracketed contact details and verify that the financing instrument and cap language match your counsel-approved terms.</p>
      </section>
    </main>
  )
}
