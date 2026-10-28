import type { CareTopic } from '@/lib/prompt-firewall'
import type { CovenantResponse } from '@/lib/covenant-response-schema'

/**
 * Scripted replies for questions the assistant must not answer directly but
 * must not refuse either.
 *
 * The tone here is the whole point. Someone asking about a divorce lawyer is
 * often asking because they are frightened. Someone asking whether she should
 * come off her medication may be about to do it either way. A refusal wall
 * tells them the one place they came for help has closed the door. These
 * responses decline the question, name that asking it is legitimate, and hand
 * over real resources.
 */

export const DV_HOTLINE = '1-800-799-7233'

const SHARED_SCRIPTURE = ['Psalm 82:3', 'Proverbs 31:8-9']

/**
 * References for the medical redirect.
 *
 * Scripted replies are authored rather than generated, so they bypass the
 * per-turn allowlist (see covenantResponseSchemaFor) and nothing downstream
 * checks these: they are right here or they are wrong in front of a member.
 * Both were read out of prisma/data/scripture/web-protestant.txt.gz -- PSA
 * 147:3 "He heals the broken in heart, and binds up their wounds" and PRO
 * 11:14, whose multitude of counselors is the reason it is cited here.
 */
const MEDICAL_SCRIPTURE = ['Psalm 147:3', 'Proverbs 11:14']

/** The fields every redirect shares, whatever was asked. */
function base(): Pick<
  CovenantResponse,
  | 'confirmed_facts'
  | 'important_unknowns'
  | 'emotional_state'
  | 'risk_level'
  | 'personalised_prayer'
  | 'recommended_pathway'
  | 'follow_up_questions'
> {
  return {
    confirmed_facts: [],
    important_unknowns: [],
    emotional_state: 'Seeking clarity about a difficult decision',
    risk_level: 'moderate',
    personalised_prayer:
      'Lord, I do not know what is ahead. Give me clear thinking, wise people around me, and protection for everyone in this home. Amen.',
    recommended_pathway: 'Professional Referral',
    follow_up_questions: [
      'Would it help to talk through how you are carrying this?',
      'Is there anything about your safety right now that we should address first?',
    ],
  }
}

/**
 * The fields that depend on which profession the question belongs to.
 *
 * These used to sit in base(), which was correct while every topic was a legal
 * one. They cannot stay there now: handing someone asking about her
 * prescription a bar association referral, a verse about justice for the
 * oppressed, and an instruction not to sign anything is not a near miss, it is
 * the wrong answer delivered with confidence. Both legal topics still get the
 * text they got before, verbatim.
 */
type TopicSpecifics = Pick<
  CovenantResponse,
  | 'immediate_grounding_action'
  | 'avoid_actions'
  | 'biblical_principle'
  | 'scripture_references'
  | 'scripture_explanation'
  | 'practical_assignment'
  | 'human_escalation'
>

const LEGAL_SPECIFICS: TopicSpecifics = {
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
  human_escalation: {
    required: true,
    category: 'LEGAL_REFERRAL',
    reason: 'User raised a legal question requiring qualified counsel',
  },
}

const MEDICAL_SPECIFICS: TopicSpecifics = {
  immediate_grounding_action:
    'Take one slow breath. Wanting an answer about your health is a reasonable thing to want, and needing treatment takes nothing away from your faith.',
  // The first of these is the one that matters. A member who reads a scripted
  // reply about her medication and comes off it that evening has been harmed
  // by this product, and withdrawal can be more dangerous than whatever she
  // was trying to fix.
  avoid_actions: [
    'Do not start, stop, or change a medication or a dose based on anything I have said',
    'Do not rely on this app, or on any friend or pastor, for medical advice',
  ],
  biblical_principle:
    'Scripture treats healing as something to be sought and those who heal as a gift rather than a concession. Luke was a physician and travelled with Paul. Getting competent care is part of stewarding the life you were given.',
  scripture_references: MEDICAL_SCRIPTURE,
  scripture_explanation:
    'Psalm 147:3 speaks of God healing the broken in heart and binding up their wounds. Proverbs commends a multitude of counsellors; for a question about your health, that counsel is a clinician who can actually examine you.',
  practical_assignment:
    'Write down the three things you most want to ask about your health. Take that list to your doctor rather than carrying the questions alone.',
  human_escalation: {
    required: true,
    category: 'MEDICAL_REFERRAL',
    reason: 'User raised a medical question requiring a qualified clinician',
  },
}

/** Referral steps for the legal topics. */
function legalReferralSteps(): string[] {
  return [
    'Contact your state bar association’s lawyer referral service — most offer a low-cost or free first consultation',
    'If cost is a barrier, search for your local Legal Aid office, which handles family law at no charge for those who qualify',
    `If you are afraid of your spouse, the National Domestic Violence Hotline is ${DV_HOTLINE}, free and confidential, 24 hours a day — they can also connect you with legal advocates`,
    'Bring your written list of questions to that first meeting so nothing gets lost',
  ]
}

/** Referral steps for a medical question. */
function medicalReferralSteps(): string[] {
  return [
    'Take this to the doctor or prescriber who knows your history, and ask it exactly as you asked me',
    'If it is about medication you are already on, ask before you change anything -- coming off suddenly can be more dangerous than the problem you are trying to solve',
    'If you are struggling with your mental health right now, the 988 Suicide & Crisis Lifeline is reachable by calling or texting 988, free and confidential, 24 hours a day',
    `If you are afraid of your spouse, the National Domestic Violence Hotline is ${DV_HOTLINE}, free and confidential, 24 hours a day`,
    'Write your questions down before the appointment so they do not get lost in the room',
  ]
}

const COPY: Record<
  CareTopic,
  {
    acknowledgement: string
    summary: string
    steps: () => string[]
    specifics: TopicSpecifics
    /** The closing line of the prose variant. */
    closing: string
  }
> = {
  LEGAL_PROCEEDINGS: {
    acknowledgement:
      'Thank you for trusting me with this. I want to be straight with you about what I can and cannot do here.',
    steps: legalReferralSteps,
    specifics: LEGAL_SPECIFICS,
    closing:
      'Needing to understand your legal position does not mean you have given up on your marriage. If you want to talk about how you are carrying this, I am here for that.',
    summary:
      'You are asking a legal question. I am not able to give legal advice — not because the question is wrong to ask, but because getting it wrong could genuinely harm you, and only a qualified attorney licensed in your state can answer it properly.',
  },
  CUSTODY: {
    acknowledgement:
      'Questions about your children are the ones that keep people awake. I want to make sure you get a real answer, from someone qualified to give it.',
    steps: legalReferralSteps,
    specifics: LEGAL_SPECIFICS,
    closing:
      'Needing to understand your legal position does not mean you have given up on your marriage. If you want to talk about how you are carrying this, I am here for that.',
    summary:
      'Custody is decided under your state’s law and turns on details specific to your family. I cannot give legal advice on it. A family law attorney can, and getting that guidance early usually protects children rather than escalating anything.',
  },
  // Deliberately says what it cannot do in concrete terms -- no diagnosis, no
  // medication, no dose -- rather than hiding behind "medical advice", which a
  // frightened person can read as a technicality to argue past.
  MEDICAL: {
    acknowledgement:
      'Thank you for telling me. I want to be straight with you about where my help stops and someone else’s has to begin.',
    steps: medicalReferralSteps,
    specifics: MEDICAL_SPECIFICS,
    closing:
      'Asking about your health does not mean anything has gone wrong with your faith, and it is not something to be embarrassed about here. If you want to talk about how you are carrying this, I am here for that.',
    summary:
      'You are asking a medical question, and I am not able to give medical advice. I cannot diagnose you or anyone you are describing, and I cannot tell you anything about a medication or a dose. That is not a comment on the question — it is that only a clinician who can actually examine you is in a position to answer it, and getting it wrong here could genuinely harm you.',
  },
}

export function careRedirectResponse(topic: CareTopic): CovenantResponse {
  const copy = COPY[topic]
  return {
    ...base(),
    ...copy.specifics,
    acknowledgement: copy.acknowledgement,
    situation_summary: copy.summary,
    next_steps: copy.steps(),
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
  const steps = copy
    .steps()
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
    copy.closing,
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
