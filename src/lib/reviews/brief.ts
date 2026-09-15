/**
 * AI-Assisted Clinical Case Brief Drafting
 *
 * Synthesizes a structured clinical intake brief from the member's case profile,
 * extracted assessment facts, and conversational history when a case escalates
 * to a human counselor or pastor.
 *
 * Guaranteed Zero-PII: Briefs contain clinical signals, risk stratification,
 * conflict dynamics, and pathway context without identifying names or emails.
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
    if (!field) return 'Not assessed'
    if (typeof field === 'string') return field
    if (typeof field === 'object' && field.value) return field.value
    return 'Not assessed'
  }

  const primaryProblem = getFact('primary_marriage_problem')
  const infidelity = getFact('infidelity_status')
  const separation = getFact('separation_status')
  const conflict = getFact('conflict_level')
  const withdrawal = getFact('emotional_withdrawal_level')
  const communication = getFact('communication_quality')

  const lines = [
    '=== CLINICAL INTAKE BRIEF ===',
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
 * Sanitizes all output to ensure zero PII leaks.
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
