/**
 * The legal moves of a DisputeClaim, in one table (plan task B1).
 *
 * Pure and database-free, like payout-state.ts and refund-state.ts. Every
 * route asks this table first, and the repository makes the move with an
 * updateMany whose WHERE names the source statuses (sourcesFor), so a raced
 * second move changes nothing.
 *
 * The flow the owner asked for (decision D10, amendment M6): the buyer settles
 * with the seller first, and a named human is the escalation rather than the
 * entry point.
 *
 *   AWAITING_COUNSELOR -> RESOLVED         SELLER accepts the buyer's figure
 *   AWAITING_COUNSELOR -> AWAITING_CLIENT  SELLER counter-offers
 *   AWAITING_COUNSELOR -> AWAITING_REVIEW  SYSTEM, the seller's 48 hours ran out
 *   AWAITING_CLIENT    -> RESOLVED         BUYER accepts the counter-offer
 *   AWAITING_CLIENT    -> AWAITING_REVIEW  BUYER rejects it, or SYSTEM on silence
 *   AWAITING_REVIEW    -> RESOLVED         ADMIN decides it, by name
 *   any open state     -> WITHDRAWN        BUYER drops the claim
 *   RESOLVED, WITHDRAWN -> terminal
 *
 * Four properties of this table are the structural half of amendment M4's
 * evenness test, and none of them is an accident:
 *
 *   SILENCE ESCALATES; IT NEVER DECIDES. Both timeouts go to AWAITING_REVIEW
 *   and neither awards the money. A default-win on silence is how a buyer gets
 *   free work out of a seller who is mid-crisis, and a default-loss is how a
 *   seller is robbed by a buyer who files a claim and goes quiet. Fiverr's
 *   failure, in the owner's words, is that the money goes back whether or not
 *   the buyer was right; nothing here does that.
 *
 *   THE SYSTEM CANNOT RESOLVE A CLAIM. Resolving moves money, and no automatic
 *   path may. The only SYSTEM edge is an escalation, which moves none.
 *
 *   ADMIN CANNOT REACH IN EARLY. There is no ADMIN edge out of
 *   AWAITING_COUNSELOR or AWAITING_CLIENT: while the two parties have it, it is
 *   theirs. That is M6 ("buyer must resolve refund issues with the seller and
 *   not with admin") expressed as an absent edge rather than as a convention
 *   somebody has to remember.
 *
 *   WITHDRAWAL IS THE BUYER'S ALONE. A seller who could withdraw a claim
 *   against them could end it at nothing.
 *
 * The figure attached to any of these moves is bounded separately, by
 * src/lib/money/refund-band.ts: this table says who may move a claim, the band
 * says what they may move it to.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const CLAIM_STATUSES = [
  'AWAITING_COUNSELOR',
  'AWAITING_CLIENT',
  'AWAITING_REVIEW',
  'RESOLVED',
  'WITHDRAWN',
] as const

export type ClaimStatus = (typeof CLAIM_STATUSES)[number]

/** Who is making the move. SYSTEM is the deadline cron and nothing else. */
export type ClaimActor = 'BUYER' | 'SELLER' | 'ADMIN' | 'SYSTEM'

type Edge = { to: ClaimStatus; by: readonly ClaimActor[] }

const EDGES: Record<ClaimStatus, readonly Edge[]> = {
  AWAITING_COUNSELOR: [
    { to: 'RESOLVED', by: ['SELLER'] },
    { to: 'AWAITING_CLIENT', by: ['SELLER'] },
    { to: 'AWAITING_REVIEW', by: ['SYSTEM'] },
    { to: 'WITHDRAWN', by: ['BUYER'] },
  ],
  AWAITING_CLIENT: [
    { to: 'RESOLVED', by: ['BUYER'] },
    { to: 'AWAITING_REVIEW', by: ['BUYER', 'SYSTEM'] },
    { to: 'WITHDRAWN', by: ['BUYER'] },
  ],
  AWAITING_REVIEW: [
    { to: 'RESOLVED', by: ['ADMIN'] },
    { to: 'WITHDRAWN', by: ['BUYER'] },
  ],
  RESOLVED: [],
  WITHDRAWN: [],
}

export function canTransition(from: ClaimStatus, to: ClaimStatus, by: ClaimActor): boolean {
  return EDGES[from].some((edge) => edge.to === to && edge.by.includes(by))
}

/** Every status that may legally move to `to` by `by` -- the WHERE of an updateMany. */
export function sourcesFor(to: ClaimStatus, by: ClaimActor): ClaimStatus[] {
  return CLAIM_STATUSES.filter((from) => canTransition(from, to, by))
}

export function isTerminal(status: ClaimStatus): boolean {
  return EDGES[status].length === 0
}

/**
 * A claim still waiting on somebody, and so still a reason to hold the money.
 *
 * This is what freezes the purchase and what stops a won chargeback returning
 * an escrow to its release path underneath a live claim
 * (unfreezeEscrowForWonChargeback). A claim waiting on the BUYER is every bit
 * as open as one waiting on the seller, which is why AWAITING_CLIENT had to
 * join the set the moment it existed.
 */
export function isOpen(status: ClaimStatus): boolean {
  return !isTerminal(status)
}

/** The open states, for a query that has to list them. */
export const OPEN_CLAIM_STATUSES = CLAIM_STATUSES.filter(isOpen)
