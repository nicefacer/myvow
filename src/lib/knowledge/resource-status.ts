/**
 * Where a contributed resource may go next, and what to tell the contributor
 * it is doing.
 *
 * One table of permitted moves, in one file, because the alternative -- each
 * route deciding for itself -- is how a resource ends up READY without ever
 * having been reviewed, or TRANSCRIBING after it was withdrawn. Every status
 * change in this subsystem goes through advanceResource() in timeline.ts,
 * which asks here first.
 *
 * The labels are part of the contract, not decoration: "track processing" is
 * one of the eight things the portal promises a contributor, and a timeline
 * reading SUBMITTED -> ACCEPTED -> EMBEDDING -> READY tells them nothing. What
 * they are owed is a sentence per step.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { ResourceStatus } from '@prisma/client'

/**
 * The permitted moves.
 *
 * Read as: from this status, a resource may become any of these and nothing
 * else. Three properties are worth stating because they are the reason this
 * table exists rather than a set of if-statements:
 *
 *   - WITHDRAWN is reachable from everywhere except REJECTED. A contributor's
 *     right to take their material back does not wait for a pipeline stage to
 *     finish, and a resource mid-transcription is exactly when someone
 *     notices they should not have uploaded it.
 *   - READY is reachable only from EMBEDDING. Nothing can become searchable
 *     by skipping the stage that indexes it.
 *   - No machine stage is reachable from SUBMITTED or UNDER_REVIEW. Material
 *     from outside the platform is not transcribed, chunked or embedded until
 *     a person has accepted it, because every one of those steps costs money
 *     and two of them are irreversible in the contributor's eyes.
 */
export const ALLOWED_TRANSITIONS: Readonly<Record<ResourceStatus, readonly ResourceStatus[]>> = {
  DRAFT: ['SUBMITTED', 'WITHDRAWN'],
  // ACCEPTED directly from SUBMITTED, as well as through UNDER_REVIEW.
  // Claiming a submission is a courtesy to the contributor (it shows on their
  // timeline that somebody has it) and not a step the decision depends on, so
  // a reviewer who reads a submission and accepts it in one go must not be
  // refused. decideReview admits both, and this is the table that has to
  // agree with it.
  SUBMITTED: ['UNDER_REVIEW', 'ACCEPTED', 'NEEDS_CHANGES', 'REJECTED', 'WITHDRAWN'],
  UNDER_REVIEW: ['ACCEPTED', 'NEEDS_CHANGES', 'REJECTED', 'WITHDRAWN'],
  // Back to the contributor. They fix it and submit again.
  NEEDS_CHANGES: ['SUBMITTED', 'WITHDRAWN'],
  ACCEPTED: ['EXTRACTING', 'TRANSCRIBING', 'CHUNKING', 'FAILED', 'WITHDRAWN'],
  // NEEDS_CHANGES, not just FAILED. A document we could open but found no
  // text in is a scan, and a scan is the contributor's to fix rather than
  // ours to retry -- FAILED promises them "we can retry it; you do not need
  // to upload it again", which would be false here. NEEDS_CHANGES already
  // means "waiting on the contributor, with a note", and leads back to
  // SUBMITTED when they send something readable.
  EXTRACTING: ['CHUNKING', 'NEEDS_CHANGES', 'FAILED', 'WITHDRAWN'],
  TRANSCRIBING: ['CHUNKING', 'FAILED', 'WITHDRAWN'],
  CHUNKING: ['EMBEDDING', 'FAILED', 'WITHDRAWN'],
  EMBEDDING: ['READY', 'FAILED', 'WITHDRAWN'],
  // A READY resource can be re-embedded after a correction, and can be
  // withdrawn. It cannot go back to review: the material did not change.
  READY: ['CHUNKING', 'EMBEDDING', 'WITHDRAWN', 'FAILED'],
  // A failure is retryable from the stage that owns it.
  FAILED: ['ACCEPTED', 'CHUNKING', 'EMBEDDING', 'WITHDRAWN'],
  // Terminal. A refused submission is not re-opened; the contributor submits
  // again, which is a new resource with its own grant.
  REJECTED: [],
  // Terminal, and deliberately so. "Withdrawn, then quietly restored" is the
  // one outcome that would make the withdrawal promise worthless.
  WITHDRAWN: [],
}

export const TERMINAL_STATUSES: readonly ResourceStatus[] = ['REJECTED', 'WITHDRAWN']

/** Statuses in which the material is retrievable, subject to its grant. */
export const RETRIEVABLE_STATUSES: readonly ResourceStatus[] = ['READY']

/** Statuses the machine pipeline owns, so a human surface shows progress. */
export const PROCESSING_STATUSES: readonly ResourceStatus[] = [
  'EXTRACTING',
  'TRANSCRIBING',
  'CHUNKING',
  'EMBEDDING',
]

export function isTerminal(status: ResourceStatus): boolean {
  return TERMINAL_STATUSES.includes(status)
}

export function canTransition(from: ResourceStatus, to: ResourceStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to)
}

/** Thrown rather than returned: a refused transition is a bug, not an input. */
export class IllegalStatusTransition extends Error {
  readonly from: ResourceStatus
  readonly to: ResourceStatus
  constructor(from: ResourceStatus, to: ResourceStatus) {
    super(`A resource cannot move from ${from} to ${to}.`)
    this.name = 'IllegalStatusTransition'
    this.from = from
    this.to = to
  }
}

export function assertTransition(from: ResourceStatus, to: ResourceStatus): void {
  if (!canTransition(from, to)) throw new IllegalStatusTransition(from, to)
}

/**
 * What the contributor's timeline says about each step.
 *
 * `waitingOn` is the field that stops the commonest support question: a
 * contributor looking at NEEDS_CHANGES needs to know the ball is with them,
 * and one looking at SUBMITTED needs to know it is not.
 */
export interface StatusLabel {
  label: string
  detail: string
  waitingOn: 'CONTRIBUTOR' | 'MYVOW' | 'NOBODY'
}

export const STATUS_LABELS: Readonly<Record<ResourceStatus, StatusLabel>> = {
  DRAFT: {
    label: 'Draft',
    detail: 'Only your team can see this. Submit it when the details and the permissions are right.',
    waitingOn: 'CONTRIBUTOR',
  },
  SUBMITTED: {
    label: 'Submitted',
    detail: 'With us. A member of the MyVow team reads every submission before anything is processed.',
    waitingOn: 'MYVOW',
  },
  UNDER_REVIEW: {
    label: 'Under review',
    detail: 'Someone is reading it now, checking the author and the permissions you granted.',
    waitingOn: 'MYVOW',
  },
  NEEDS_CHANGES: {
    label: 'Needs changes',
    detail: 'We have asked for something before this can be accepted. The note explains what.',
    waitingOn: 'CONTRIBUTOR',
  },
  ACCEPTED: {
    label: 'Accepted',
    detail: 'Review passed. Processing is queued.',
    waitingOn: 'MYVOW',
  },
  EXTRACTING: {
    label: 'Reading the document',
    detail: 'Pulling the text out of the file you uploaded.',
    waitingOn: 'MYVOW',
  },
  TRANSCRIBING: {
    label: 'Transcribing',
    detail: 'Turning the recording into text. A long recording can take a while.',
    waitingOn: 'MYVOW',
  },
  CHUNKING: {
    label: 'Preparing passages',
    detail: 'Splitting the text into passages that can be found and quoted.',
    waitingOn: 'MYVOW',
  },
  EMBEDDING: {
    label: 'Indexing',
    detail: 'Indexing the passages so they can be found by meaning rather than by keyword.',
    waitingOn: 'MYVOW',
  },
  READY: {
    label: 'In the library',
    detail:
      'Searchable now, within the permissions you granted. Every use is listed on this page with the exact credit line it carried.',
    waitingOn: 'NOBODY',
  },
  REJECTED: {
    label: 'Not accepted',
    detail: 'We could not take this one. The note explains why.',
    waitingOn: 'NOBODY',
  },
  WITHDRAWN: {
    label: 'Withdrawn',
    detail:
      'Taken out at your request. The text, the passages and the uploaded file are deleted; this record remains so the withdrawal can be shown to have happened.',
    waitingOn: 'NOBODY',
  },
  FAILED: {
    label: 'Processing failed',
    detail: 'Something went wrong on our side. We can retry it; you do not need to upload it again.',
    waitingOn: 'MYVOW',
  },
}

/**
 * The machine stage a newly accepted resource starts at.
 *
 * Pasted text needs no extraction or transcription, so it goes straight to
 * chunking; audio is transcribed first; a document has to be read first.
 */
export function firstStageFor(
  sourceType: 'AUDIO' | 'TEXT' | 'DOCUMENT'
): Extract<ResourceStatus, 'TRANSCRIBING' | 'CHUNKING' | 'EXTRACTING'> {
  if (sourceType === 'AUDIO') return 'TRANSCRIBING'
  if (sourceType === 'DOCUMENT') return 'EXTRACTING'
  return 'CHUNKING'
}
