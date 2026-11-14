/**
 * The permitted moves of a contributed resource.
 *
 * The table in resource-status.ts is the only thing standing between a status
 * column and a resource that becomes READY without being indexed, or comes
 * back after a contributor withdrew it. These pin the three properties the
 * file claims, plus the completeness of the words shown to the contributor.
 */
import {
  ALLOWED_TRANSITIONS,
  assertTransition,
  canTransition,
  firstStageFor,
  IllegalStatusTransition,
  isTerminal,
  PROCESSING_STATUSES,
  RETRIEVABLE_STATUSES,
  STATUS_LABELS,
  TERMINAL_STATUSES,
} from '@/lib/knowledge/resource-status'
import type { ResourceStatus } from '@prisma/client'

const ALL = Object.keys(ALLOWED_TRANSITIONS) as ResourceStatus[]

describe('the transition table', () => {
  it('covers every status, with words for each', () => {
    for (const status of ALL) {
      expect(ALLOWED_TRANSITIONS[status]).toBeDefined()
      expect(STATUS_LABELS[status].label).toBeTruthy()
      expect(STATUS_LABELS[status].detail).toBeTruthy()
    }
  })

  // A contributor looking at NEEDS_CHANGES must know the ball is with them,
  // and one looking at SUBMITTED must know it is not. This is the field that
  // stops the commonest support question.
  it('says who each status is waiting on', () => {
    expect(STATUS_LABELS.NEEDS_CHANGES.waitingOn).toBe('CONTRIBUTOR')
    expect(STATUS_LABELS.DRAFT.waitingOn).toBe('CONTRIBUTOR')
    expect(STATUS_LABELS.SUBMITTED.waitingOn).toBe('MYVOW')
    expect(STATUS_LABELS.EMBEDDING.waitingOn).toBe('MYVOW')
    expect(STATUS_LABELS.FAILED.waitingOn).toBe('MYVOW')
    expect(STATUS_LABELS.READY.waitingOn).toBe('NOBODY')
  })

  // "We can retry it; you do not need to upload it again" is the whole point
  // of the FAILED copy: a contributor whose 40-minute recording failed should
  // not re-upload it.
  it('tells a contributor with a failed item that they need do nothing', () => {
    expect(STATUS_LABELS.FAILED.detail).toMatch(/do not need to upload it again/i)
  })

  it('tells a contributor what withdrawal actually deletes', () => {
    expect(STATUS_LABELS.WITHDRAWN.detail).toMatch(/deleted/i)
    expect(STATUS_LABELS.WITHDRAWN.detail).toMatch(/record remains/i)
  })
})

describe('withdrawal', () => {
  // A contributor's right to take material back does not wait for a pipeline
  // stage to finish -- mid-transcription is exactly when somebody realises
  // they should not have uploaded it.
  it('REGRESSION: is reachable from every status except the terminal ones', () => {
    for (const status of ALL) {
      if (isTerminal(status)) continue
      expect(canTransition(status, 'WITHDRAWN')).toBe(true)
    }
  })

  // "Withdrawn, then quietly restored" would make the promise worthless.
  it('REGRESSION: is terminal -- nothing leaves WITHDRAWN', () => {
    expect(ALLOWED_TRANSITIONS.WITHDRAWN).toEqual([])
    for (const status of ALL) {
      expect(canTransition('WITHDRAWN', status)).toBe(false)
    }
  })
})

describe('becoming searchable', () => {
  // Nothing becomes searchable by skipping the stage that indexes it. A
  // partially embedded resource answering with three passages of twelve would
  // credit the contributor for an answer they did not give.
  it('REGRESSION: READY is reachable only from EMBEDDING', () => {
    const sources = ALL.filter((status) => canTransition(status, 'READY'))
    expect(sources).toEqual(['EMBEDDING'])
  })

  // Material from outside the platform is not transcribed, chunked or
  // embedded until a person has accepted it. Every one of those steps costs
  // money and two of them are irreversible in the contributor's eyes.
  it('REGRESSION: no machine stage is reachable before review', () => {
    for (const stage of PROCESSING_STATUSES) {
      expect(canTransition('SUBMITTED', stage)).toBe(false)
      expect(canTransition('UNDER_REVIEW', stage)).toBe(false)
      expect(canTransition('DRAFT', stage)).toBe(false)
      expect(canTransition('NEEDS_CHANGES', stage)).toBe(false)
    }
  })

  it('only READY is retrievable', () => {
    expect(RETRIEVABLE_STATUSES).toEqual(['READY'])
  })
})

describe('refusal', () => {
  it('REJECTED is terminal: a refused submission is not re-opened', () => {
    expect(ALLOWED_TRANSITIONS.REJECTED).toEqual([])
    expect(TERMINAL_STATUSES).toEqual(expect.arrayContaining(['REJECTED', 'WITHDRAWN']))
  })

  // Claiming is a courtesy to the contributor, not a step the decision
  // depends on. A reviewer who reads a submission and accepts it in one go
  // must not be refused, so both paths to ACCEPTED are open.
  it('REGRESSION: accepting works with or without claiming first', () => {
    expect(canTransition('SUBMITTED', 'ACCEPTED')).toBe(true)
    expect(canTransition('SUBMITTED', 'UNDER_REVIEW')).toBe(true)
    expect(canTransition('UNDER_REVIEW', 'ACCEPTED')).toBe(true)
  })

  it('a resource under review can go back to the contributor or be refused', () => {
    expect(canTransition('UNDER_REVIEW', 'NEEDS_CHANGES')).toBe(true)
    expect(canTransition('UNDER_REVIEW', 'REJECTED')).toBe(true)
    expect(canTransition('NEEDS_CHANGES', 'SUBMITTED')).toBe(true)
  })

  // A review decision is not reversible by reassigning a status: the material
  // did not change, so a READY item does not go back into the queue.
  it('REGRESSION: a READY resource cannot be put back into review', () => {
    expect(canTransition('READY', 'SUBMITTED')).toBe(false)
    expect(canTransition('READY', 'UNDER_REVIEW')).toBe(false)
    // It can be re-embedded after a correction, and withdrawn.
    expect(canTransition('READY', 'EMBEDDING')).toBe(true)
    expect(canTransition('READY', 'WITHDRAWN')).toBe(true)
  })
})

describe('assertTransition', () => {
  it('throws on a refused move, naming both ends', () => {
    try {
      assertTransition('SUBMITTED', 'READY')
      throw new Error('should have thrown')
    } catch (err) {
      expect(err).toBeInstanceOf(IllegalStatusTransition)
      expect((err as IllegalStatusTransition).from).toBe('SUBMITTED')
      expect((err as IllegalStatusTransition).to).toBe('READY')
    }
  })

  it('is silent on a permitted move', () => {
    expect(() => assertTransition('SUBMITTED', 'UNDER_REVIEW')).not.toThrow()
  })
})

describe('firstStageFor', () => {
  it('sends audio to transcription, text straight to chunking, a document to extraction', () => {
    expect(firstStageFor('AUDIO')).toBe('TRANSCRIBING')
    expect(firstStageFor('TEXT')).toBe('CHUNKING')
    expect(firstStageFor('DOCUMENT')).toBe('EXTRACTING')
  })

  it('every first stage is reachable from ACCEPTED', () => {
    for (const source of ['AUDIO', 'TEXT', 'DOCUMENT'] as const) {
      expect(canTransition('ACCEPTED', firstStageFor(source))).toBe(true)
    }
  })
})
