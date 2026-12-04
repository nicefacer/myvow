/**
 * MyVow Scripture Intelligence Engine (SIE) -- public surface.
 *
 * This is the whole API. Everything else in this directory is internal and
 * may be restructured without notice; what callers depend on is here.
 *
 * The engine answers eight questions, and they are the eight
 * responsibilities the product asked for:
 *
 *   scripture retrieval          selectPassages / resolve
 *   verse verification           guardTurn / adjudicateFromMemory
 *   contextual interpretation    PassageRecord.context, rendered by prompt
 *   topic classification         classify
 *   biblical cross-referencing   relatedRecords / expandWith
 *   counselling application      PassageRecord.application
 *   theological disagreement     DISAGREEMENTS / applyTradition
 *   citation generation          buildCitations / formatVerseCitation
 *
 * It knows nothing about any model. No file under src/lib/sie imports a
 * provider SDK, the AI SDK, or anything under src/lib/ai, and a test
 * enforces that. Replacing Qwen with another model is a change to the
 * route that calls resolve(), not a change to anything in here.
 *
 * The only outside dependencies are the verse corpus (src/lib/scripture),
 * which is authoritative and shared, and Prisma underneath it.
 */
import { lookupVerses as corpusLookup, PLATFORM_FALLBACK_TRANSLATION } from '@/lib/scripture/corpus'
import type { Citation } from '@/lib/scripture/citations'
import { classify, touchesSafetyTopics } from '@/lib/sie/topics'
import { selectPassages, MODE_LIMITS } from '@/lib/sie/retrieval'
import { disagreementById, applyTradition } from '@/lib/sie/disagreements'
import { buildContextBlock, allowlistFor } from '@/lib/sie/prompt'
import { buildCitations } from '@/lib/sie/citation'
import { resolveMode, MODES, modeInstruction } from '@/lib/sie/modes'
import type {
  Disagreement,
  ResolvedPassage,
  SieRequest,
  SieResult,
} from '@/lib/sie/types'

export type {
  CounsellingMode,
  Contraindications,
  CounsellingApplication,
  Disagreement,
  InterpretivePosition,
  PassageContext,
  PassageRecord,
  PassageRef,
  ResolvedPassage,
  SieRequest,
  SieResult,
  TopicId,
  TopicMatch,
} from '@/lib/sie/types'

export { classify, touchesSafetyTopics, TOPICS, TOPIC_IDS } from '@/lib/sie/topics'
export { PASSAGE_RECORDS, recordById, recordForCitation, recordsForTopic, curatedCitations } from '@/lib/sie/records'
export { relatedRecords, expandWith, neighbours, danglingReferences } from '@/lib/sie/crossref'
export { DISAGREEMENTS, disagreementById, applyTradition } from '@/lib/sie/disagreements'
export { MODES, DEFAULT_MODE, resolveMode, modeInstruction, SAFETY_FLOOR } from '@/lib/sie/modes'
export { buildCitations, formatVerseCitation, formatRecordAttribution } from '@/lib/sie/citation'
export { buildContextBlock, allowlistFor } from '@/lib/sie/prompt'
export {
  guardTurn,
  adjudicateFromMemory,
  isPermitted,
  type GuardTurnInput,
  type GuardTurnResult,
  type MemoryCheckInput,
  type MemoryCheckResult,
  type MemoryVerdict,
} from '@/lib/sie/guard'
export { validateRecords, recordsMissingFromCorpus, type ValidationIssue } from '@/lib/sie/validate'
export { selectPassages, rank, MODE_LIMITS } from '@/lib/sie/retrieval'

/** Verse-range citations for a record, expanded one verse at a time. */
function citationsForRange(
  book: string,
  chapter: number,
  verse: number,
  endVerse?: number
): Citation[] {
  const last = endVerse ?? verse
  const out: Citation[] = []
  // Bounded so a mis-authored endVerse cannot ask the corpus for thousands
  // of rows. A counselling passage longer than this is a chapter study.
  const cap = Math.min(last, verse + 19)
  for (let v = verse; v <= cap; v += 1) out.push({ book, chapter, verse: v })
  return out
}

export interface ResolveOptions {
  /** Corpus lookup seam. Defaults to the real corpus. */
  lookupVerses?: (citations: Citation[], translation?: string) => Promise<Map<string, string>>
}

/**
 * The main entry point: a member's message in, everything the engine has
 * to say about it out.
 *
 * Fails toward silence. If the corpus cannot be read, the result has no
 * passages, an empty allowlist, and a context block that tells the model
 * plainly that nothing is citable this turn. The member still gets an
 * answer; they do not get unverified scripture.
 *
 * Verse text is attached from the corpus and never from the record, so a
 * passage quoted from a SIE result is by construction the text the
 * verifier will check the model's output against.
 */
export async function resolve(
  request: SieRequest,
  options: ResolveOptions = {}
): Promise<SieResult> {
  const mode = resolveMode(request.mode)
  const translation = request.translation ?? PLATFORM_FALLBACK_TRANSLATION
  const lookup = options.lookupVerses ?? corpusLookup

  const topics = classify(request.text)
  const limit = request.limit ?? MODE_LIMITS[mode]
  const selected = selectPassages(request.text, topics, mode, limit)

  const passages: ResolvedPassage[] = []
  if (selected.length > 0) {
    const wanted: Citation[] = []
    for (const { record } of selected) {
      wanted.push(
        ...citationsForRange(
          record.ref.book,
          record.ref.chapter,
          record.ref.verse,
          record.ref.endVerse
        )
      )
    }

    let verses: Map<string, string>
    try {
      verses = await lookup(wanted, translation)
    } catch (err) {
      // Fail closed: no text means no citable scripture, not scripture
      // without text. A record whose verse we cannot read is a record we
      // cannot let the model quote.
      console.error('[sie] corpus unavailable; no scripture will be offered', err)
      verses = new Map()
    }

    for (const { record, score, rationale } of selected) {
      const rows = citationsForRange(
        record.ref.book,
        record.ref.chapter,
        record.ref.verse,
        record.ref.endVerse
      )
        .map((c) => {
          const citation = `${c.book} ${c.chapter}:${c.verse}`
          const text = verses.get(citation)
          return text === undefined ? null : { citation, text }
        })
        .filter((r): r is { citation: string; text: string } => r !== null)

      // A record with no verse text is dropped entirely rather than
      // offered as a reference the model might quote from memory.
      if (rows.length === 0) continue

      passages.push({ record, verses: rows, rationale, score })
    }
  }

  const disagreements: Disagreement[] = []
  const seenDisagreements = new Set<string>()
  for (const passage of passages) {
    for (const id of passage.record.disagreements) {
      if (seenDisagreements.has(id)) continue
      const entry = disagreementById(id)
      if (!entry) continue
      seenDisagreements.add(id)
      disagreements.push(applyTradition(entry, request.tradition))
    }
  }

  const safetyNotes: string[] = []
  const insteadSay: string[] = []
  let requiresSafetyResources = false
  for (const passage of passages) {
    const c = passage.record.contraindications
    for (const note of c.doNotApplyWhen) {
      if (!safetyNotes.includes(note)) safetyNotes.push(note)
    }
    if (c.insteadSay && !insteadSay.includes(c.insteadSay)) insteadSay.push(c.insteadSay)
    if (c.requiresSafetyResources) requiresSafetyResources = true
  }

  // The member's own words can raise the safety requirement even where no
  // selected passage does. Someone describing being hit must get resources
  // attached whatever scripture happened to rank highest.
  const safetySignalled = touchesSafetyTopics(request.text)
  if (safetySignalled) requiresSafetyResources = true

  const allowlist = allowlistFor(passages.map((p) => p.record))

  const contextBlock = buildContextBlock({
    passages,
    disagreements,
    mode,
    allowlist,
    safetyNotes,
    requiresSafetyResources,
  })

  const citations = buildCitations(
    passages.flatMap((p) =>
      p.verses.map((v) => ({ citation: v.citation, text: v.text, translation }))
    )
  )

  return {
    topics,
    passages,
    disagreements,
    safety: {
      active: safetyNotes.length > 0 || safetySignalled,
      notes: safetyNotes,
      insteadSay,
      requiresSafetyResources,
    },
    allowlist,
    contextBlock,
    citations,
    empty: passages.length === 0,
  }
}

/**
 * The mode instruction plus the engine's context block, ready to be placed
 * in whatever prompt a caller is assembling.
 *
 * Provided so a caller does not have to remember the order, and so the
 * safety floor cannot be separated from the mode by accident.
 */
export function buildPromptSection(result: SieResult, mode: SieRequest['mode']): string {
  const resolved = resolveMode(mode)
  return `${modeInstruction(resolved)}\n\n${result.contextBlock}`
}

/** Member-facing mode metadata, for the UI selector. */
export function modeOptions(): Array<{
  id: string
  label: string
  tagline: string
  description: string
}> {
  return Object.values(MODES).map((m) => ({
    id: m.id,
    label: m.label,
    tagline: m.tagline,
    description: m.description,
  }))
}

export { PLATFORM_FALLBACK_TRANSLATION } from '@/lib/scripture/corpus'
