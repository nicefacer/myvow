/**
 * The release state machine for a between-sessions note.
 *
 * Pure: no database, no clock, no network. Every rule -- including every
 * illegal transition -- is exercised directly by tests, the same way the escrow
 * table in src/lib/escrow/state.ts is.
 *
 * The constraint this file exists to hold is the lane separation the schema is
 * built around (see the IDENTITY / CLINICAL SEPARATION block in
 * prisma/schema.prisma). A member's ChatRestore activity lives in the solo-AI
 * lane and is deliberately NOT a clinical record. A counsellor lives in the
 * human-counselling lane. A note that travels from one to the other is the one
 * thing that crosses that boundary, so the member is the gate: a note is born
 * invisible to the counsellor and becomes visible only by an act of the person
 * it is about.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type SessionNoteStatusName = 'DRAFT' | 'RELEASED' | 'REVOKED'

export type SessionNoteAction =
  /** The member releases a draft to the counsellor holding the engagement. */
  | 'MEMBER_RELEASE'
  /** The member takes a released note back. The counsellor loses access. */
  | 'MEMBER_REVOKE'

/**
 * Legal edges, and nothing else.
 *
 * REVOKED is terminal, with no path back to RELEASED. Re-releasing the same row
 * would mean one note carrying two separate acts of consent with only the
 * latest recorded, and a counsellor who had already read it losing and
 * regaining access to the same document. Withdrawing is therefore final, and
 * sharing again means drafting a new note -- a fresh decision, separately
 * logged. The cost is one extra row; the gain is that "the member released
 * this" is always a single, unambiguous event.
 */
const EDGES: Readonly<
  Record<SessionNoteStatusName, Readonly<Partial<Record<SessionNoteAction, SessionNoteStatusName>>>>
> = {
  DRAFT: { MEMBER_RELEASE: 'RELEASED' },
  RELEASED: { MEMBER_REVOKE: 'REVOKED' },
  REVOKED: {},
}

/** The status an action moves a note to, or null when the edge does not exist. */
export function nextStatus(
  from: SessionNoteStatusName,
  action: SessionNoteAction
): SessionNoteStatusName | null {
  return EDGES[from][action] ?? null
}

export function canTransition(from: SessionNoteStatusName, action: SessionNoteAction): boolean {
  return nextStatus(from, action) !== null
}

/**
 * Whether the counsellor on the engagement may read this note's body.
 *
 * The single predicate every read path asks. A draft has never been shared and
 * a revoked note has been taken back; in both cases the answer is no, and the
 * row still exists because the record-retention clock on the session outlives
 * the member's decision to share.
 */
export function isVisibleToCounselor(status: SessionNoteStatusName): boolean {
  return status === 'RELEASED'
}

/** Statuses that still describe a note the member can act on. */
export const MEMBER_ACTIONABLE: readonly SessionNoteStatusName[] = ['DRAFT', 'RELEASED']
