/**
 * The counsellor marketplace: what being listed is worth, and the vetting
 * questionnaire that decides who gets listed.
 *
 * The benefits copy and the form both read from here so the promise made on
 * /coach/meet-your-coach and the commitment made on /coach/apply cannot drift
 * apart — particularly the take-rate, which a counsellor formally accepts.
 */

import {
  BadgeCheck,
  BookOpenText,
  CalendarCheck,
  Landmark,
  LineChart,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react'
import { settleProcessorFee, splitFee } from '@/lib/escrow/money'

/* ===========================================================================
   Commercial terms
   =========================================================================== */

/**
 * Platform take-rate, as a percentage of each client payment.
 *
 * The counsellor is paid the client's payment less this take AND less the
 * payment processor's actual transaction fee for that payment; both come out
 * of the counsellor's side. The ledger settles it that way at release
 * (`src/lib/escrow/ledger.ts`, `settleProcessorFee` in `money.ts`). It applies
 * the same way to monthly retainers and to per-session engagements.
 *
 * Applications store the rate on screen (`acceptedTakeRate`) and the version
 * of these terms (`acceptedFeeTermsVersion`, with `acceptedFeeTermsAt`) when
 * they accepted, so a later change to either can tell who agreed to what.
 */
export const PLATFORM_TAKE_RATE = 17

export const TAKE_RATE_LABEL = `${PLATFORM_TAKE_RATE}%`

/**
 * The version of the fee terms stated below. Change it whenever the wording
 * or the formula changes: applications record the version they accepted, and
 * the apply route refuses a submission made against a different version.
 */
export const FEE_TERMS_VERSION = '2026-09-16.take-17-plus-processor-fee'

/** Integer cents as dollars, without a float ever touching the amount. */
function dollars(cents: number): string {
  return `$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

/**
 * The worked example in the terms, computed with the ledger's own arithmetic
 * so the words a counsellor accepts cannot disagree with what they are paid.
 *
 * The processor fee is Stripe's standard US card rate, 2.9% + 30 cents,
 * which is exactly 320 cents on a $100.00 charge. It is an example only: the
 * real fee is read from the processor for each payment.
 */
const EXAMPLE_GROSS_CENTS = 10_000
const EXAMPLE_PROCESSOR_FEE_CENTS = Math.floor((EXAMPLE_GROSS_CENTS * 290) / 10_000) + 30
const exampleTake = splitFee(EXAMPLE_GROSS_CENTS, PLATFORM_TAKE_RATE * 100)
const exampleSettled = settleProcessorFee({
  counselorRetainedCents: exampleTake.counselorPayoutCents,
  processorFeeCents: EXAMPLE_PROCESSOR_FEE_CENTS,
  refundBps: 0,
})

export const FEE_EXAMPLE = {
  grossCents: EXAMPLE_GROSS_CENTS,
  platformTakeCents: exampleTake.platformTakeCents,
  processorFeeCents: exampleSettled.counselorProcessorFeeCents,
  counselorPayoutCents: exampleSettled.counselorPayoutCents,
} as const

/** The short form, for cards that show the rate large beside it. */
export const TAKE_RATE_SHORT_TERMS = "platform fee, plus the payment processor's actual transaction fee"

export const TAKE_RATE_TERMS =
  `A ${TAKE_RATE_LABEL} platform fee is deducted from each client payment, and the payment ` +
  `processor's actual transaction fee for that payment is deducted as well. Both come out of ` +
  `your payout, which is released on successful confirmation of completed client milestones. ` +
  `Example: on a ${dollars(FEE_EXAMPLE.grossCents)} session the platform fee is ` +
  `${dollars(FEE_EXAMPLE.platformTakeCents)}; at Stripe's standard US card rate of 2.9% + 30 ` +
  `cents the processor fee is ${dollars(FEE_EXAMPLE.processorFeeCents)}, and you receive ` +
  `${dollars(FEE_EXAMPLE.counselorPayoutCents)}. ` +
  `The processor fee is whatever the processor actually charged for that payment. It varies ` +
  `with the card, the country, the currency and the processor, so it is not fixed in advance; ` +
  `it is recorded against each payment before you are paid. ` +
  `If a client is partly refunded, you bear the processor fee only on the part of the payment ` +
  `you keep, and on a full refund you bear none of it. Your payout is never less than zero: if ` +
  `a processor fee would exceed your share, the platform pays the difference. ` +
  `These terms apply identically whether you bill monthly or per engagement.`

/* ===========================================================================
   Why a clinician would want to be listed
   =========================================================================== */

/**
 * Whether the platform does this today.
 *
 * `planned` entries are still shown, and still say what we intend to build,
 * but they are marked in both places they render so a counsellor deciding
 * whether to list can tell the difference. Every one of them was written as
 * present tense before this flag existed, which is how a recruitment page ends
 * up promising encrypted video to a clinician on a platform that has no video.
 */
export type BenefitStatus = 'available' | 'planned'

export interface MarketplaceBenefit {
  icon: typeof BadgeCheck
  title: string
  body: string
  status: BenefitStatus
}

export const MARKETPLACE_BENEFITS: MarketplaceBenefit[] = [
  {
    icon: Users,
    title: 'Referrals that arrive oriented',
    body: 'Couples reach your profile after working through ChatRestore, so they arrive past the stage of wondering whether they need help. The AI escalates to the marketplace when a couple asks for a person or reaches deadlock; it does not produce a clinical assessment, and nothing it writes is a substitute for your own intake.',
    status: 'available',
  },
  {
    icon: BadgeCheck,
    // The earlier claim -- "we verify before we publish" -- was false: nothing
    // checked anything. It is now true for the part that can be checked
    // programmatically. For a licensed clinical therapist we verify the NPI
    // against NPPES, the national provider registry (src/lib/verification/npi.ts
    // + clinical.ts), and confirm the surname and licensed state match before
    // an admin lists the profile. What that does NOT establish -- current board
    // standing -- is stated, not implied, because NPPES holds a licence number,
    // not its live status.
    title: 'A credential we actually check',
    body: 'For a licensed clinical therapist, we verify the NPI you give against the national provider registry and confirm the name and licensed state match before your profile is listed. That confirms the registration, not live board standing, which a MyVow administrator checks by hand -- so the badge a couple sees rests on a real registry match, not on your own say-so.',
    status: 'available',
  },
  {
    icon: ShieldCheck,
    // Was: 'Encrypted video and chat, session records held to a clinical
    // standard, and a safety pipeline that escalates danger before it reaches
    // your inbox unannounced.' There is no video anywhere in the codebase. Nor
    // is there a record of YOUR sessions: CounselorSessionNote is the client's
    // summary of their own ChatRestore period, released to you, and is not a
    // place to keep your own clinical notes. The safety pipeline is real.
    title: 'A safety pipeline that reaches you first',
    body: 'Danger is screened before a message reaches your inbox unannounced: the safety layer freezes the conversation, shows crisis numbers, and routes the case for human review. Video sessions and in-platform clinical session records are not built yet -- you run sessions and keep records on your own tools for now.',
    status: 'planned',
  },
  {
    icon: Landmark,
    title: 'Escrow that pays on milestones, not on hope',
    body: `Funds are held and released as milestones are confirmed. A flat ${TAKE_RATE_LABEL} platform fee and the payment processor's actual transaction fee are both deducted from each payment, and the rest is yours. No chasing invoices, no reconciling card statements.`,
    status: 'available',
  },
  {
    icon: BookOpenText,
    title: 'A theological position you do not have to defend',
    body: 'Couples arrive knowing the framework. You spend the first session on their marriage rather than establishing that Scripture belongs in the room.',
    status: 'available',
  },
  {
    icon: CalendarCheck,
    // 'Set availability' is a free-text field on the profile, not a calendar,
    // and nothing caps intake. Rates and the fee split are real.
    title: 'Your rates, your caseload',
    body: 'You set your own fees, and the platform fee is the only deduction besides the processor. You publish the availability you are willing to offer. A real booking calendar and an intake cap are not built yet, so for now the marketplace hands you an enquiry rather than a slot.',
    status: 'planned',
  },
  {
    icon: LineChart,
    // Was: 'Profile views, enquiry-to-booking conversion, retention, and
    // outcome ratings'. None of those are tracked. The only number that exists
    // is a client's 1-5 review rating.
    title: 'Client ratings on your profile',
    body: 'Clients rate the work they received, and the rating shows on your listing. A practice dashboard -- profile views, enquiry-to-booking conversion and retention -- is on the roadmap; none of those are measured today, so nothing on the platform reports them yet.',
    status: 'planned',
  },
  {
    icon: Sparkles,
    // Both halves ship now. The note is CounselorSessionNote
    // (src/lib/counselor/session-notes.ts) and the handoff is
    // src/lib/counselor/case-handoff.ts.
    //
    // The client, not the platform, is named as the actor on the note, because
    // that is exactly how it is built: a note is drafted invisible, released
    // only by the client, and withdrawable by them at any point. A counsellor
    // who read this as "MyVow forwards me my clients' case files" would plan a
    // caseload around notes that may never arrive, so the gate is stated in the
    // benefit rather than discovered later.
    title: 'ChatRestore holds clients between sessions',
    body: 'Structured, scripture-checked guidance while you are with someone else, so a fortnightly cadence stops feeling like a fortnight of silence. Your client can release a summary of that period to you before you next meet -- their decision, never ours, and they can withdraw it again. Cases can also be handed to another approved counsellor, with the client accepting before anything moves.',
    status: 'available',
  },
]

/**
 * What a listing requires.
 *
 * Written as a gate, so each line has to be one MyVow actually applies. Two of
 * the four were not: there is no clinical panel to review a theological
 * framework, and "encrypted sessions" described video the platform does not
 * have. A standard nobody enforces is worse than no standard -- it tells a
 * couple the gate is real.
 */
export const MARKETPLACE_STANDARDS = [
  'Active licensure in your state of primary jurisdiction; for a clinical therapist, an NPI we verify against the national registry',
  'A written theological framework, read by a MyVow administrator during review',
  'A private room where a session cannot be overheard',
  'Agreement to the milestone escrow and safety-escalation protocols',
]

/* ===========================================================================
   Section A — clinical profile
   =========================================================================== */

export const PROFESSIONAL_DESIGNATIONS = [
  'LMFT — Licensed Marriage & Family Therapist',
  'LPC — Licensed Professional Counselor',
  'LCSW — Licensed Clinical Social Worker',
  'Licensed Psychologist',
  'Certified Biblical Counselor',
  'Ordained Pastoral Counselor',
] as const

export const CLINICAL_SPECIALTIES = [
  'Pre-Marital Preparation',
  'Marriage Restoration & Severe Marital Deadlock',
  'Domestic Conflict & Crisis Intervention',
  'Youth & Adolescent Behavioral Care',
  'Trauma-Informed Grief Recovery',
  'Substance Use Disorder & Addiction Recovery',
  'Military Veteran Support & Moral Injury',
] as const

/* ===========================================================================
   Section B — theological position
   =========================================================================== */

export const PROFESSIONAL_NETWORKS = [
  'American Association of Christian Counselors (AACC)',
  'Christian Association for Psychological Studies (CAPS)',
  'Association of Certified Biblical Counselors (ACBC)',
  'Focus on the Family Christian Counselors Network',
  'None of the above / Other local church ordained network',
] as const

export const THEOLOGY_PROMPT =
  'Describe your personal framework for integrating Christian scripture and systematic theology with modern psychological methodologies. How do you approach the reinterpretation of secular clinical frameworks through a distinct biblical worldview?'

export const GRIDLOCK_PROMPT =
  'In your clinical experience, how do you handle scenarios where an individual or couple encounters severe marital gridlock or secular filing considerations, while maintaining a commitment to biblical restoration parameters?'
