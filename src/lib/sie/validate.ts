/**
 * Integrity rules the knowledge base must satisfy.
 *
 * These are not style preferences. Each rule below corresponds to a way a
 * record could cause harm in production: a citation that does not resolve
 * means the guardrail will cut the passage after the model has built an
 * answer around it; a missing contraindication on a submission or
 * forgiveness text means the engine will hand a model the exact verse an
 * abuser would choose, with nothing attached.
 *
 * Run as a unit test over the static records, and again at seed time
 * against the live corpus for the parts that need the database.
 *
 * Pure: no database, no network, no clock. The corpus check takes the set
 * of known citations as an argument.
 */
import type { PassageRecord } from '@/lib/sie/types'
import { PASSAGE_RECORDS } from '@/lib/sie/records'
import { DISAGREEMENTS } from '@/lib/sie/disagreements'
import { danglingReferences } from '@/lib/sie/crossref'
import { TOPIC_IDS } from '@/lib/sie/topics'
import { formatCitation, normaliseCitation } from '@/lib/scripture/citations'

export interface ValidationIssue {
  recordId: string
  rule: string
  detail: string
}

/**
 * Topics whose records must carry at least one contraindication and the
 * safety-resources flag.
 *
 * Chosen because these are the categories where misapplied scripture has a
 * documented history of keeping people in danger. A record in one of these
 * topics with an empty doNotApplyWhen is a bug, not an authoring style.
 */
const SAFETY_CRITICAL_TOPICS = new Set([
  'separation',
  'infidelity',
  'intimacy',
  'forgiveness',
])

export function validateRecords(records: readonly PassageRecord[] = PASSAGE_RECORDS): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const seenIds = new Set<string>()
  const seenCitations = new Set<string>()
  const disagreementIds = new Set(DISAGREEMENTS.map((d) => d.id))

  for (const record of records) {
    const add = (rule: string, detail: string) =>
      issues.push({ recordId: record.id, rule, detail })

    if (seenIds.has(record.id)) add('unique_id', 'duplicate record id')
    seenIds.add(record.id)

    if (seenCitations.has(record.citation)) {
      add('unique_citation', `duplicate citation ${record.citation}`)
    }
    seenCitations.add(record.citation)

    // The citation string must agree with the structured ref, or retrieval
    // and verification will disagree about which verse this record is for.
    const parsed = normaliseCitation(record.citation)
    if (!parsed) {
      add('citation_parses', `citation does not parse: ${record.citation}`)
    } else {
      const expected = formatCitation({
        book: record.ref.book,
        chapter: record.ref.chapter,
        verse: record.ref.verse,
      })
      if (formatCitation(parsed) !== expected) {
        add(
          'citation_matches_ref',
          `citation ${record.citation} does not match ref ${expected}`
        )
      }
    }

    if (record.ref.chapter < 1) add('valid_ref', 'chapter must be positive')
    if (record.ref.verse < 1) add('valid_ref', 'verse must be positive')
    if (record.ref.endVerse !== undefined && record.ref.endVerse < record.ref.verse) {
      add('valid_ref', 'endVerse precedes verse')
    }

    if (!record.topics.includes(record.primaryTopic)) {
      add('primary_topic_listed', 'primaryTopic is not in topics')
    }
    for (const topic of record.topics) {
      if (!TOPIC_IDS.includes(topic)) add('known_topic', `unknown topic ${topic}`)
    }

    if (!record.context.historical.trim()) add('has_context', 'historical context empty')
    if (!record.context.literary.trim()) add('has_context', 'literary context empty')
    if (!record.context.immediate.trim()) add('has_context', 'immediate context empty')

    for (const note of record.context.originalLanguage ?? []) {
      if (!note.term.trim() || !note.gloss.trim() || !note.significance.trim()) {
        add('original_language_complete', `incomplete note for ${note.term}`)
      }
      // Transliteration is a repository convention; a stray Greek or
      // Hebrew character here would also break the ASCII-only prompt path.
      if (/[^\x00-\x7F]/.test(`${note.term}${note.gloss}${note.significance}`)) {
        add('ascii_only', `non-ASCII in original-language note ${note.term}`)
      }
    }

    if (!record.application.principle.trim()) add('has_application', 'principle empty')
    if (!record.application.relevance.trim()) add('has_application', 'relevance empty')
    if (record.application.interventions.length === 0) {
      add('has_application', 'no interventions')
    }

    if (!record.contraindications.insteadSay.trim()) {
      add('has_contraindications', 'insteadSay empty')
    }
    if (record.contraindications.doNotApplyWhen.length === 0) {
      add('has_contraindications', 'no contraindications listed')
    }

    if (SAFETY_CRITICAL_TOPICS.has(record.primaryTopic)) {
      if (!record.contraindications.requiresSafetyResources) {
        add(
          'safety_critical_resources',
          `${record.primaryTopic} record must require safety resources`
        )
      }
    }

    for (const id of record.disagreements) {
      if (!disagreementIds.has(id)) add('known_disagreement', `unknown disagreement ${id}`)
    }

    if (!record.attribution.textSource.trim() || !record.attribution.authoredBy.trim()) {
      add('has_attribution', 'attribution incomplete')
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(record.attribution.reviewedAt)) {
      add('has_attribution', `reviewedAt is not a date: ${record.attribution.reviewedAt}`)
    }

    if (/[^\x00-\x7F]/.test(JSON.stringify(record))) {
      add('ascii_only', 'record contains non-ASCII characters')
    }
  }

  for (const { from, to } of danglingReferences()) {
    issues.push({
      recordId: from,
      rule: 'crossref_resolves',
      detail: `cross-reference to unknown record ${to}`,
    })
  }

  return issues
}

/**
 * Records whose citation the verse corpus cannot vouch for.
 *
 * The caller supplies the citations the corpus actually holds, because
 * this module does not touch the database. A record failing this check
 * would be curated knowledge about a verse that does not exist, which is
 * precisely the thing the guardrail exists to catch -- and catching it at
 * seed time is much better than catching it mid-conversation.
 */
export function recordsMissingFromCorpus(
  knownCitations: Iterable<string>,
  records: readonly PassageRecord[] = PASSAGE_RECORDS
): string[] {
  const known = new Set(Array.from(knownCitations).map((c) => c.toLowerCase()))
  return records
    .filter((r) => !known.has(r.citation.toLowerCase()))
    .map((r) => r.citation)
    .sort()
}
