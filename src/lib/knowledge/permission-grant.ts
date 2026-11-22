/**
 * The rights gate for the contributed corpus.
 *
 * A contributor sees a short form: a licence, how they are entitled to grant
 * it, seven checkboxes, and a credit line. What is stored is the full
 * evidentiary record -- the exact wording shown, its hash, its version, and
 * who granted it, by name and office, when and from where.
 *
 * Why the hash: without it, "they permitted this" is unprovable the moment the
 * wording changes. With it, MyVow can show precisely what a named elder of a
 * named congregation permitted on a named date. That is the difference between
 * an assertion and evidence, and it costs the contributor nothing.
 *
 * Why every permission defaults to false: this corpus exists to be used, which
 * is exactly why a silent grant must permit nothing. The checkbox that cannot
 * be undone is allowModelTraining -- weights do not forget, so a later
 * withdrawal cannot reach a model already trained on the material. That is
 * said beside the box, and it is why training is never implied by any other
 * permission.
 *
 * Why the grant is append-only: a change of mind is a NEW grant that
 * supersedes the old one. "What were we permitted to do with this in March"
 * has an answer, and a partial unique index in the migration holds at most one
 * live grant per resource so that "what are we permitted to do now" has
 * exactly one.
 *
 * WORDING IS A PLACEHOLDER PENDING LEGAL REVIEW. When counsel supplies final
 * text, bump GRANT_TERMS_VERSION: existing rows keep the wording they were
 * agreed against, which is the whole reason the version and the text are
 * stored per row rather than looked up.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { hashTerms } from '@/lib/pricing/rosca'
import type { LicenseKind, RightsBasis } from '@prisma/client'

export const GRANT_TERMS_VERSION = 1

/** The seven permissions, as one shape, so nothing can read five of them. */
export interface GrantPermissions {
  allowIndexing: boolean
  allowQuotation: boolean
  allowFullTextDisplay: boolean
  allowRedistribution: boolean
  allowModelTraining: boolean
  allowCommercialUse: boolean
  allowDerivatives: boolean
}

/** Every permission off. The starting point of every form and every default. */
export const NO_PERMISSIONS: GrantPermissions = {
  allowIndexing: false,
  allowQuotation: false,
  allowFullTextDisplay: false,
  allowRedistribution: false,
  allowModelTraining: false,
  allowCommercialUse: false,
  allowDerivatives: false,
}

/**
 * What the portal offers as a sensible starting point: findable and quotable
 * with attribution, and nothing else.
 *
 * Deliberately NOT a "recommended" or pre-ticked set in the UI. It is the
 * shape the copy describes as the minimum that makes contributing worth
 * anything -- material nobody can find helps nobody -- and the contributor
 * still has to tick the two boxes.
 */
export const INDEX_AND_QUOTE_ONLY: GrantPermissions = {
  ...NO_PERMISSIONS,
  allowIndexing: true,
  allowQuotation: true,
}

/** One line each, shown beside the checkbox. The copy is the consent. */
export const PERMISSION_COPY: Readonly<
  Record<keyof GrantPermissions, { label: string; detail: string }>
> = {
  allowIndexing: {
    label: 'Make it findable',
    detail:
      'Index the text so it can be found by meaning. Without this, nothing else on this list can happen.',
  },
  allowQuotation: {
    label: 'Quote passages, with credit',
    detail:
      'Quote a passage in an answer, always with the credit line below, and always with a link back to this record.',
  },
  allowFullTextDisplay: {
    label: 'Show the whole text',
    detail: 'Let a reader open the full text, not only the passage that answered their question.',
  },
  allowRedistribution: {
    label: 'Allow downloads',
    detail: 'Let a reader download or export a copy.',
  },
  allowModelTraining: {
    label: 'Use it to train the model',
    detail:
      'Include it in training data for the MyVow model. This one cannot be undone later: a model that has been trained cannot unlearn, so withdrawing the material afterwards will not remove it from a model already trained. Leave this unticked if you are unsure.',
  },
  allowCommercialUse: {
    label: 'Allow use in paid products',
    detail:
      'MyVow charges for some of what it offers. Without this, your material is used only in what is free.',
  },
  allowDerivatives: {
    label: 'Allow translations and study guides',
    detail: 'Translate, abridge or build a study guide from it, with the same credit line.',
  },
}

export interface GrantTermsInput {
  contributorName: string
  /** The denomination the material joins, named so the scope is explicit. */
  denominationName: string
  resourceTitle: string
  /** Who is credited for the work itself, which may not be the contributor. */
  authorNames: readonly string[]
  licenseKind: LicenseKind
  rightsBasis: RightsBasis
  permissions: GrantPermissions
  attributionText: string
}

const LICENSE_WORDING: Readonly<Record<LicenseKind, string>> = {
  PUBLIC_DOMAIN: 'is in the public domain',
  CC_BY: 'is licensed under Creative Commons Attribution (CC BY)',
  CC_BY_SA: 'is licensed under Creative Commons Attribution-ShareAlike (CC BY-SA)',
  CC_BY_NC: 'is licensed under Creative Commons Attribution-NonCommercial (CC BY-NC)',
  CC_BY_NC_SA:
    'is licensed under Creative Commons Attribution-NonCommercial-ShareAlike (CC BY-NC-SA)',
  PERMISSION_GRANTED:
    'remains the copyright of its owner, who grants MyVow permission to use it as set out below',
  CUSTOM: 'is covered by the separate terms recorded with this grant',
}

const BASIS_WORDING: Readonly<Record<RightsBasis, string>> = {
  OWN_WORK: 'is our own work',
  WORK_FOR_HIRE: 'was produced for us by someone we employed or commissioned',
  WRITTEN_PERMISSION: 'is used with the written permission of the rights holder',
  ESTATE_PERMISSION: "is used with the permission of the author's estate or family",
  PUBLIC_DOMAIN: 'is out of copyright',
  OPEN_LICENSE: 'was published under an open licence that allows this use',
}

/** The permissions granted, as sentences, in a fixed order. */
function permissionSentences(p: GrantPermissions): string[] {
  const lines: string[] = []
  const say = (on: boolean, yes: string) => {
    if (on) lines.push(`  YES  ${yes}`)
  }
  const deny = (on: boolean, no: string) => {
    if (!on) lines.push(`  NO   ${no}`)
  }
  const rows: [keyof GrantPermissions, string, string][] = [
    ['allowIndexing', 'Index the text so it can be found.', 'Do not index the text.'],
    ['allowQuotation', 'Quote passages in answers, with the credit line below.', 'Do not quote passages.'],
    ['allowFullTextDisplay', 'Show the full text to a reader.', 'Do not show the full text.'],
    ['allowRedistribution', 'Allow a reader to download a copy.', 'Do not allow downloads.'],
    [
      'allowModelTraining',
      'Include it in training data for the MyVow model.',
      'Do not use it to train any model.',
    ],
    ['allowCommercialUse', 'Use it in paid products as well as free ones.', 'Use it only in what is free.'],
    ['allowDerivatives', 'Translate, abridge or build study material from it.', 'Do not create derivatives.'],
  ]
  for (const [key, yes, no] of rows) {
    say(p[key], yes)
    deny(p[key], no)
  }
  return lines
}

/**
 * The exact wording the contributor is shown and that is stored with its hash.
 *
 * Deterministic: the same input must always produce the same bytes, or the
 * hash the client returns will never match and no grant could be recorded.
 */
export function buildGrantTerms(input: GrantTermsInput): string {
  const authors =
    input.authorNames.length > 0 ? input.authorNames.join(', ') : 'an author we have identified below'
  return [
    `PERMISSION TO USE CONTRIBUTED MATERIAL (version ${GRANT_TERMS_VERSION})`,
    '',
    `Material: "${input.resourceTitle}"`,
    `Author: ${authors}`,
    `Contributed by: ${input.contributorName}`,
    `Corpus: the ${input.denominationName} knowledge library on MyVow`,
    '',
    `${input.contributorName} confirms that this material ${BASIS_WORDING[input.rightsBasis]},`,
    `and that it ${LICENSE_WORDING[input.licenseKind]}.`,
    '',
    `${input.contributorName} confirms that it is entitled to grant the permissions`,
    'below, including for any guest preaching, music, reading or third-party',
    'material the recording or document contains.',
    '',
    'MyVow may do the following with this material, and nothing else:',
    ...permissionSentences(input.permissions),
    '',
    'Wherever this material is used, MyVow will credit it as:',
    `  ${input.attributionText}`,
    '',
    'MyVow will show this contributor every use of this material, with the',
    'credit line it carried. MyVow will not tell the contributor who asked the',
    'question that the material answered, and does not record it.',
    '',
    `${input.contributorName} may ask for a correction or a withdrawal at any`,
    'time. On a withdrawal, MyVow deletes the text, the search index and the',
    'uploaded file, and stops using the material. Training is the one exception',
    'and is stated plainly: a model already trained cannot unlearn, so a',
    'withdrawal does not remove the material from a model trained before it.',
    '',
    `${input.contributorName} will indemnify MyVow against any third-party`,
    'claim arising from material it contributed without the necessary rights.',
  ].join('\n')
}

export type GrantVerdict = { status: 'ACCEPTED' } | { status: 'REJECTED'; reason: string }

/**
 * Validates a submitted grant before anything is written.
 *
 * Five refusals, each for a reason that would make the stored record worth
 * less than nothing:
 *
 *   - unticked box: not consent, whatever else came with it.
 *   - hash mismatch: the client must return the text it displayed, or the
 *     "evidence" is whatever the client chose to send.
 *   - no name: a grant signed by "admin" records nothing about who agreed.
 *   - no permission at all: an all-false grant means the contributor uploaded
 *     material nobody may read. Almost always a form they did not finish, so
 *     it is refused with an explanation rather than stored as a resource that
 *     silently does nothing.
 *   - a quotation permission without indexing: incoherent, and the database
 *     refuses it too.
 */
export function validateGrant(input: {
  termsText: string
  termsHash: string
  acknowledged: boolean
  grantedByName: string
  permissions: GrantPermissions
}): GrantVerdict {
  if (!input.acknowledged) {
    return { status: 'REJECTED', reason: 'The permission confirmation was not ticked.' }
  }
  if (hashTerms(input.termsText) !== input.termsHash) {
    return {
      status: 'REJECTED',
      reason: 'The submitted permissions do not match the ones that were displayed.',
    }
  }
  if (!input.grantedByName.trim()) {
    return {
      status: 'REJECTED',
      reason: 'The name of the person granting permission is required.',
    }
  }
  const granted = Object.values(input.permissions).some(Boolean)
  if (!granted) {
    return {
      status: 'REJECTED',
      reason:
        'This grant permits nothing, so the material could not be used at all. Allow at least indexing.',
    }
  }
  if (input.permissions.allowQuotation && !input.permissions.allowIndexing) {
    return {
      status: 'REJECTED',
      reason: 'A passage cannot be quoted unless the text is indexed.',
    }
  }
  return { status: 'ACCEPTED' }
}

/**
 * A grant as retrieval sees it: the permissions plus its window.
 *
 * Deliberately a plain shape rather than the Prisma row. Everything that asks
 * "may we" asks it of this, so a new column on the table cannot change the
 * answer by accident.
 */
export interface LiveGrant extends GrantPermissions {
  embargoUntil: Date | null
  expiresAt: Date | null
  attributionRequired: boolean
  attributionText: string
}

/**
 * Whether a grant is in force right now.
 *
 * A grant outside its window permits nothing at all, which is why this is
 * checked before any individual permission rather than beside it. Both bounds
 * are inclusive of "in force": at exactly embargoUntil the embargo has lifted,
 * at exactly expiresAt it has not yet expired.
 */
export function grantInForce(grant: LiveGrant, now: Date = new Date()): boolean {
  if (grant.embargoUntil && now < grant.embargoUntil) return false
  if (grant.expiresAt && now > grant.expiresAt) return false
  return true
}

/**
 * The single question every caller should ask: may we do this, now?
 *
 * Takes the permission by name so that a caller cannot read the boolean
 * without also passing through the window check -- the mistake this function
 * exists to make impossible.
 */
export function permits(
  grant: LiveGrant | null,
  permission: keyof GrantPermissions,
  now: Date = new Date()
): boolean {
  if (!grant) return false
  if (!grantInForce(grant, now)) return false
  return grant[permission]
}

/**
 * The credit line to show, or null when none is required.
 *
 * Returns the stored text rather than rebuilding it, so a credit line shown in
 * an answer a year ago can still be reproduced exactly.
 */
export function creditLineFor(grant: LiveGrant | null): string | null {
  if (!grant || !grant.attributionRequired) return null
  const text = grant.attributionText.trim()
  return text || null
}

/**
 * The default credit line for a new resource.
 *
 * The author is named first because the author wrote it; the contributor is
 * named second because they are why anyone can read it. A contributor's own
 * preferred wording, when they have set one, wins outright -- a library that
 * has told us how to credit it has told us something we should not improve on.
 */
export function suggestAttribution(input: {
  authorNames: readonly string[]
  contributorName: string
  contributorPreferred?: string | null
  issuedOn?: Date | null
}): string {
  const preferred = input.contributorPreferred?.trim()
  if (preferred) return preferred.slice(0, 300)

  const year = input.issuedOn ? String(input.issuedOn.getUTCFullYear()) : null
  const author = input.authorNames.filter(Boolean).join(', ')
  const parts = [author || null, year, `courtesy of ${input.contributorName}`].filter(Boolean)
  return parts.join(', ').slice(0, 300)
}
