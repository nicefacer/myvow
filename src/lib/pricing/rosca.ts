import crypto from 'crypto'

/**
 * Auto-renewal disclosure and consent evidence.
 *
 * A recurring retainer makes MyVow a negative-option seller under the
 * Restore Online Shoppers' Confidence Act. That imposes three obligations
 * this module serves: disclose the material terms clearly BEFORE billing
 * information is collected, obtain express informed consent separate from any
 * other agreement, and be able to prove both afterwards.
 *
 * The terms are snapshotted as text onto the subscriber's own row rather than
 * referenced from a versioned table, because the obligation is to prove what
 * THIS customer saw.
 */

export function hashTerms(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
 * The disclosure a client reads before the payment field appears.
 *
 * Every sentence here is load-bearing: price, frequency, that renewal is
 * automatic, how to stop it, and when stopping takes effect.
 */
export function buildRetainerTerms(input: {
  counselorName: string
  monthlyPriceCents: number
  currency: string
}): string {
  const amount = `${input.currency} ${(input.monthlyPriceCents / 100).toFixed(2)}`
  return [
    `You are starting a monthly arrangement with ${input.counselorName}.`,
    '',
    `You will be charged ${amount} today and then ${amount} automatically every month,`,
    'on the same date, until you cancel. There is no minimum term.',
    '',
    'You can cancel at any time from your account, in one step, without contacting',
    'anyone. Cancelling stops all future charges. It takes effect at the end of the',
    'period you have already paid for, so you keep the time you have bought.',
    '',
    'If something goes wrong in a given month, you can raise it with us at any point',
    'during that month, before the payment reaches your counselor.',
  ].join('\n')
}

export type ConsentRejectionReason = 'NO_TERMS_SNAPSHOT' | 'HASH_MISMATCH' | 'NOT_ACKNOWLEDGED'

export function validateAutoRenewalConsent(input: {
  termsText: string
  termsHash: string
  acknowledged: boolean
}): { status: 'OK' } | { status: 'REJECTED'; reason: ConsentRejectionReason } {
  if (!input.termsText.trim()) {
    return { status: 'REJECTED', reason: 'NO_TERMS_SNAPSHOT' }
  }
  if (hashTerms(input.termsText) !== input.termsHash) {
    return { status: 'REJECTED', reason: 'HASH_MISMATCH' }
  }
  if (!input.acknowledged) {
    return { status: 'REJECTED', reason: 'NOT_ACKNOWLEDGED' }
  }
  return { status: 'OK' }
}

/**
 * The auto-renewal disclosure for an annual training subscription.
 *
 * Same obligations as a retainer: material terms before the payment field,
 * consent to renewal specifically, and cancellation as easy as signing up.
 */
export function buildTrainingTerms(input: { annualPriceCents: number; currency: string }): string {
  const amount = `${input.currency} ${(input.annualPriceCents / 100).toFixed(2)}`
  return [
    'You are subscribing to MyVow professional training.',
    '',
    `You will be charged ${amount} today and then ${amount} automatically every year,`,
    'on the same date, until you cancel. There is no minimum term.',
    '',
    'You can cancel at any time from your dashboard, in one step, without contacting',
    'anyone. Cancelling stops all future charges. It takes effect at the end of the',
    'year you have already paid for, so you keep the access you have bought.',
    '',
    'Training you have already completed stays on your record permanently, whether or',
    'not you remain subscribed.',
  ].join('\n')
}
