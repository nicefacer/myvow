/**
 * The content of the "About ChatRestore" page.
 *
 * It is rendered twice, in two different skins: the light main-site page at
 * /chatrestore, and the dark product-site page at chatrestore.<host>/about. Keeping
 * the copy here is what stops the two drifting apart.
 */
import {
  BookOpenText,
  Church,
  HeartHandshake,
  LifeBuoy,
  Lock,
  ShieldCheck,
  Siren,
  Stethoscope,
  UserRound,
  Waypoints,
} from 'lucide-react'

/* ---------------------------------------------------------------------------
   The pipeline every message travels through. Mirrors the real orchestrator in
   app/api/chatrestore/chat/route.ts — keep these in step with the implementation.
   --------------------------------------------------------------------------- */
export const PIPELINE = [
  {
    icon: ShieldCheck,
    step: '01',
    title: 'Safety classification',
    body: 'Before a single word is generated, deterministic rules — not the model — classify the message for risk. Abuse, self-harm and danger short-circuit the whole pipeline straight to a crisis response.',
  },
  {
    icon: BookOpenText,
    step: '02',
    title: 'Scripture grounding',
    body: 'The relevant biblical principle and its references are retrieved and injected into context, so the answer is anchored to the WORD rather than improvised around it.',
  },
  {
    icon: Waypoints,
    step: '03',
    title: 'Structured guidance',
    body: 'The model returns a fixed schema — never a loose paragraph. Facts, unknowns, risk level, grounding action, next steps, what to avoid, scripture, assignment and prayer.',
  },
  {
    icon: LifeBuoy,
    step: '04',
    title: 'Human escalation',
    body: 'Every response carries an escalation verdict. When a case needs a person, it is flagged for review and routed to a counsellor instead of being answered away.',
  },
]

/* Fields the model must return on every turn — the structured-response contract. */
export const RESPONSE_SHAPE = [
  { label: 'Situation summary', hint: 'What it heard, reflected back' },
  { label: 'Confirmed facts', hint: 'What is actually established' },
  { label: 'Important unknowns', hint: 'What it refuses to assume' },
  { label: 'Risk level', hint: 'low · moderate · high · urgent' },
  { label: 'Grounding action', hint: 'One thing to do right now' },
  { label: 'Next steps', hint: 'Ordered, concrete, doable' },
  { label: 'Actions to avoid', hint: 'The damage-control layer' },
  { label: 'Biblical principle', hint: 'With chapter and verse' },
  { label: 'Practical assignment', hint: 'Work between sessions' },
  { label: 'Personalised prayer', hint: 'Written for her situation' },
]

export const AUDIENCES = [
  {
    icon: UserRound,
    title: 'For the woman in crisis',
    body: 'A companion that meets her at 2am without a waiting room, a referral form, or a clinical label — and that tells her the truth she needs rather than the truth she wants.',
    points: ['Available every hour', 'Remembers her story', 'No clinical labels', 'Private by default'],
  },
  {
    icon: Stethoscope,
    title: 'For the Christian counsellor',
    // Both halves of this now ship. The between-sessions note is
    // CounselorSessionNote (src/lib/counselor/session-notes.ts) and case
    // handoff is src/lib/counselor/case-handoff.ts. The wording keeps the
    // client as the actor on the note, because that is literally how it works:
    // there is no path by which we send you a client's note without them
    // releasing it, and a counsellor who expected otherwise would be misled.
    body: 'A layer that holds clients between sessions, so a fortnightly cadence stops feeling like a fortnight of silence. Your client can release a structured summary of the period to you before you next meet, and withdraw it again at any time.',
    points: [
      '24/7 triage',
      'Client-released session notes',
      'Aligned to your framework',
      'Extends your capacity',
    ],
  },
  {
    icon: Church,
    title: 'For churches & ministries',
    body: 'Pastoral care that scales past the size of your staff, with escalation paths that keep a human in the loop exactly where a human is needed.',
    points: ['Scales pastoral care', 'Escalation built in', 'Doctrinally aligned', 'Congregation-wide access'],
  },
]

export const COMMITMENTS = [
  {
    icon: Lock,
    title: 'Private by default',
    body: 'Conversations are yours. You can export everything we hold, or delete your footprint entirely, from your own settings page.',
  },
  {
    icon: Siren,
    title: 'Safety over fluency',
    body: 'Risk detection runs on rules, not on model judgement. A fluent answer never outranks a safe one.',
  },
  {
    icon: HeartHandshake,
    title: 'A human is always reachable',
    body: 'ChatRestore is built to hand off, not to hold on. Escalation to a real counsellor is part of the design, not a fallback.',
  },
]

