/**
 * The between-sessions note, synthesised deterministically.
 *
 * Pure: a function of the snapshot handed to it, with no clock, no database and
 * no model call. That is deliberate rather than a simplification. This document
 * is read by a clinician deciding how to open a session, so it must render
 * identically for the same inputs and must not fail when a provider is down --
 * the same reasoning that keeps the crisis path off the model in
 * src/lib/safety/matcher.ts.
 *
 * WHAT THIS DOCUMENT IS. The period's activity in the member's own ChatRestore
 * lane, summarised for the counsellor who already holds their engagement, and
 * only ever after the member released it (src/lib/counselor/session-note-state.ts).
 *
 * WHAT IT IS NOT, stated here because a counsellor would otherwise reasonably
 * assume otherwise:
 *
 *  - It is not a clinical assessment. The assessment fields it prints were
 *    extracted from conversation by a language model with a confidence score,
 *    not established by a clinician, and they are labelled that way in the
 *    output.
 *  - It is not a trajectory. Nothing in the schema stores the history of
 *    CovenantCaseProfile.riskLevel, so a risk tier here is the value at draft
 *    time and the document says so rather than implying movement it cannot see.
 *  - It is not anonymous. Like the staff intake brief in src/lib/reviews/brief.ts,
 *    its free-text parts are the member's own words and model-extracted quotes
 *    from them. A member who writes "he moved out on Tuesday and Daniel saw it"
 *    has put a name in this note. Scrubbing was rejected there for the reason it
 *    is rejected here: a stripper over clinical prose removes the name it
 *    recognises, keeps the one it does not, and leaves every reader downstream
 *    trusting a guarantee that no longer holds. The note is sealed, access-gated
 *    and read-logged instead.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export const SESSION_NOTE_GENERATOR_VERSION = 'between-sessions-note-v1'

/** What getFact returns when the assessment holds nothing for that field. */
const NOT_ASSESSED = 'Not assessed'

/** How much of the member's own note the document carries. */
const MEMBER_NOTE_LIMIT = 500

export interface SessionNotePeriodActivity {
  /** Member turns in the ChatRestore lane during the period. */
  memberMessageCount: number
  /** Plan days marked complete during the period. */
  assignmentsCompleted: number
  /** Plan days explicitly skipped during the period. */
  assignmentsSkipped: number
  /**
   * Safety escalations raised during the period. A count, not the events: what
   * tripped a rule is a SafetyEvent and stays in its own sealed ledger.
   */
  escalationsRaised: number
}

export interface SessionNoteCaseSnapshot {
  riskLevel: string | null
  crisisClassification: string | null
  activePathway: string | null
  pathwayDay: number | null
  escalationStatus: string | null
  /** The 18 extracted assessment fields, as stored on the case profile. */
  assessmentData?: unknown
}

export interface SessionNoteInput {
  periodStart: Date
  periodEnd: Date
  snapshot: SessionNoteCaseSnapshot
  activity: SessionNotePeriodActivity
  /** What the member chose to say to their counsellor, if anything. */
  memberNote?: string | null
}

/** Collapses every run of whitespace, including newlines, into single spaces. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** ISO date only. The hour a member opened the app is not clinical information. */
function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/**
 * Reads one extracted assessment field.
 *
 * The stored shape is either a bare string or the assessmentFieldSchema object
 * from src/lib/covenant-response-schema.ts, which carries a confidence score.
 * Where a confidence is present it is printed, because a field the model was 61%
 * sure of and one it was 98% sure of should not read identically to a clinician.
 */
function getFact(facts: Record<string, unknown>, key: string): string {
  const field = facts[key]
  if (!field) return NOT_ASSESSED
  if (typeof field === 'string') return oneLine(field) || NOT_ASSESSED

  if (typeof field === 'object') {
    const f = field as { value?: unknown; confidenceScore?: unknown }
    if (typeof f.value !== 'string' || !f.value.trim()) return NOT_ASSESSED
    const value = oneLine(f.value)
    return typeof f.confidenceScore === 'number'
      ? value + ' (model confidence ' + Math.round(f.confidenceScore) + '%)'
      : value
  }
  return NOT_ASSESSED
}

function factsFrom(snapshot: SessionNoteCaseSnapshot): Record<string, unknown> {
  const data = snapshot.assessmentData
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    return data as Record<string, unknown>
  }
  return {}
}

/**
 * The opening line, and why it leads.
 *
 * A counsellor opening this has one question first: did anything happen that
 * changes how I start. So the document opens on the answer -- escalation, then
 * risk tier -- rather than on a title. The staff queue learned the same lesson
 * the expensive way (see headlineFor in src/lib/reviews/brief.ts), where every
 * brief opened with four identical words in the one column a pastor triages by.
 */
function headlineFor(input: SessionNoteInput): string {
  const risk = (input.snapshot.riskLevel ?? 'unassessed').toUpperCase()
  const raised = input.activity.escalationsRaised

  if (raised > 0) {
    const plural = raised === 1 ? '' : 's'
    return (
      'Since your last session: ' +
      raised +
      ' safety escalation' +
      plural +
      ' raised. Risk tier at drafting: ' +
      risk +
      '.'
    )
  }
  if (input.snapshot.escalationStatus === 'PENDING') {
    return (
      'Since your last session: an escalation is open and awaiting review. ' +
      'Risk tier at drafting: ' +
      risk +
      '.'
    )
  }
  return 'Since your last session: no safety escalation. Risk tier at drafting: ' + risk + '.'
}

/**
 * Builds the note body.
 *
 * Deterministic and total: every branch returns text, so a counsellor never
 * opens a note that failed to render. Where the case holds nothing for a field
 * the document says so, because "not assessed" is itself information to someone
 * deciding what to ask in the first ten minutes.
 */
export function formatSessionNote(input: SessionNoteInput): string {
  const { snapshot, activity } = input
  const facts = factsFrom(snapshot)

  const pathway = snapshot.activePathway
    ? snapshot.activePathway + ' (day ' + (snapshot.pathwayDay ?? 1) + ' of 7)'
    : 'None active'

  const lines = [
    headlineFor(input),
    'Period covered: ' + isoDate(input.periodStart) + ' to ' + isoDate(input.periodEnd),
    'Crisis classification: ' + (snapshot.crisisClassification ?? 'none'),
    'Active restoration pathway: ' + pathway,
    '',
    '--- ACTIVITY IN THIS PERIOD ---',
    '- Messages to ChatRestore: ' + activity.memberMessageCount,
    '- Plan assignments completed: ' + activity.assignmentsCompleted,
    '- Plan assignments skipped: ' + activity.assignmentsSkipped,
    '- Safety escalations raised: ' + activity.escalationsRaised,
    '',
    '--- PRESENTING DYNAMICS (model-extracted, not clinically assessed) ---',
    '- Primary stated issue: ' + getFact(facts, 'primary_marriage_problem'),
    '- Infidelity indicators: ' + getFact(facts, 'infidelity_status'),
    '- Separation / living status: ' + getFact(facts, 'separation_status'),
    '- Conflict volatility: ' + getFact(facts, 'conflict_level'),
    '- Emotional withdrawal: ' + getFact(facts, 'emotional_withdrawal_level'),
    '- Communication quality: ' + getFact(facts, 'communication_quality'),
    '- Safety concerns: ' + getFact(facts, 'safety_concerns'),
    '- Stated desired outcome: ' + getFact(facts, 'users_desired_outcome'),
  ]

  const note = input.memberNote?.trim()
  if (note) {
    lines.push(
      '',
      '--- WHAT THE MEMBER WANTED YOU TO KNOW ---',
      '"' + note.slice(0, MEMBER_NOTE_LIMIT) + '"'
    )
  }

  lines.push(
    '',
    '--- HOW TO READ THIS ---',
    'Released by the member, for you, from their own ChatRestore activity. It is',
    'not a clinical assessment and is no substitute for your own intake. Risk and',
    'assessment values are the snapshot at drafting, not a trajectory: this',
    'platform does not store the history of either.'
  )

  return lines.join('\n')
}
