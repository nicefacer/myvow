'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'

type QA = { q: string; a: React.ReactNode }

const items: QA[] = [
  {
    q: 'What is ChatRestore?',
    a: <>A Scripture-anchored AI companion being built for people seeking support through marital strain. It is spiritual support, not therapy, pastoral judgment, or emergency care.</>,
  },
  {
    q: 'What has been built, and what is still ahead?',
    a: <>The codebase includes a working web application, AI chat and safety workflows, learning/community features, privacy controls, and counselor-marketplace foundations. The current AI uses the base Qwen3.6-35B-A3B model (Apache 2.0) through Together AI. In development: custom LoRA fine-tuning, a humanization pass and DPO alignment using the open-source Bible first, then rights-cleared proprietary counseling transcripts, counselor-authored examples, and expert rankings. User-contributed excerpts require opt-in, anonymization, and human curation before training use.</>,
  },
  {
    q: 'How does MyVow approach safety and privacy?',
    a: <>The product includes risk-aware workflows and human-support pathways. Sensitive records use encryption and pseudonymous clinical identifiers. These controls are part of the design, but they do not make the product risk-free; independent review and further evaluation are goals for this round.</>,
  },
  {
    q: 'What is the business model?',
    a: <>ChatRestore has a free entry tier and published paid tiers at $19.99 and $49.99 per month. The operating model targets 82%+ gross margin, but that target must be validated against actual usage and provider costs. Conversion, retention, church billing, and repeatable partner distribution are also unproven.</>,
  },
  {
    q: 'What is the fundraising target?',
    a: <>MyVow is seeking $350,000 in pre-seed capital with a target valuation cap below $4 million. The financing instrument and final terms will be set in definitive offering documents.</>,
  },
  {
    q: 'What will the round fund?',
    a: <>The focus is domain adaptation and evaluation, NVIDIA NeMo guardrail integration alongside current deterministic screening, independent safety review and red-team testing, focused launch readiness, and tests of trusted distribution through churches and counselors. The feedback flow can collect thumbs-up/down signals; opt-in anonymized examples require human approval before any training use. Automatic retraining is not live yet.</>,
  },
  {
    q: 'How should we read the download and revenue projections?',
    a: <>They are illustrative scenarios, not actual traction or guarantees. The model charts 300,000 Year-1 downloads and growth from 5,000 paid subscribers / $1.2M ARR in Year 1 to 150,000 / $36M ARR in Year 5. The 1.7% conversion case is conservative; 5% is an upside assumption. Acquisition, conversion, retention, and revenue remain to be demonstrated.</>,
  },
  {
    q: 'Is a return or exit guaranteed?',
    a: <>No. This is an early-stage, high-risk investment. No return, liquidity, valuation, launch date, or commercial outcome is guaranteed. Any investment would be made only under definitive offering documents.</>,
  },
]

export function MyVowAIFAQ() {
  const [open, setOpen] = useState<number | null>(0)

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      {items.map((item, idx) => {
        const isOpen = open === idx
        return (
          <div key={item.q} className="overflow-hidden rounded-2xl border border-mv-plum/10 bg-white shadow-sm">
            <button
              onClick={() => setOpen(isOpen ? null : idx)}
              className="flex min-h-[56px] w-full items-start justify-between gap-4 px-5 py-4 text-left transition hover:bg-mv-mist-soft/60 sm:px-6 sm:py-5"
              aria-expanded={isOpen}
            >
              <span className="font-serif text-base leading-snug text-mv-plum sm:text-lg">{item.q}</span>
              <ChevronDown className={'mt-1 h-5 w-5 flex-shrink-0 text-mv-rose-ink transition-transform ' + (isOpen ? 'rotate-180' : '')} />
            </button>
            {isOpen && <div className="px-5 pb-5 text-sm leading-relaxed text-mv-ink/80 sm:px-6 sm:pb-6 sm:text-base">{item.a}</div>}
          </div>
        )
      })}
    </div>
  )
}
