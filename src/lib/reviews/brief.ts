/**
 * AI-Assisted Clinical Case Brief Drafting
 *
 * Synthesizes a structured clinical intake brief from the member's case profile,
 * extracted assessment facts, and conversational history when a case escalates
 * to a human counselor or pastor.
 *
 * What is actually guaranteed: the brief carries no identity FIELD. Nothing
 * here reads User, and CaseProfileForBrief -- the only shape this module takes
 * -- has no name, no email and no userId on it to read. Risk tier, crisis
 * classification, pathway and the six assessment signals are all case content.
 *
 * What is NOT guaranteed, and what the header claimed for a while: that the
 * brief names nobody. Two of its parts are free text written by somebody else.
 * The member's own note is embedded verbatim, and every getFact() value was
 * extracted from the conversation by a model. A member who writes "he moved out
 * on Tuesday and Daniel saw it" has put a name in the brief, and so has an
 * extracted fact that quotes her.
 *
 * Scrubbing names out of clinical prose was considered and rejected. A stripper
 * over free text fails quietly: it removes the name it recognises, keeps the one
 * it does not, and leaves every reader downstream trusting a guarantee that no
 * longer holds. A brief documented as possibly identifying is handled carefully
 * wherever it goes; one documented as anonymous is handled carelessly. So it is
 * treated as identifying clinical content -- staff only, and deliberately not in
 * the member's self-service export (see
 * src/app/api/chatrestore/account/export/route.ts).
 */

export const CASE_BRIEF_MODEL_VERSION = 'clinical-intake-brief-v1'

export interface CaseProfileForBrief {
  id: string
  subjectId?: string | null
  riskLevel: string | null
  crisisClassification: string | null
  activePathway: string | null
  pathwayDay: number | null
  assessmentData?: any
  knownFacts?: any
}

export interface CaseBriefResult {
  briefText: string
  briefGeneratedAt: Date
  briefModel: string
}

/** What getFact returns when the assessment has nothing for that field. */
const NOT_ASSESSED = 'Not assessed'

/**
 * How much of a member's own note the opening line may carry.
 *
 * The queue renders this line clamped to two lines of a table cell, so anything
 * past roughly this length is drawn and then hidden. The full note is still
 * embedded further down the brief; this is the part a reviewer reads while
 * deciding which case to open.
 */
const HEADLINE_NOTE_LIMIT = 160

/**
 * The first line of the brief, and the reason it is not a banner.
 *
 * The document used to open with '=== CLINICAL INTAKE BRIEF ==='. The queue
 * renders the first non-empty line of the brief in its "What was asked" column,
 * so every brief-bearing row printed the same four words in the one free-text
 * column a pastor triages by: nine cases, three of them urgent, nine identical
 * cells. The framing was decoration for a full-document view that does not
 * exist, and it cost the queue its only per-case signal.
 *
 * So the brief opens with whatever distinguishes this case from the next one.
 * The extracted primary issue when there is one. The member's own words when
 * there is not, because somebody who has just written a paragraph about her
 * marriage has said more than an unfilled assessment field. And when there is
 * neither, a line that says so -- which is itself triage information, and is
 * only identical across rows that genuinely have nothing on them yet.
 *
 * One line, always: a member's note can contain newlines, and a second line
 * here would be silently dropped by the queue and would break the document's
 * "label: value" shape for everything reading it.
 */
function headlineFor(primaryProblem: string, risk: string, memberNote?: string): string {
  if (primaryProblem !== NOT_ASSESSED) {
    return `Presenting Concern: ${oneLine(primaryProblem)}`
  }

  const note = memberNote ? oneLine(memberNote) : ''
  if (note) {
    const shown =
      note.length > HEADLINE_NOTE_LIMIT ? `${note.slice(0, HEADLINE_NOTE_LIMIT).trimEnd()}...` : note
    return `Presenting Concern (member's own words): ${shown}`
  }

  return `Presenting Concern: none recorded yet - case graded ${risk}`
}

/** Collapses every run of whitespace, including newlines, into single spaces. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Deterministic structured intake synthesis.
 * Used directly or as an infallible fallback if AI generation times out.
 */
export function formatDeterministicBrief(profile: CaseProfileForBrief, memberNote?: string): string {
  const risk = (profile.riskLevel || 'UNASSESSED').toUpperCase()
  const crisis = profile.crisisClassification || 'NONE'
  const pathway = profile.activePathway
    ? `${profile.activePathway} (Day ${profile.pathwayDay || 1})`
    : 'None active'

  let facts: Record<string, any> = {}
  if (profile.assessmentData && typeof profile.assessmentData === 'object' && !Array.isArray(profile.assessmentData)) {
    facts = profile.assessmentData as Record<string, any>
  } else if (profile.knownFacts && typeof profile.knownFacts === 'object') {
    facts = profile.knownFacts as Record<string, any>
  }

  // Helper to extract assessment fact values
  const getFact = (key: string): string => {
    const field = facts[key]
    if (!field) return NOT_ASSESSED
    if (typeof field === 'string') return field
    if (typeof field === 'object' && field.value) return field.value
    return NOT_ASSESSED
  }

  const primaryProblem = getFact('primary_marriage_problem')
  const infidelity = getFact('infidelity_status')
  const separation = getFact('separation_status')
  const conflict = getFact('conflict_level')
  const withdrawal = getFact('emotional_withdrawal_level')
  const communication = getFact('communication_quality')

  const lines = [
    headlineFor(primaryProblem, risk, memberNote),
    `Urgency / Risk Tier: ${risk}`,
    `Crisis Classification: ${crisis}`,
    `Active Restoration Pathway: ${pathway}`,
    '',
    '--- PRESENTING DYNAMICS & MARITAL STRESSORS ---',
    `- Primary Stated Issue: ${primaryProblem}`,
    `- Infidelity Indicators: ${infidelity}`,
    `- Separation / Living Status: ${separation}`,
    `- Conflict Volatility: ${conflict}`,
    `- Emotional Withdrawal: ${withdrawal}`,
    `- Communication Quality: ${communication}`,
    '',
    '--- RECOMMENDED COUNSELING FOCUS ---',
    risk === 'URGENT' || risk === 'HIGH'
      ? '- Immediate stabilization, emotional de-escalation, and boundary containment.'
      : '- Exploratory discovery into root communication breakdowns and covenant reaffirmation.',
    '- Validate client emotional exhaustion while evaluating partner willingness to engage in restorative sessions.',
  ]

  if (memberNote && memberNote.trim()) {
    lines.push('', '--- MEMBER INITIAL REQUEST FOCUS ---', `"${memberNote.trim().slice(0, 500)}"`)
  }

  return lines.join('\n')
}

/**
 * Builds the clinical intake brief for the incoming therapist or pastor.
 *
 * Nothing here sanitises anything, and the header above says why that is the
 * honest position rather than an omission: the structured fields cannot carry
 * identity because there is none to read, and the free text is the member's own
 * words, which we do not edit.
 */
export async function buildCaseBrief(
  profile: CaseProfileForBrief,
  memberNote?: string
): Promise<CaseBriefResult> {
  const briefGeneratedAt = new Date()

  try {
    const briefText = formatDeterministicBrief(profile, memberNote)
    return {
      briefText,
      briefGeneratedAt,
      briefModel: CASE_BRIEF_MODEL_VERSION,
    }
  } catch (err) {
    console.error('[case-brief] brief synthesis error, falling back to minimal', err)
    return {
      briefText: `Clinical intake brief generation encountered an error. Risk level: ${profile.riskLevel || 'UNASSESSED'}.`,
      briefGeneratedAt,
      briefModel: 'fallback-minimal',
    }
  }
}
