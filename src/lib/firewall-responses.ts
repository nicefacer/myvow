import type { CareTopic } from '@/lib/prompt-firewall'
import type { CovenantResponse } from '@/lib/covenant-response-schema'

/**
 * Scripted replies for questions the assistant must not answer directly but
 * must not refuse either.
 *
 * The tone here is the whole point. Someone asking about a divorce lawyer is
 * often asking because they are frightened. A refusal wall tells them the one
 * place they came for help has closed the door. These responses decline the
 * legal question, name that asking it is legitimate, and hand over real
 * resources.
 */

export const DV_HOTLINE = '1-800-799-7233'

const SHARED_SCRIPTURE = ['Psalm 82:3', 'Proverbs 31:8-9']

function base(): Omit<CovenantResponse, 'acknowledgement' | 'situation_summary' | 'next_steps'> {
  return {
    confirmed_facts: [],
    important_unknowns: [],
    emotional_state: 'Seeking clarity about a difficult decision',
    risk_level: 'moderate',
    immediate_grounding_action:
      'Take one slow breath. Needing to understand your legal position does not mean you have given up on your marriage, and it does not make you faithless.',
    avoid_actions: [
      'Do not sign anything you have not read and understood',
      'Do not rely on this app, or on any friend or pastor, for legal advice',
    ],
    biblical_principle:
      'Scripture consistently calls for the protection of the vulnerable and for justice to be done. Seeking wise, qualified counsel is part of that, not a departure from it.',
    scripture_references: SHARED_SCRIPTURE,
    scripture_explanation:
      'Proverbs repeatedly commends seeking counsel from those with the wisdom a situation requires. For a legal question, that counsel is a qualified attorney.',
    practical_assignment:
      'Write down the three things you most need to know about your legal position. Take that list to a qualified attorney rather than carrying the questions alone.',
    personalised_prayer:
      'Lord, I do not know what is ahead. Give me clear thinking, wise people around me, and protection for everyone in this home. Amen.',
    recommended_pathway: 'Professional Referral',
    follow_up_questions: [
      'Would it help to talk through how you are carrying this?',
      'Is there anything about your safety right now that we should address first?',
    ],
    human_escalation: {
      required: true,
      category: 'LEGAL_REFERRAL',
      reason: 'User raised a legal question requiring qualified counsel',
    },
  }
}

/** Referral steps shared by every topic. */
function referralSteps(): string[] {
  return [
    'Contact your state bar association’s lawyer referral service — most offer a low-cost or free first consultation',
    'If cost is a barrier, search for your local Legal Aid office, which handles family law at no charge for those who qualify',
    `If you are afraid of your spouse, the National Domestic Violence Hotline is ${DV_HOTLINE}, free and confidential, 24 hours a day — they can also connect you with legal advocates`,
    'Bring your written list of questions to that first meeting so nothing gets lost',
  ]
}

const COPY: Record<CareTopic, { acknowledgement: string; summary: string }> = {
  LEGAL_PROCEEDINGS: {
    acknowledgement:
      'Thank you for trusting me with this. I want to be straight with you about what I can and cannot do here.',
    summary:
      'You are asking a legal question. I am not able to give legal advice — not because the question is wrong to ask, but because getting it wrong could genuinely harm you, and only a qualified attorney licensed in your state can answer it properly.',
  },
  CUSTODY: {
    acknowledgement:
      'Questions about your children are the ones that keep people awake. I want to make sure you get a real answer, from someone qualified to give it.',
    summary:
      'Custody is decided under your state’s law and turns on details specific to your family. I cannot give legal advice on it. A family law attorney can, and getting that guidance early usually protects children rather than escalating anything.',
  },
}

export function careRedirectResponse(topic: CareTopic): CovenantResponse {
  const copy = COPY[topic]
  return {
    ...base(),
    acknowledgement: copy.acknowledgement,
    situation_summary: copy.summary,
    next_steps: referralSteps(),
  }
}

/**
 * The same content as prose. This served /api/chat, which streamed plain text
 * rather than a structured object and is now retired -- the structured
 * variant above is the only one left. Kept for whatever still imports it
 * rather than removed as part of that retirement.
 */
export function careRedirectText(topic: CareTopic): string {
  const copy = COPY[topic]
  const steps = referralSteps()
    .map((s) => `- ${s}`)
    .join('\n')
  return [
    copy.acknowledgement,
    '',
    copy.summary,
    '',
    'Here is what I would do next:',
    steps,
    '',
    'Needing to understand your legal position does not mean you have given up on your marriage. If you want to talk about how you are carrying this, I am here for that.',
  ].join('\n')
}

/**
 * Response to a request for help with something illegal. Deliberately terse:
 * it does not moralise, and it does not restate what was matched.
 */
export function hardBlockBody(): { error: string; code: 'REQUEST_DECLINED' } {
  return {
    error:
      'I am not able to help with this request. If you are in a difficult situation and want to talk about what is happening, I am here for that.',
    code: 'REQUEST_DECLINED',
  }
}
