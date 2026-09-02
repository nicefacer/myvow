/**
 * The copyright gate for sermon upload.
 *
 * The uploader sees one checkbox. What is stored is the full evidentiary
 * record: the exact wording shown, its hash, the version, and who ticked it,
 * when, and from where.
 *
 * Why the hash: without it, "they agreed to our terms" is unprovable once the
 * wording changes. With it, MyVow can show precisely what a named person
 * accepted on a named date. That is the difference between an assertion and
 * evidence, and it costs the uploader nothing -- it is still one click.
 *
 * The indemnity matters more here than in a typical terms acceptance. The DMCA
 * safe harbour at 17 U.S.C. 512(c) covers storage at the direction of a user;
 * this feature also transcribes, chunks and embeds, which a rights holder may
 * well argue is MyVow's own reproduction and outside the harbour entirely. The
 * contract is the protection the statute may not provide.
 *
 * WORDING IS A PLACEHOLDER PENDING LEGAL REVIEW. When counsel supplies final
 * text, bump SERMON_TERMS_VERSION: existing rows keep the wording they were
 * agreed against, which is the whole reason the version and text are stored
 * per row rather than looked up.
 */
import { hashTerms } from '@/lib/pricing/rosca'

export const SERMON_TERMS_VERSION = 1

export function buildSermonAttestationTerms(input: { churchName: string }): string {
  return [
    `${input.churchName} confirms that it holds, or has permission from the`,
    'rights holder for, every sermon it uploads to MyVow, including any guest',
    'preaching, music, or third-party material contained in the recording.',
    '',
    "MyVow uses this material only to serve this church's own members. It is",
    'transcribed, indexed, and quoted back with attribution. It is never shared',
    "with another church, pooled with other churches' material, sold, or used",
    'to train a model.',
    '',
    'MyVow will remove any sermon promptly on request from the church or from a',
    'rights holder, and will delete the transcript, the search index and the',
    'stored recording, not merely hide them from view.',
    '',
    `${input.churchName} will indemnify MyVow against any third-party claim`,
    'arising from material it uploaded without the necessary rights.',
  ].join('\n')
}

export type AttestationResult = { status: 'ACCEPTED' } | { status: 'REJECTED'; reason: string }

export function validateSermonAttestation(input: {
  termsText: string
  termsHash: string
  acknowledged: boolean
}): AttestationResult {
  if (!input.acknowledged) {
    return { status: 'REJECTED', reason: 'The rights confirmation was not ticked.' }
  }
  // The client must return the same text it displayed. Otherwise the stored
  // record would be whatever the client chose to send, which is worthless.
  if (hashTerms(input.termsText) !== input.termsHash) {
    return {
      status: 'REJECTED',
      reason: 'The submitted terms do not match the terms that were displayed.',
    }
  }
  return { status: 'ACCEPTED' }
}
