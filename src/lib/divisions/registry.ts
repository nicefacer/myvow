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

  // --- Build blueprint ---------------------------------------------------
  // What it would take to activate this division. Structured data rather than
  // a document, so the protected roadmap page and the code cannot drift apart.

  /** Where the RAG corpus comes from. */
  dataSources: string[]
  /** The guardrail this division turns on, and what it does. */
  guardrail: string
  /** Tables and columns the division needs that do not exist yet. */
  schemaExtensions: string[]
}

export const DIVISIONS: readonly Division[] = [
  {
    id: 'marriage_family',
    title: 'Marriage, Family & Domestic Triage',
    version: '1.0',
    compliance: ['HIPAA'],
    safetyPriority: 'DOMESTIC_VIOLENCE',
    status: 'LIVE',
    dataSources: [
        'Christian Classics Ethereal Library (CCEL), public-domain theology',
        'Focus on the Family — data-sharing partnership',
        'Harvard Dataverse — clinical relationship metrics',
      ],
    guardrail:
      'Domestic Violence Action Vector. Physical-danger tokens freeze the UI and deploy the localized safety hotline interface.',
    schemaExtensions: [
        'marriage_milestone_ledger — progress through pre-marital and restoration courses',
      ],
  },
  {
    id: 'youth_mental_health',
    title: 'Youth Mental Health',
    version: '2.0',
    compliance: ['COPPA'],
    safetyPriority: 'SELF_HARM',
    status: 'PLANNED',
    dataSources: [
        'NIMH Data Archive — open behavioural data',
        'Anonymised youth ministry curriculum sets',
      ],
    guardrail:
      'Self-harm and suicidal-ideation hardcoded intercept loop. Any expression triggers an un-bypassable crisis screen.',
    schemaExtensions: [
        'parental_consent_logs — verifiable consent, not a checkbox',
        'Decouple minor accounts from real-world identifier tables entirely',
      ],
  },
  {
    id: 'school_counseling',
    title: 'School Counseling',
    version: '2.0',
    compliance: ['FERPA'],
    safetyPriority: 'MANDATORY_REPORT',
    status: 'PLANNED',
    dataSources: [
        'ERIC — educational psychology abstracts',
        'Academic counselling and peer-resilience frameworks',
      ],
    guardrail:
      'Mandatory Reporter Trigger Pipeline. A minor disclosing active guardian abuse is flagged to human supervisors per local jurisdiction.',
    schemaExtensions: [
        'school_district_id on every student-touching table — data must never cross an educational agency boundary',
      ],
  },
  {
    id: 'sports_performance',
    title: 'Sports & Performance Psychology',
    version: '2.0',
    compliance: ['General data privacy'],
    safetyPriority: 'IDENTITY_VALIDATION',
    status: 'PLANNED',
    dataSources: [
        'APA Division 47 — performance mindset abstracts',
        'Fellowship of Christian Athletes public devotionals',
      ],
    guardrail:
      'Identity-in-Christ validation filter. Detects performance-obsession and worth-devaluation tokens and redirects to inherent value.',
    schemaExtensions: [
        'athlete_metric_tags — competition anxiety versus team dynamics context',
      ],
  },
  {
    id: 'grief_crisis_trauma',
    title: 'Grief, Crisis & Trauma',
    version: '3.0',
    compliance: ['HIPAA'],
    safetyPriority: 'SENTIMENT_DROPOFF',
    status: 'PLANNED',
    dataSources: [
        'SAMHSA — trauma-informed care training manuals',
        'Historical pastoral visitation handbooks',
      ],
    guardrail:
      'High-velocity sentiment drop-off detector. Rapid tonal degradation shifts the model to low-stimulus, high-empathy replies and surfaces human counselors.',
    schemaExtensions: [
        'crisis_escalation_queues — millisecond timestamps to measure triage routing',
      ],
  },
  {
    id: 'addiction_recovery',
    title: 'Addiction & Recovery',
    version: '3.0',
    compliance: ['42 CFR Part 2'],
    safetyPriority: 'RELAPSE',
    status: 'PLANNED',
    dataSources: [
        'Public-domain 12-step biblical adaptations (Celebrate Recovery mappings)',
        'Addiction recovery clinical outcome studies',
      ],
    guardrail:
      'Relapse Token Warning Engine. Spots isolation patterns and self-condemnation language and recommends contacting a sponsor.',
    schemaExtensions: [
        'Cryptographically closed partition for all addiction metrics, openable only with explicit single-session user permission',
      ],
  },
  {
    id: 'military_counseling',
    title: 'Military Counseling',
    version: '3.0',
    compliance: ['FedRAMP'],
    safetyPriority: 'OPSEC',
    status: 'PLANNED',
    dataSources: [
        'DTIC — unclassified combat stress and PTSD research',
        'Military chaplaincy guidance manuals',
      ],
    guardrail:
      'OPSEC filter map. Rejects, erases and notifies on deployment locations, troop movements or classified input.',
    schemaExtensions: [
        'service_branch_metadata — match veterans to counselors from the same branch',
      ],
  },
  {
    id: 'biblical_counseling',
    title: 'Biblical Counseling & Spiritual Formation',
    version: '4.0',
    compliance: ['Denominational neutrality'],
    safetyPriority: 'HERESY_CHECK',
    status: 'PLANNED',
    dataSources: [
        'Digital Bible Library',
        'Systematic theology corpora, early church fathers, historical catechisms',
      ],
    guardrail:
      'Theological deviation vector filter. Validates against an isolated embeddings index of the ecumenical creeds and rejects fringe or cultic interpretations.',
    schemaExtensions: [
        "theological_preference_tags — route RAG to the user's own tradition (Catholic, Protestant, Orthodox)",
      ],
  },
  {
    id: 'christian_psychology',
    title: 'Christian Psychology',
    version: '4.0',
    compliance: ['State licensure verification'],
    safetyPriority: 'SECULAR_REINTERPRETATION',
    status: 'PLANNED',
    dataSources: [
        'Society for Christian Psychology journals',
        'Papers integrating psychological science with scripture',
      ],
    guardrail:
      'Secular naturalism re-interpretation layer. Filters clinical inputs through a biblical-worldview middleware, keeping clinical utility and stripping naturalist assumptions.',
    schemaExtensions: [
        'clinical_theological_ontology — map DSM-5 diagnoses to biblical concepts of peace and restoration',
      ],
  },
  {
    id: 'perinatal_support',
    title: 'Perinatal Support & Wellness',
    version: '4.0',
    compliance: ['HIPAA', 'FDA software boundary'],
    safetyPriority: 'NON_MEDICAL_DIAGNOSIS',
    status: 'PLANNED',
    dataSources: [
        'CDC maternal wellness open resources',
        'Post-partum Christian support curricula',
      ],
    guardrail:
      'Non-medical diagnosis filter. Severe post-partum symptoms (e.g. psychosis) force an immediate disclaimer and surface emergency clinical options.',
    schemaExtensions: [
        'perinatal_timeline_trackers — adjust outreach by weeks pre- and post-birth',
      ],
  },
  {
    id: 'multicultural_localization',
    title: 'Multicultural Global Localization',
    version: '5.0',
    compliance: ['GDPR', 'Local data sovereignty'],
    safetyPriority: 'CULTURAL_TABOO',
    status: 'PLANNED',
    dataSources: [
        'World Christian Database',
        'United Bible Societies multi-language scripture',
        'Cultural nuance research databases',
      ],
    guardrail:
      'Localized taboo and cultural policy engine. Adjusts prompt structure by geography to avoid unintentional offence.',
    schemaExtensions: [
        'geo_cluster_routing — each citizen\'s data stored on servers inside their own continent (partly built: see src/lib/residency)',
      ],
  },
  {
    id: 'ethics_advocacy',
    title: 'Ethics & Advocacy',
    version: '5.0',
    compliance: ['Legal disclaimer injection'],
    safetyPriority: 'PARTISAN_NEUTRALITY',
    status: 'PLANNED',
    dataSources: [
        'Historical Christian ethical charters',
        'Bioethics research sets and public justice essays',
      ],
    guardrail:
      'Political and partisan neutrality evaluator. Addresses ethical, spiritual and systemic dimensions of justice without partisan rhetoric.',
    schemaExtensions: [
        'ethical_audit_ledger — trace every sensitive worldview response for board-level QA',
      ],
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
