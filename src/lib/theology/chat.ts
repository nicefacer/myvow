/**
 * The comparison corpus as a source the assistant reads from.
 *
 * The point of this file, stated plainly because it is the whole reason the
 * feature exists: when a member of a church asks a question on which faithful
 * people genuinely differ, the assistant must answer from CURATED SOURCES
 * rather than from whatever it remembers. A model's own recollection of "the
 * positions on divorce and remarriage" is unsourced, unfalsifiable, and
 * confidently wrong in ways nobody can check. A brief is checkable: every
 * position names somebody who holds it, in a work a reader can go and read.
 *
 * So this returns prompt context or nothing, and the instruction it carries
 * tells the model to use it instead of its own knowledge.
 *
 * When it fires
 * =============
 * Only when a CURATED QUESTION matches what was asked. The corpus decides, not
 * a classifier and not the model: if somebody has catalogued the subject, the
 * assistant gets the catalogue; if nobody has, it gets nothing and answers as
 * it did before. findQuestionForQuery is deliberately conservative -- it needs
 * more than one of the question's own words -- because a brief assembled
 * against the wrong question is more misleading than no brief, every position
 * in it looking authoritative and none of it being about what was asked.
 *
 * Who it fires for
 * ================
 * Church members only, resolved from their own ACTIVE memberships. This is a
 * feature of the church membership system: the material is congregations' and
 * institutions' teaching, published deliberately, and the scope that decides
 * what any one member may read is their churches'. A member of no church gets
 * nothing here.
 *
 * What it must not do
 * ===================
 * It must not turn a person's distress into a seminar. Somebody writing "can I
 * remarry after what my husband did" is not asking for a survey of positions,
 * and the block below says so in as many words: answer them first, and offer
 * the comparison only if they want it. The safety perimeter runs well before
 * this, so a crisis message never reaches here at all.
 */
import { analysePositions, briefCaveats } from '@/lib/theology/analysis'
import { compare } from '@/lib/theology/comparison'
import { buildComparisonGrounding } from '@/lib/theology/grounding'
import { findQuestionForQuery } from '@/lib/theology/questions'
import { scopeForChurchIds } from '@/lib/theology/viewer'
import type { AllowlistSource } from '@/lib/scripture/allowlist'
import type { ComparisonBrief } from '@/lib/theology/types'
import type { ScriptureContext } from '@/lib/scripture/context'

export interface ComparisonChatContext {
  /** The prompt block, already carrying its own instructions. */
  grounding: string
  /**
   * What the scripture allowlist may draw on this turn.
   *
   * Citations only, as `reference` entries, never the verse prose as a body.
   * The brief's verse text comes from the corpus, so allowing its citations is
   * safe; the arguments ABOUT those verses are somebody's reasoning and must
   * not widen what the model may cite.
   */
  allowlistSources: AllowlistSource[]
  /**
   * The source prose this turn put in front of the model.
   *
   * Handed to the verifier so a mis-worded quotation that merely repeats what
   * a published lecture says is labelled as echoing the source rather than
   * read as the model's invention. It is still cut either way.
   */
  sourceText: string
  /** For logging: which curated subject this turn drew on. */
  questionId: string
  questionTitle: string
}

/** How much of a brief may reach one chat turn. */
export const MAX_CHAT_POSITIONS = 5

export interface ComparisonChatInput {
  /** ACTIVE church ids, already resolved. Never from a request. */
  churchIds: string[]
  /** The member's message, after the safety guard has passed it. */
  message: string
  /** Pseudonymous subject token, for the audit row. Never a user id. */
  subjectId?: string | null
  /** Which canon and edition this member reads. Threaded to the screening. */
  scripture: ScriptureContext
}

export async function comparisonContextForChat(
  input: ComparisonChatInput
): Promise<ComparisonChatContext | null> {
  if (input.churchIds.length === 0) return null
  const message = input.message.trim()
  if (!message) return null

  const scope = await scopeForChurchIds(input.churchIds)

  // The corpus decides. No curated question, no comparison -- and no audit
  // row, which is why this runs before compare() rather than letting compare()
  // find the question itself: a turn that drew on nothing should not record
  // that somebody researched something.
  const match = await findQuestionForQuery(scope, message)
  if (!match) return null

  const brief = await compare({
    scope,
    questionId: match.id,
    query: message,
    subjectId: input.subjectId ?? null,
    churchId: input.churchIds[0] ?? null,
    scripture: input.scripture,
    // No embedder: the chat turn already ran its own sermon retrieval for this
    // member's congregation, and a second vector search across the shared
    // corpus would add latency to every turn for material the curated
    // positions already point at.
  })

  if (brief.positions.length === 0) return null

  const bounded = boundForChat(brief)
  const grounding = buildComparisonGrounding(bounded)
  if (!grounding) return null

  return {
    grounding: `${grounding}\n${CHAT_INSTRUCTION}`,
    allowlistSources: allowlistFor(bounded),
    sourceText: sourceTextFor(bounded),
    questionId: match.id,
    questionTitle: bounded.provenance.question?.title ?? '',
  }
}

/**
 * Trims a brief to what one chat turn can carry.
 *
 * A research page can show eight positions; a chat prompt sharing its budget
 * with the system instruction, the assessment memory, the pathway module and
 * the member's own sermon grounding cannot. The analysis is recomputed from
 * the positions that remain rather than carried over, or the brief would
 * report contested passages for positions it no longer shows.
 *
 * The caveats are recomputed too, so a brief trimmed to one position says it
 * is showing one position.
 */
function boundForChat(brief: ComparisonBrief): ComparisonBrief {
  if (brief.positions.length <= MAX_CHAT_POSITIONS) return brief

  const positions = brief.positions.slice(0, MAX_CHAT_POSITIONS)
  const analysis = analysePositions(positions)

  // The caveats are REGENERATED, not carried over and appended to. They are
  // derived from the positions, and one of them names every position with no
  // reachable holder -- so appending to the original list put the labels of
  // the positions this function had just dropped back into the prompt, which
  // a test caught. Anything derived from `positions` has to be recomputed
  // here, or trimming leaks what it trimmed.
  const caveats = [
    ...briefCaveats({
      positions,
      analysis,
      ownMaterialOnly: brief.provenance.ownMaterialOnly,
      sourceCount: brief.sources.length,
      hasEditorialSummary:
        brief.sharedConvictions.length > 0 || brief.openDisagreements.length > 0,
    }),
    `This shows ${MAX_CHAT_POSITIONS} of ${brief.positions.length} curated positions. Say so if the reader is weighing them.`,
  ]

  return { ...brief, positions, analysis, provenance: { ...brief.provenance, caveats } }
}

/**
 * The citations this turn may make, from the brief's verified verses.
 *
 * Only `reference` entries. Passing the verse prose as a `body` would be
 * harmless, since those citations are the same ones -- but passing an
 * ARGUMENT as a body would let a curator's sentence about Matthew 19:9 widen
 * the allowlist with whatever else it happened to mention, which is exactly
 * the kind of quiet widening the allowlist exists to prevent.
 */
function allowlistFor(brief: ComparisonBrief): AllowlistSource[] {
  const citations = new Set<string>()
  for (const verse of brief.scripture) citations.add(verse.citation)
  for (const position of brief.positions) {
    for (const evidence of position.evidence) {
      for (const verse of evidence.verses) citations.add(verse.citation)
    }
  }
  return Array.from(citations).map((reference) => ({ reference }))
}

/** The source prose shown this turn, for the verifier's echo labelling. */
function sourceTextFor(brief: ComparisonBrief): string {
  const parts: string[] = []
  for (const verse of brief.scripture) parts.push(verse.text)
  for (const passage of brief.passages) parts.push(passage.content)
  for (const position of brief.positions) {
    for (const holder of position.holders) {
      if (holder.excerpt) parts.push(holder.excerpt)
    }
  }
  return parts.join('\n')
}

/**
 * The instruction that makes this a source rather than a prompt for recall.
 *
 * Separated from buildComparisonGrounding because that block is shared with
 * the research page, where there is no assistant to instruct and no member in
 * distress to protect. These lines are the chat-specific half.
 */
const CHAT_INSTRUCTION = [
  '',
  'USING THIS IN CONVERSATION:',
  '- Answer about this subject ONLY from the brief above. Do not add positions,',
  '  names, works or arguments from your own knowledge: if it is not in the',
  '  brief, say that the curated sources here do not cover it rather than',
  '  filling the gap yourself.',
  '- If the person is describing their own situation rather than asking a study',
  "  question, answer them as a person first. Do not open with a survey of",
  '  positions. Offer the comparison only if they want it, and say plainly that',
  '  this is a question their elders or minister should walk through with them.',
  '- Name the congregation, college or journal a position comes from when you',
  '  cite it. "Your own church teaches" and "a lecture at another college',
  '  argues" are different claims and must not be blurred.',
  '- You are not the arbiter. If they ask what you think is right, say that',
  '  this is a question faithful people answer differently, set out what each',
  '  side rests on, and point them to their elders or minister.',
].join('\n')
