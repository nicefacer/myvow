'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { PLAN_PRICE } from '@/lib/pricing'

type QA = { q: string; a: React.ReactNode }

const items: QA[] = [
  {
    q: 'What exactly is ChatRestore?',
    a: (
      <>
        ChatRestore is a scripture-trained AI companion built for three audiences: <strong>women navigating marital crisis</strong>,{' '}
        <strong>Christian counsellors</strong> who need a 24/7 first-response layer for their clients, and{' '}
        <strong>churches</strong> that want a private, safe, biblically-anchored tool their marriage ministries can offer members.
        It is a &ldquo;secret friend&rdquo; that speaks with radical scriptural truth rather than secular sentiment.
      </>
    ),
  },
  {
    q: 'How is this different from ChatGPT or a generic AI wrapper?',
    a: (
      <>
        We are not a prompt on top of ChatGPT. Our defense is three layers deep: a custom-weights model fine-tuned with QLoRA on
        proprietary pastoral counselling transcripts, a retrieval-augmented Scripture vault, and a closed-loop data flywheel where
        thumbs-up interactions from the free tier continuously retrain the core model. A generic competitor cannot replicate that
        counselling intelligence.
      </>
    ),
  },
  {
    q: 'How does it stay safe when someone is in real danger?',
    a: (
      <>
        We use NVIDIA NeMo input/output guardrails. The moment a user types language matching physical abuse, domestic violence, or
        self-harm keywords, the generative AI is <strong>blocked immediately</strong> and the app serves a hardcoded static screen
        with local domestic-abuse hotlines and shelter locations. The onboarding screen also filters out users in physical danger
        before they ever talk to the AI.
      </>
    ),
  },
  {
    q: 'Why will Apple and Google approve it?',
    a: (
      <>
        We legally position ChatRestore as a <strong>Spiritual Mentorship and Faith Devotional Companion</strong>. No clinical or
        medical terminology appears in metadata, marketing, or in-app copy — no &ldquo;therapy&rdquo;, &ldquo;treatment&rdquo;, or
        &ldquo;psychology&rdquo;. This is the same category as Hallow and Glorify, both of which sit comfortably in the App Store.
      </>
    ),
  },
  {
    q: 'What are you asking for, and what do I get?',
    a: (
      <>
        A <strong>$300,000 seed round</strong> in exchange for <strong>30% total equity</strong> at a{' '}
        <strong>$1M post-money valuation</strong>. Individual supporter slots are $45,000 = 4.5% equity + a permanent board seat.
        A lead syndicate ticket is $150,000 = 15%.
      </>
    ),
  },
  {
    q: 'Can I split the payment?',
    a: (
      <>
        Yes. You can deposit an upfront fraction of your $45,000 commitment to lock in your equity allocation and board seat at
        launch, provided you sign a legally binding pledge to pay the remaining balance within <strong>6 calendar months</strong>.
      </>
    ),
  },
  {
    q: 'How do I get my money back?',
    a: (
      <>
        Two paths. First, the <strong>Guaranteed Corporate Buy-Back Provision</strong>: starting Q4 2028, ChatRestore allocates 10%
        of monthly net cash flows into a redemption fund. If you want out, the company buys back your shares at an independent,
        third-party audited fair market valuation. Second, standard preferred-equity dividend distributions from Q2 2027 as we hit
        profitability, plus optional strategic acquisition within 3–5 years.
      </>
    ),
  },
  {
    q: 'What could my $45,000 be worth?',
    a: (
      <>
        At Y1 ARR of $1.22M and a conservative 4× SaaS multiple, the company is valued at $4.88M — your 4.5% is worth ~$219,600
        (<strong>4.8× appreciation</strong>). At Y2 ARR of $4.49M, the company is $17.9M — your 4.5% is ~$806,400
        (<strong>17.9× appreciation</strong>). These are stress-tested numbers using a conservative 1.7% conversion rate.
      </>
    ),
  },
  {
    q: 'How can you promise 82% gross margin?',
    a: (
      <>
        Live Together AI pricing: input $0.01 / 1K tokens, output $0.05 / 1K tokens. A heavy 2,000-in / 500-out session costs
        <strong> $0.049</strong>. Even a distressed user sending 200 messages a month costs us $9.80 in compute against a {PLAN_PRICE.STANDER}
        subscription. The math holds structurally, not just on paper.
      </>
    ),
  },
  {
    q: 'Can supporters vote to change the faith-based mission?',
    a: (
      <>
        No. That is the <strong>Capital ≠ Control</strong> rule. The 5-seat board holds 3 founder-aligned seats (Founder, Co-Founder,
        MyVow entity) and 2 supporter seats. Supporters get a permanent voice on financial oversight, growth strategy, and future
        rounds — plus <strong>Protective Provisions</strong> in the term sheet giving them veto over sale, dilution, and preferred-share
        changes — but they cannot outvote the theological framework.
      </>
    ),
  },
  {
    q: 'When does it launch?',
    a: (
      <>
        Official public launch: <strong>October 1, 2026</strong>. Founding supporter capital is used to fund the final development
        push, curate pastoral counselling data, scale infrastructure, and prime the go-to-market channel through churches.
      </>
    ),
  },
  {
    q: 'How does MyVow fit in?',
    a: (
      <>
        MyVow (Restoring homes, one vow at a time) is the parent ministry entity and holds one permanent board seat. MyVow drives
        acquisition through its existing church-network, marriage-ministry, and content-creator relationships — that is the engine
        behind the projected 300K downloads in Year 1.
      </>
    ),
  },
  {
    q: 'What if free-to-paid conversion is lower than you hope?',
    a: (
      <>
        Our headline model uses a 5% conversion (standard for high-stakes niche apps). We have <strong>stress-tested at 1.7%</strong>
        — well below industry benchmarks — and the model still yields $1.22M Y1 ARR and $4.49M Y2 ARR because MyVow drives raw
        download volume so aggressively. Serverless hosting means low conversion just stretches the timeline; it never threatens
        survival.
      </>
    ),
  },
  {
    q: 'How can counsellors and churches use it directly?',
    a: (
      <>
        Counsellors get an always-on layer that holds their clients between sessions — no more Sunday-night crisis calls that could
        have waited. Churches get a white-labelable option (roadmap) their marriage ministries can hand to members with full
        theological confidence. Both categories will have dedicated dashboards post-launch.
      </>
    ),
  },
]

export function MyVowAIFAQ() {
  const [open, setOpen] = useState<number | null>(0)

  return (
    <div className="max-w-3xl mx-auto space-y-3">
      {items.map((item, idx) => {
        const isOpen = open === idx
        return (
          <div
            key={item.q}
            className="rounded-2xl border border-mv-plum/10 bg-white shadow-sm overflow-hidden"
          >
            <button
              onClick={() => setOpen(isOpen ? null : idx)}
              className="w-full flex items-start justify-between gap-4 text-left px-5 sm:px-6 py-4 sm:py-5 min-h-[56px] hover:bg-mv-mist-soft/60 transition"
              aria-expanded={isOpen}
            >
              <span className="font-serif text-base sm:text-lg text-mv-plum leading-snug">{item.q}</span>
              <ChevronDown
                className={
                  'w-5 h-5 flex-shrink-0 mt-1 text-mv-rose transition-transform ' +
                  (isOpen ? 'rotate-180' : '')
                }
              />
            </button>
            {isOpen && (
              <div className="px-5 sm:px-6 pb-5 sm:pb-6 text-sm sm:text-base text-mv-ink/80 leading-relaxed">
                {item.a}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
