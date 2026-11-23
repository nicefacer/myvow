/**
 * What an uploader grants, what they accept, and how either is undone.
 *
 * Generalises src/lib/sermons/attestation.ts from "a church confirms" to any
 * uploader: a congregation, a seminary, a person with their own library. The
 * evidentiary shape is unchanged and is the point -- the exact wording shown,
 * its SHA-256, the version, who agreed, when and from where. Without the hash,
 * "they agreed to our terms" is unprovable the moment the wording changes.
 *
 * Two things this module refuses to pretend:
 *
 * An indemnity gives MyVow a claim AGAINST THE UPLOADER. It does not stop a
 * rights holder suing MyVow, and it is worth what the uploader can pay, which
 * for an individual may be nothing. docs/sermon-ingestion.md already records
 * that 17 U.S.C. 512(c) may not cover this pipeline's processing at all.
 *
 * Approval records a judgement that a submission looked proper. Nobody can
 * tell from a PDF whether it was lawfully obtained, so review catches what
 * looks wrong, not what is wrongly owned. The terms say so in those words.
 *
 * WORDING IS A PLACEHOLDER PENDING LEGAL REVIEW. When counsel supplies final
 * text, bump RIGHTS_TERMS_VERSION: existing rows keep the wording they were
 * agreed against, which is the whole reason the version and text are stored
 * per row rather than looked up.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { COMPANY } from '@/lib/company'
import { hashTerms } from '@/lib/pricing/rosca'

export const RIGHTS_TERMS_VERSION = 2

/** What the uploader is called in the terms, by owner kind. */
export type UploaderKind = 'CHURCH' | 'INSTITUTION' | 'INDIVIDUAL'

function uploaderNoun(kind: UploaderKind): string {
  if (kind === 'CHURCH') return 'The church named above'
  if (kind === 'INSTITUTION') return 'The institution named above'
  return 'You'
}

/**
 * The terms an uploader reads and ticks, built for their kind of library.
 *
 * The company is named from COMPANY.legalName rather than written as a
 * literal: src/lib/company.ts is the pinned source of the registered name,
 * and a terms document naming the wrong entity protects nobody.
 */
export function buildRightsTerms(input: { uploaderName: string; kind: UploaderKind }): string {
  const who = uploaderNoun(input.kind)
  const company = `${COMPANY.legalName}`

  return [
    `Uploader: ${input.uploaderName}`,
    '',
    `${who} confirms that it holds, or has written permission from the rights`,
    'holder for, every document it uploads, including any guest preaching,',
    'music, quotations, images or third-party material the document contains.',
    '',
    `${who} accepts responsibility for any copyright claim arising from`,
    'material it uploads, whether or not that material is later approved by a',
    `reviewer, and will indemnify ${company} against any such claim.`,
    '',
    'Approval by a reviewer records only that a submission appeared proper. It',
    'does not verify ownership and does not transfer responsibility for',
    `copyright from the uploader to ${company}.`,
    '',
    'Material is used only to serve this library\'s own members. It is',
    'transcribed, indexed and quoted back with attribution. It is never shared',
    'with another library, pooled, sold, or used to train a model.',
    '',
    `${company} will remove any document promptly on request from the uploader`,
    'or from a rights holder, and will delete the extracted text, the search',
    'index and the stored file, not merely hide them from view.',
  ].join('\n')
}

export type GrantVerdict = { status: 'ACCEPTED' } | { status: 'REJECTED'; reason: string }

/**
 * Checks what the uploader sent back against what they were shown.
 *
 * The client must return the same text it displayed. Otherwise the stored
 * record would be whatever the client chose to send, which is worthless as
 * evidence.
 */
export function validateRightsAcceptance(input: {
  termsText: string
  termsSha256: string
  acknowledged: boolean
}): GrantVerdict {
  if (!input.acknowledged) {
    return { status: 'REJECTED', reason: 'The copyright responsibility confirmation was not ticked.' }
  }
  if (hashTerms(input.termsText) !== input.termsSha256) {
    return {
      status: 'REJECTED',
      reason: 'The submitted terms do not match the terms that were displayed.',
    }
  }
  return { status: 'ACCEPTED' }
}

/** Whether a grant permits indexing right now. Mirrors the database trigger. */
export function grantPermitsIndexing(grant: {
  aiProcessingPermitted: boolean
  withdrawnAt: Date | null
  expiresAt: Date | null
}): boolean {
  if (!grant.aiProcessingPermitted) return false
  if (grant.withdrawnAt) return false
  if (grant.expiresAt && grant.expiresAt.getTime() <= Date.now()) return false
  return true
}
