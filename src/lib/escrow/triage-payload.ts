import crypto from 'crypto'
import type { ClaimTypeName } from '@/lib/escrow/claims'

/**
 * What the dispute AI is allowed to see, and how it is hashed.
 *
 * Deliberately separate from triage.ts, which imports the AI SDK. The boundary
 * this file defines is the most important rule in the dispute subsystem, so it
 * is kept in a pure module that tests can exercise without pulling in an ESM
 * dependency -- an untestable boundary is not a boundary.
 *
 * The dispute is about SERVICE DELIVERY. The counseling transcript is PHI in
 * the clinical lane and sensitive in the pastoral one, and sending it to an
 * automated adjudicator would breach the disclosure the client acknowledged 72
 * hours earlier. There is no field here that could carry it, and a regression
 * test pins the key set.
 */
export interface TriageInput {
  claimType: ClaimTypeName
  requestedRefundBps: number
  serviceTitle: string
  serviceDescription: string
  scopeIncluded: string | null
  scopeExclusions: string | null
  clientStatement: string
  counselorReply: string | null
  bookedAt: string
  counselorCompletedAt: string | null
  claimFiledAt: string
  counselorPriorClaims: number
  counselorPriorUpheld: number
}

/**
 * Serialises the input deterministically and hashes it, so a challenged
 * decision can be shown exactly what the model was given.
 */
export function buildTriagePayload(input: TriageInput): { payload: string; inputHash: string } {
  // Explicit key order: JSON.stringify over an object literal is
  // insertion-ordered, and the hash must not move just because a field was
  // added in a different place.
  const ordered = {
    claimType: input.claimType,
    requestedRefundBps: input.requestedRefundBps,
    serviceTitle: input.serviceTitle,
    serviceDescription: input.serviceDescription,
    scopeIncluded: input.scopeIncluded,
    scopeExclusions: input.scopeExclusions,
    clientStatement: input.clientStatement,
    counselorReply: input.counselorReply,
    bookedAt: input.bookedAt,
    counselorCompletedAt: input.counselorCompletedAt,
    claimFiledAt: input.claimFiledAt,
    counselorPriorClaims: input.counselorPriorClaims,
    counselorPriorUpheld: input.counselorPriorUpheld,
  }
  const payload = JSON.stringify(ordered)
  return { payload, inputHash: crypto.createHash('sha256').update(payload, 'utf8').digest('hex') }
}
