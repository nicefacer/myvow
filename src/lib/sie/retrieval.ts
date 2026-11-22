/**
 * Choosing which passages a turn may use.
 *
 * Ranking is explicit and inspectable rather than embedding-based, for the
 * same reason classification is lexical: a counsellor or reviewer must be
 * able to ask why a particular verse was put in front of a member in
 * crisis and get an answer that is not a cosine distance.
 *
 * Returning nothing is a first-class outcome. A member describing their
 * day does not need scripture produced at them, and an engine that always
 * finds four passages will reliably find four bad ones.
 *
 * Pure: no database, no network, no clock. Verse text is attached by the
 * caller, which is the only part that needs the corpus.
 */
import type { PassageRecord, TopicMatch, CounsellingMode } from '@/lib/sie/types'
import { PASSAGE_RECORDS, recordsForTopic } from '@/lib/sie/records'
import { expandWith } from '@/lib/sie/crossref'
import { normaliseForMatching } from '@/lib/sie/topics'

export interface ScoredRecord {
  record: PassageRecord
  score: number
  rationale: string
}

/**
 * How many passages each mode wants.
 *
 * CLINICAL is not zero. The engine still retrieves, because the member may
 * ask a direct question about a verse and because the safety layer needs
 * the contraindications even when no scripture is quoted. What differs is
 * what the mode instruction tells the model to do with them.
 */
export const MODE_LIMITS: Record<CounsellingMode, number> = {
  CLINICAL: 1,
  BIBLICAL: 4,
  INTEGRATED: 3,
}

/** Points for a record whose primary topic is the strongest match. */
const PRIMARY_TOPIC_WEIGHT = 5
/** Points for a record that merely lists the topic. */
const SECONDARY_TOPIC_WEIGHT = 2
/** Points per distinct keyword found in the member's words. */
const KEYWORD_WEIGHT = 2

function keywordHits(record: PassageRecord, haystack: string): string[] {
  const hits: string[] = []
  for (const keyword of record.keywords) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i').test(haystack)) {
      hits.push(keyword)
    }
  }
  return hits
}

/**
 * Rank the knowledge base against one member message.
 *
 * Topic matches are supplied rather than recomputed so that the caller's
 * classification and this ranking can never disagree about what the
 * message was about.
 */
export function rank(
  text: string,
  topics: TopicMatch[],
  options: { limit?: number; records?: readonly PassageRecord[] } = {}
): ScoredRecord[] {
  const limit = options.limit ?? 3
  const pool = options.records ?? PASSAGE_RECORDS
  if (topics.length === 0) return []

  const haystack = normaliseForMatching(text)
  const topTopic = topics[0].topic
  const topicScores = new Map(topics.map((t) => [t.topic, t.score]))

  const scored: ScoredRecord[] = []

  for (const record of pool) {
    let score = 0
    const reasons: string[] = []

    for (const [topic, topicScore] of topicScores) {
      if (record.primaryTopic === topic) {
        // Normalised by position: a record whose primary topic is the
        // member's strongest topic should beat one that merely shares a
        // weaker topic, regardless of the raw lexicon counts.
        const weight = topic === topTopic ? PRIMARY_TOPIC_WEIGHT : PRIMARY_TOPIC_WEIGHT - 2
        score += weight
        reasons.push(`primary topic ${topic}`)
      } else if (record.topics.includes(topic)) {
        score += SECONDARY_TOPIC_WEIGHT
        reasons.push(`also covers ${topic}`)
      }
      // Topic strength contributes a little, so a message dense in one
      // topic's vocabulary pulls that topic's records up.
      if (record.topics.includes(topic)) score += Math.min(topicScore, 3) * 0.5
    }

    const hits = keywordHits(record, haystack)
    if (hits.length > 0) {
      score += hits.length * KEYWORD_WEIGHT
      reasons.push(`matched ${hits.slice(0, 3).join(', ')}`)
    }

    if (score > 0) {
      scored.push({
        record,
        score,
        rationale: reasons.join('; '),
      })
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id))
    .slice(0, limit)
}

/**
 * Ranked passages plus the cross-referenced passages that qualify them.
 *
 * The qualifying passage is the point. A member asking about forgiving a
 * spouse who keeps repeating the same harm should not be handed Matthew
 * 18:22 alone; Luke 17:3 is cross-referenced from it and is what keeps the
 * answer honest. One slot of the limit is reserved for that, so a
 * qualifier is never crowded out by a fourth similar passage.
 */
export function selectPassages(
  text: string,
  topics: TopicMatch[],
  mode: CounsellingMode,
  limit?: number
): ScoredRecord[] {
  const target = limit ?? MODE_LIMITS[mode]
  if (target <= 0) return []

  // Reserve one slot for a qualifier whenever there is room for more than
  // one passage at all.
  const directTarget = target > 1 ? target - 1 : target
  const direct = rank(text, topics, { limit: directTarget })
  if (direct.length === 0) return []
  if (direct.length >= target) return direct.slice(0, target)

  const expansions = expandWith(
    direct.map((d) => d.record.id),
    target - direct.length
  )

  return [
    ...direct,
    ...expansions.map((record) => ({
      record,
      score: 0,
      rationale: 'cross-referenced qualifier for a selected passage',
    })),
  ].slice(0, target)
}
