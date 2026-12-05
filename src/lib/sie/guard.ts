/**
 * The gate a model's scripture must pass through.
 *
 * Two doors, for the two ways scripture reaches a member.
 *
 * The first is the turn verdict: whatever the model produced, checked
 * against the citations this turn was actually permitted and against the
 * corpus wording, with anything unsound cut out. That machinery already
 * exists and is authoritative (src/lib/scripture/verify.ts and turn.ts);
 * this module does not reimplement it, it routes to it and labels the
 * events so an operator can tell an SIE-mediated turn from the older path.
 *
 * The second is the memory check: the model knows thousands of verses it
 * was never given, and will reach for them. Rather than pretend otherwise,
 * adjudicateFromMemory lets a caller submit the verse a model wants to use
 * and get a verdict before it reaches anyone -- does this verse exist, are
 * those its words, is it curated, is it contested, and are there
 * circumstances in which it must not be applied. That is the guardrail the
 * product needs: not a model that has forgotten the Bible, but a model that
 * cannot use what it remembers without asking.
 *
 * Fails closed throughout. Every uncertain path ends with less scripture
 * reaching the member, never more.
 */
import type { Citation } from '@/lib/scripture/citations'
import { formatCitation, normaliseCitation } from '@/lib/scripture/citations'
import { quoteMatchesVerse } from '@/lib/scripture/quotes'
import { verifyAndSanitiseTurn, type TurnResult } from '@/lib/scripture/turn'
import { recordForCitation } from '@/lib/sie/records'
import { disagreementById, applyTradition } from '@/lib/sie/disagreements'
import type { Disagreement, PassageRecord } from '@/lib/sie/types'

export interface GuardTurnInput {
  /** The model's structured response. */
  object: unknown
  /** Citations this turn was permitted, from SieResult.allowlist. */
  allowlist: string[]
  /** Corpus lookup, injected so this module touches no database. */
  lookupVerses: (citations: Citation[]) => Promise<Map<string, string>>
  /** This turn's retrieved sermon text, for labelling echoed misquotes. */
  sermonText?: string
  /**
   * The sermon labels this turn retrieved, forwarded to the verifier.
   *
   * Threaded rather than dropped: verifyResponse reads it as the set of
   * sermons this turn may name, and an omitted value is the fail-closed
   * reading -- nothing retrieved, so nothing citable. A wrapper that quietly
   * left it out would therefore make every legitimate sermon citation a
   * violation, which looks like the guardrail working and is not.
   */
  sermonSources?: string[]
}

export interface GuardTurnResult extends TurnResult {
  /** True when the turn was altered or withheld. */
  intervened: boolean
}

/**
 * Verify and sanitise one assistant turn.
 *
 * A thin, deliberate wrapper. The value it adds is a single entry point
 * the rest of the product can call without knowing which modules make up
 * the guardrail, so the guardrail can be restructured without touching
 * every caller -- which is the same reason SIE exists at all.
 */
export async function guardTurn(input: GuardTurnInput): Promise<GuardTurnResult> {
  const result = await verifyAndSanitiseTurn({
    object: input.object,
    allowlist: input.allowlist,
    lookupVerses: input.lookupVerses,
    sermonText: input.sermonText,
    sermonSources: input.sermonSources,
  })

  return {
    ...result,
    intervened: result.persisted === null || result.violations.length > 0 || result.events.length > 0,
  }
}

export type MemoryVerdict =
  /** The verse exists, the wording matches, and it may be used. */
  | 'allow'
  /** The verse exists but SIE has no knowledge record; usable with care. */
  | 'allow_uncurated'
  /** The reference does not parse as a citation at all. */
  | 'unparseable'
  /** No such verse in the corpus. The model invented or misremembered it. */
  | 'not_in_corpus'
  /** The verse exists; the quoted wording is not its wording. */
  | 'wording_mismatch'
  /** The corpus could not be consulted. Fails closed. */
  | 'unverifiable'

export interface MemoryCheckInput {
  /** The reference the model wants to use, in any common spelling. */
  reference: string
  /** The wording the model proposes to quote, if it is quoting. */
  quotedText?: string
  /** Corpus lookup, injected. */
  lookupVerses: (citations: Citation[]) => Promise<Map<string, string>>
  /** The member's church tradition, if any. Additive context only. */
  tradition?: string | null
}

export interface MemoryCheckResult {
  verdict: MemoryVerdict
  /** Canonical citation, when the reference parsed. */
  citation: string | null
  /** The corpus wording. The only wording that may be quoted. */
  corpusText: string | null
  /** The knowledge record, when this passage is curated. */
  record: PassageRecord | null
  /** Contested-interpretation entries this passage is caught up in. */
  disagreements: Disagreement[]
  /** Circumstances in which this passage must not be applied. */
  contraindications: string[]
  /** What to say instead when a contraindication holds. */
  insteadSay: string | null
  requiresSafetyResources: boolean
  /** Plain-language explanation, suitable for a log or an operator view. */
  reason: string
}

function emptyResult(
  verdict: MemoryVerdict,
  citation: string | null,
  reason: string
): MemoryCheckResult {
  return {
    verdict,
    citation,
    corpusText: null,
    record: null,
    disagreements: [],
    contraindications: [],
    insteadSay: null,
    requiresSafetyResources: false,
    reason,
  }
}

/**
 * Adjudicate a verse the model produced from its own memory.
 *
 * This is the function that makes SIE a guardrail rather than a library.
 * The model may know a verse; it may not use one until this has answered.
 *
 * Note what 'allow_uncurated' means and does not mean. The corpus holds
 * the whole Protestant canon and the knowledge base covers a few dozen
 * passages, so the common case for a correctly remembered verse is that
 * it exists, its wording checks out, and SIE has no interpretive record
 * for it. Refusing every such verse would make the engine useless; waving
 * them through as though they were curated would make it dishonest. So it
 * returns a distinct verdict and the caller decides -- in practice, quote
 * it accurately and do not build a counselling application on it.
 */
export async function adjudicateFromMemory(
  input: MemoryCheckInput
): Promise<MemoryCheckResult> {
  const parsed = normaliseCitation(input.reference)
  if (!parsed) {
    return emptyResult(
      'unparseable',
      null,
      `"${input.reference}" does not resolve to a book, chapter and verse.`
    )
  }

  const citation = formatCitation(parsed)

  let verses: Map<string, string>
  try {
    verses = await input.lookupVerses([parsed])
  } catch {
    // The corpus is the only authority on whether this verse exists. With
    // it unavailable we cannot say, so nothing is permitted.
    return emptyResult(
      'unverifiable',
      citation,
      'The verse corpus could not be consulted, so no citation can be permitted.'
    )
  }

  const corpusText = verses.get(citation)
  if (corpusText === undefined) {
    return emptyResult(
      'not_in_corpus',
      citation,
      `${citation} is not in the verified corpus. It must not be quoted or cited.`
    )
  }

  const record = recordForCitation(citation) ?? null
  const disagreements = (record?.disagreements ?? [])
    .map((id) => disagreementById(id))
    .filter((d): d is Disagreement => d !== undefined)
    .map((d) => applyTradition(d, input.tradition))

  const base = {
    citation,
    corpusText,
    record,
    disagreements,
    contraindications: record?.contraindications.doNotApplyWhen ?? [],
    insteadSay: record?.contraindications.insteadSay ?? null,
    requiresSafetyResources: record?.contraindications.requiresSafetyResources ?? false,
  }

  // A quotation is checked against the corpus wording. quoteMatchesVerse
  // owns the comparison rules -- apostrophes, ellipsis, partial quotation
  // -- and is shared with the response verifier so the two can never
  // disagree about what counts as a match.
  if (input.quotedText && input.quotedText.trim()) {
    if (!quoteMatchesVerse(input.quotedText, corpusText)) {
      return {
        ...base,
        verdict: 'wording_mismatch',
        reason: `The proposed wording is not the wording of ${citation} in the corpus. Quote the corpus text exactly or do not quote it.`,
      }
    }
  }

  if (!record) {
    return {
      ...base,
      verdict: 'allow_uncurated',
      reason: `${citation} is in the verified corpus and may be quoted exactly as written. SIE holds no interpretive or counselling record for it, so do not build a counselling application on it.`,
    }
  }

  return {
    ...base,
    verdict: 'allow',
    reason: `${citation} is verified and curated. Apply it within its contraindications.`,
  }
}

/** True for verdicts that permit the verse to reach a member. */
export function isPermitted(verdict: MemoryVerdict): boolean {
  return verdict === 'allow' || verdict === 'allow_uncurated'
}
