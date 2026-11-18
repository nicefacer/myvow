/**
 * Which retrieved passages the answer actually used.
 *
 * This exists because of a promise rather than a feature. A contributor's
 * attribution report says "your material was used N times, credited like
 * this". If N counted every passage that reached a prompt, the number would be
 * a lie in the contributor's favour: the grounding block explicitly tells the
 * model to ignore everything irrelevant, and most turns it does. A librarian
 * reading "used 400 times" about a sermon that was quoted twice has been
 * misled by us, which is the exact failure the attribution ledger exists to
 * prevent.
 *
 * So an attribution is recorded only when the finished answer shows evidence
 * of the passage. Two kinds of evidence, either sufficient:
 *
 *   1. the credit line appears, which is what the prompt instructs; or
 *   2. a run of consecutive words from the passage appears verbatim.
 *
 * The test is deliberately conservative and will UNDER-count: a model that
 * paraphrases a passage without crediting it leaves no evidence here, and that
 * use goes unrecorded. Under-counting is the right direction to be wrong in.
 * A contributor who sees fewer uses than really happened is disappointed; one
 * who sees more than really happened has been told something false about how
 * their father's preaching is being handled.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/**
 * Words of a passage that must appear consecutively to count as a quotation.
 *
 * Eight is long enough that ordinary pastoral phrasing ("the covenant of
 * marriage is not a contract") does not match by coincidence, and short enough
 * that a model quoting one clause is still caught.
 */
export const QUOTE_SHINGLE_WORDS = 8

/** Lower-cased, punctuation-stripped, single-spaced. */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface QuotablePassage {
  content: string
  attributedAs: string
}

/**
 * True when the answer shows evidence of this passage.
 *
 * The credit-line check requires the whole line, normalised. A model that
 * printed half a credit line has not credited the contributor as agreed, and
 * counting it would record an attribution that did not happen as it was meant
 * to.
 */
export function wasUsed(answer: string, passage: QuotablePassage): boolean {
  const haystack = normalise(answer)
  if (!haystack) return false

  const credit = normalise(passage.attributedAs)
  if (credit && haystack.includes(credit)) return true

  const words = normalise(passage.content).split(' ').filter(Boolean)
  if (words.length < QUOTE_SHINGLE_WORDS) {
    // Too short to shingle. Require the whole thing, which is the same
    // standard applied more strictly rather than a looser one.
    const whole = words.join(' ')
    return Boolean(whole) && haystack.includes(whole)
  }

  for (let i = 0; i + QUOTE_SHINGLE_WORDS <= words.length; i += 1) {
    if (haystack.includes(words.slice(i, i + QUOTE_SHINGLE_WORDS).join(' '))) return true
  }
  return false
}

/** The subset of hits the answer shows evidence of, in the order given. */
export function usedPassages<T extends QuotablePassage>(answer: string, hits: T[]): T[] {
  if (!answer.trim() || hits.length === 0) return []
  return hits.filter((hit) => wasUsed(answer, hit))
}
