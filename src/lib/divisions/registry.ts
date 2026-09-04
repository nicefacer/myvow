/**
 * The product roadmap, as types rather than a document.
 *
 * Only marriage_family is LIVE. The rest are declared so the shape is fixed
 * and adding one later is data entry, and are refused at runtime so a
 * half-built division cannot be reached by guessing a query parameter.
 *
 * This does NOT replace the safety perimeter. guardChatRequest in
 * src/lib/chat-guard.ts still runs, in its existing order -- rate limit,
 * length, safety, firewall. The registry only says which safety priority and
 * compliance regime a division carries; it enforces nothing by itself.
 *
 * No RAG code, no vector stores, no per-division prompts live here. Divisions
 * 2-12 are milestones, and scaffolding with no caller is debt, not progress.
 */

export type DivisionStatus = 'LIVE' | 'PLANNED'

export type SafetyPriority =
  | 'DOMESTIC_VIOLENCE'
  | 'SELF_HARM'
  | 'MANDATORY_REPORT'
  | 'IDENTITY_VALIDATION'
  | 'SENTIMENT_DROPOFF'
  | 'RELAPSE'
  | 'OPSEC'
  | 'HERESY_CHECK'
  | 'SECULAR_REINTERPRETATION'
  | 'NON_MEDICAL_DIAGNOSIS'
  | 'CULTURAL_TABOO'
  | 'PARTISAN_NEUTRALITY'

export interface Division {
  id: string
  title: string
  /** Product version that ships it. */
  version: string
  compliance: string[]
  safetyPriority: SafetyPriority
  status: DivisionStatus
}

export const DIVISIONS: readonly Division[] = [
  {
    id: 'marriage_family',
    title: 'Marriage, Family & Domestic Triage',
    version: '1.0',
    compliance: ['HIPAA'],
    safetyPriority: 'DOMESTIC_VIOLENCE',
    status: 'LIVE',
  },
  {
    id: 'youth_mental_health',
    title: 'Youth Mental Health',
    version: '2.0',
    compliance: ['COPPA'],
    safetyPriority: 'SELF_HARM',
    status: 'PLANNED',
  },
  {
    id: 'school_counseling',
    title: 'School Counseling',
    version: '2.0',
    compliance: ['FERPA'],
    safetyPriority: 'MANDATORY_REPORT',
    status: 'PLANNED',
  },
  {
    id: 'sports_performance',
    title: 'Sports & Performance Psychology',
    version: '2.0',
    compliance: ['General data privacy'],
    safetyPriority: 'IDENTITY_VALIDATION',
    status: 'PLANNED',
  },
  {
    id: 'grief_crisis_trauma',
    title: 'Grief, Crisis & Trauma',
    version: '3.0',
    compliance: ['HIPAA'],
    safetyPriority: 'SENTIMENT_DROPOFF',
    status: 'PLANNED',
  },
  {
    id: 'addiction_recovery',
    title: 'Addiction & Recovery',
    version: '3.0',
    compliance: ['42 CFR Part 2'],
    safetyPriority: 'RELAPSE',
    status: 'PLANNED',
  },
  {
    id: 'military_counseling',
    title: 'Military Counseling',
    version: '3.0',
    compliance: ['FedRAMP'],
    safetyPriority: 'OPSEC',
    status: 'PLANNED',
  },
  {
    id: 'biblical_counseling',
    title: 'Biblical Counseling & Spiritual Formation',
    version: '4.0',
    compliance: ['Denominational neutrality'],
    safetyPriority: 'HERESY_CHECK',
    status: 'PLANNED',
  },
  {
    id: 'christian_psychology',
    title: 'Christian Psychology',
    version: '4.0',
    compliance: ['State licensure verification'],
    safetyPriority: 'SECULAR_REINTERPRETATION',
    status: 'PLANNED',
  },
  {
    id: 'perinatal_support',
    title: 'Perinatal Support & Wellness',
    version: '4.0',
    compliance: ['HIPAA', 'FDA software boundary'],
    safetyPriority: 'NON_MEDICAL_DIAGNOSIS',
    status: 'PLANNED',
  },
  {
    id: 'multicultural_localization',
    title: 'Multicultural Global Localization',
    version: '5.0',
    compliance: ['GDPR', 'Local data sovereignty'],
    safetyPriority: 'CULTURAL_TABOO',
    status: 'PLANNED',
  },
  {
    id: 'ethics_advocacy',
    title: 'Ethics & Advocacy',
    version: '5.0',
    compliance: ['Legal disclaimer injection'],
    safetyPriority: 'PARTISAN_NEUTRALITY',
    status: 'PLANNED',
  },
] as const

/**
 * Resolves a division, refusing anything not shipped.
 *
 * The refusal names the version so the error explains itself: several planned
 * divisions carry compliance obligations this codebase has not built, and
 * reaching one early would mean handling a minor's data with no verifiable
 * parental consent, or substance-use records outside a closed partition.
 */
export function requireLiveDivision(id: string): Division {
  const division = DIVISIONS.find((d) => d.id === id)
  if (!division) throw new Error(`Unknown division: ${id}`)
  if (division.status !== 'LIVE') {
    throw new Error(`Division ${id} is not yet activated; it ships in version ${division.version}.`)
  }
  return division
}
