import { type ReviewStatus } from '@prisma/client'

/**
 * The queue's contract, in one place.
 *
 * A reviewer who can move a completed case back to pending can un-answer
 * someone; a case that can go straight from pending to completed was never read
 * by anyone. The database CHECK enforces that the columns agree with the state;
 * this enforces which states can follow which.
 */
const PERMITTED: Record<ReviewStatus, readonly ReviewStatus[]> = {
  PENDING: ['CLAIMED', 'CANCELLED'],
  // Released back to PENDING on purpose: a reviewer who opens a case and finds
  // it is not theirs to answer must be able to put it back, and the alternative
  // is that they complete it to clear their list.
  CLAIMED: ['COMPLETED', 'PENDING', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
}

export class InvalidReviewTransitionError extends Error {
  constructor(from: ReviewStatus, to: ReviewStatus) {
    super(`A review cannot move from ${from} to ${to}.`)
    this.name = 'InvalidReviewTransitionError'
  }
}

export function canTransition(from: ReviewStatus, to: ReviewStatus): boolean {
  return PERMITTED[from].includes(to)
}

export function assertTransition(from: ReviewStatus, to: ReviewStatus): void {
  if (!canTransition(from, to)) throw new InvalidReviewTransitionError(from, to)
}
