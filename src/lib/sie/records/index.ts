/**
 * The passage knowledge base, assembled and indexed.
 *
 * Records are TypeScript data rather than database rows, deliberately. They
 * are reviewed content with safety consequences, so they belong under code
 * review and in version control where a change to a contraindication shows
 * up in a diff. Verse TEXT lives in the database; what a passage means and
 * when it must not be used lives here.
 *
 * Pure: no database, no network, no clock.
 */
import type { PassageRecord, TopicId } from '@/lib/sie/types'
import { COVENANT_RECORDS } from '@/lib/sie/records/covenant'
import { RELATING_RECORDS } from '@/lib/sie/records/relating'
import { CRISIS_RECORDS } from '@/lib/sie/records/crisis'
import { HOUSEHOLD_RECORDS } from '@/lib/sie/records/household'
import { FORMATION_RECORDS } from '@/lib/sie/records/formation'

export const PASSAGE_RECORDS: PassageRecord[] = [
  ...COVENANT_RECORDS,
  ...RELATING_RECORDS,
  ...CRISIS_RECORDS,
  ...HOUSEHOLD_RECORDS,
  ...FORMATION_RECORDS,
]

const BY_ID = new Map(PASSAGE_RECORDS.map((r) => [r.id, r]))

const BY_TOPIC = ((): Map<TopicId, PassageRecord[]> => {
  const map = new Map<TopicId, PassageRecord[]>()
  for (const record of PASSAGE_RECORDS) {
    for (const topic of record.topics) {
      const list = map.get(topic)
      if (list) list.push(record)
      else map.set(topic, [record])
    }
  }
  return map
})()

const BY_CITATION = new Map(PASSAGE_RECORDS.map((r) => [r.citation.toLowerCase(), r]))

export function recordById(id: string): PassageRecord | undefined {
  return BY_ID.get(id)
}

export function recordsForTopic(topic: TopicId): PassageRecord[] {
  return BY_TOPIC.get(topic) ?? []
}

/**
 * The record for a citation, if the engine knows this passage.
 *
 * Returns undefined for a verse that exists in the corpus but has no
 * knowledge record. That is a normal outcome and the caller must treat it
 * as one: the corpus holds 31,000 verses and the knowledge base covers a
 * few dozen, so "no record" means "not curated", never "not scripture".
 */
export function recordForCitation(citation: string): PassageRecord | undefined {
  return BY_CITATION.get(citation.trim().toLowerCase())
}

/** Every citation the knowledge base covers, canonical form, sorted. */
export function curatedCitations(): string[] {
  return PASSAGE_RECORDS.map((r) => r.citation).sort()
}
