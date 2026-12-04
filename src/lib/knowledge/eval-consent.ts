/**
 * A member's consent to their questions being kept, and the capture itself.
 *
 * Why real questions at all: the acceptance bar needs a set of questions with
 * known-good passages, and a set authored by whoever built the retrieval
 * measures how well retrieval finds passages that person chose -- a number
 * that only goes up. Members ask real questions every turn, and judging is far
 * cheaper than authoring, so the questions come from them and the judgements
 * come from their library's leaders.
 *
 * What is being asked for here is not small. A member's question to a marriage
 * counselling assistant is among the most private things they will type, and
 * the ask is that a leader of their own congregation may read it. So:
 *
 *   * It is opt-in. No consent, no capture, and the default is no consent.
 *   * The consent is evidence, not a flag: the exact wording, its hash and the
 *     moment, so "they agreed" survives the wording changing.
 *   * Withdrawal purges what was already captured. Consent that cannot be
 *     taken back is not consent, and this is the same rule document rights
 *     grants follow.
 *   * A crisis turn is never captured, and not because this file checks for
 *     one: the chat route returns before retrieval when the safety guard
 *     refuses, so the capture call is not reached at all. The risk grade is
 *     checked here as well, for the turn the guard allowed and the model then
 *     graded as urgent.
 */
import { prisma } from '@/lib/prisma'
import { COMPANY } from '@/lib/company'
import { hashTerms } from '@/lib/pricing/rosca'

export const EVAL_CONSENT_VERSION = 1

/** Risk grades whose turns are never kept, whatever the member consented to. */
const WITHHELD_RISK = new Set(['high', 'urgent', 'HIGH', 'URGENT'])

/**
 * What a member reads before agreeing.
 *
 * Says who sees the question, in plain words, because "help us improve" would
 * not convey that a named person in their own congregation may read it. A
 * consent whose subject did not understand what they were agreeing to is not
 * worth the row it is stored in.
 */
export function buildEvalConsentTerms(): string {
  const company = COMPANY.legalName
  return [
    'Keeping your questions to improve answers',
    '',
    'If you agree, the questions you ask may be kept so that a leader of your',
    'own church, institution or library can mark which of its teaching actually',
    'answers them. That is how answers get better at finding the right passage.',
    '',
    'What this means in practice:',
    '- A leader of YOUR library may read the words of your question. Nobody',
    '  outside your library ever sees it.',
    '- Your name, your email and your account are not shown with it. The',
    `  question is stored against a token that does not identify you, and`,
    `  ${company} does not show a leader who asked.`,
    '- Your answers, your assessment, your prayers and anything you were told',
    '  are never kept here. Only the question you typed.',
    '- A conversation involving danger, abuse or a crisis is never kept, and',
    '  agreeing does not change that.',
    '',
    'You can change your mind at any time. When you withdraw, every question',
    'already kept is deleted, not merely hidden.',
    '',
    'Saying no changes nothing about the help you get.',
  ].join('\n')
}

export interface EvalConsentState {
  consented: boolean
  consentedAt: Date | null
  withdrawnAt: Date | null
  /** True when the wording has changed since they agreed. */
  stale: boolean
}

/** Whether this member's questions may be kept right now. */
export async function evalConsentFor(subjectId: string): Promise<EvalConsentState> {
  const row = await prisma.evalConsent.findUnique({
    where: { subjectId },
    select: { termsSha256: true, consentedAt: true, withdrawnAt: true },
  })
  if (!row) return { consented: false, consentedAt: null, withdrawnAt: null, stale: false }

  // Re-consent is required when the wording changes. Treating an old consent
  // as covering new terms is how a consent record stops being evidence of
  // anything: the member agreed to something else.
  const stale = row.termsSha256 !== hashTerms(buildEvalConsentTerms())
  return {
    consented: !row.withdrawnAt && !stale,
    consentedAt: row.consentedAt,
    withdrawnAt: row.withdrawnAt,
    stale,
  }
}

/**
 * Records a member's agreement to the exact wording they were shown.
 *
 * The client sends back the text it displayed and its hash, and both are
 * checked, for the reason validateRightsAcceptance gives: otherwise the stored
 * record is whatever the client chose to send, which is worthless as evidence.
 */
export async function grantEvalConsent(input: {
  subjectId: string
  termsText: string
  termsSha256: string
  acknowledged: boolean
}): Promise<{ status: 'ACCEPTED' } | { status: 'REJECTED'; reason: string }> {
  if (!input.acknowledged) {
    return { status: 'REJECTED', reason: 'The box was not ticked.' }
  }
  if (hashTerms(input.termsText) !== input.termsSha256) {
    return { status: 'REJECTED', reason: 'The submitted terms do not match the terms displayed.' }
  }
  if (input.termsText !== buildEvalConsentTerms()) {
    return { status: 'REJECTED', reason: 'The terms displayed are no longer the current terms.' }
  }

  await prisma.evalConsent.upsert({
    where: { subjectId: input.subjectId },
    create: {
      subjectId: input.subjectId,
      termsText: input.termsText,
      termsSha256: input.termsSha256,
      consentedAt: new Date(),
    },
    // A fresh agreement clears an earlier withdrawal: the member has changed
    // their mind back, and leaving withdrawnAt set would record a consent that
    // does not permit anything.
    update: {
      termsText: input.termsText,
      termsSha256: input.termsSha256,
      consentedAt: new Date(),
      withdrawnAt: null,
    },
  })
  return { status: 'ACCEPTED' }
}

/**
 * Withdraws consent and deletes every question already captured.
 *
 * The delete is the point, not a courtesy. Judgements against those questions
 * go with them by cascade, which does mean a leader's work is lost -- and that
 * is the right trade: the alternative is keeping a member's private question
 * because somebody had done something useful with it.
 */
export async function withdrawEvalConsent(
  subjectId: string
): Promise<{ questionsDeleted: number }> {
  const [, deleted] = await prisma.$transaction([
    prisma.evalConsent.updateMany({
      where: { subjectId, withdrawnAt: null },
      data: { withdrawnAt: new Date() },
    }),
    prisma.evalQuestion.deleteMany({ where: { subjectId } }),
  ])
  return { questionsDeleted: deleted.count }
}

/**
 * Keeps one question, if everything about this turn permits it.
 *
 * Returns what it decided rather than nothing, so the decision is testable:
 * "it did not capture" and "it captured and the row vanished" are different
 * failures and a void return cannot tell them apart.
 *
 * Never throws. A failure to keep a question for evaluation must not fail a
 * member's turn -- they asked for help, not to contribute to a dataset.
 */
export type CaptureOutcome =
  | 'captured'
  | 'no_consent'
  | 'withheld_risk'
  | 'blank_question'
  | 'failed'

export async function captureEvalQuestion(input: {
  ownerId: string
  subjectId: string | null
  questionText: string
  /** The final risk grade for the turn, as the answer reported it. */
  riskLevel?: string | null
  /** True when the turn asked for a human. */
  escalated?: boolean
}): Promise<CaptureOutcome> {
  try {
    if (!input.subjectId) return 'no_consent'
    if (!input.questionText.trim()) return 'blank_question'

    // A turn the model graded urgent, or that asked for a person, is not
    // evaluation material however relevant its passages were.
    if (input.escalated) return 'withheld_risk'
    if (input.riskLevel && WITHHELD_RISK.has(input.riskLevel)) return 'withheld_risk'

    const consent = await evalConsentFor(input.subjectId)
    if (!consent.consented) return 'no_consent'

    await prisma.evalQuestion.create({
      data: {
        ownerId: input.ownerId,
        subjectId: input.subjectId,
        questionText: input.questionText.trim(),
      },
    })
    return 'captured'
  } catch (err) {
    console.error('[eval] could not keep the question; the turn is unaffected', err)
    return 'failed'
  }
}
