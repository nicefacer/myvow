/**
 * Puts a cut argument back together.
 *
 * The chunker cuts a sermon into passages small enough to embed well, which
 * means a long point gets cut in the middle even when every cut lands on a
 * sentence. Retrieval then matches ONE of those passages -- so what reaches
 * the answer is half an argument, with the claim in the retrieved half and the
 * verse that grounds it in the half next door.
 *
 * Every passage records the span it occupies in the whitespace-normalised
 * transcript and whether its argument continues either side of it. That is
 * enough to walk out from a hit to the whole point and rejoin the text, with
 * nothing lost and nothing said twice. Rejoining is arithmetic on the spans,
 * not string matching: the parts overlap by design, and guessing where the
 * overlap starts by searching for it would be wrong exactly when a preacher
 * repeats a phrase, which preachers do constantly.
 *
 * Nothing here reads the transcript. The stored passages already hold the
 * text, so making a passage whole costs no decryption of a sermon's
 * encryptedTranscript, and so the scripture screening a passage has already
 * passed still applies to every character handed on.
 */
import { CHUNK_MAX_CHARS } from './chunking'

/** What stitching needs from a passage: its text and where it came from. */
export interface StitchablePart {
  ordinal: number
  content: string
  charStart: number
  charEnd: number
  continuesPrev: boolean
  continuesNext: boolean
}

/**
 * How much stitched text one hit may contribute, in characters.
 *
 * A bound, not a target. Without one, a sermon preached as a single unbroken
 * paragraph would stitch end to end and one hit would carry the whole
 * transcript into a prompt. Roughly two passages' worth either side of the
 * retrieved one is enough to restore an argument.
 */
export const STITCH_MAX_CHARS = CHUNK_MAX_CHARS * 2

/**
 * Joins parts into one passage, dropping the overlap between them.
 *
 * Parts may arrive in any order and may be contained in one another; the
 * result reads from the earliest span to the latest. Where two parts do not
 * touch, a single space is written between them, which is the separator the
 * normalised transcript had.
 */
export function stitchPassages(parts: StitchablePart[]): string {
  if (parts.length === 0) return ''

  const sorted = [...parts].sort((a, b) => a.charStart - b.charStart || a.charEnd - b.charEnd)
  let out = sorted[0].content
  let end = sorted[0].charEnd

  for (let i = 1; i < sorted.length; i += 1) {
    const part = sorted[i]
    // Already covered by what has been written.
    if (part.charEnd <= end) continue

    if (part.charStart > end) {
      // The characters between were whitespace in the original, collapsed to
      // the single space the normalised transcript holds.
      out += ` ${part.content}`
    } else {
      // Overlapping: write only the tail that has not been written yet.
      out += part.content.slice(end - part.charStart)
    }
    end = part.charEnd
  }

  return out
}

/**
 * The run of passages that together hold the whole argument around `ordinal`.
 *
 * Walks out in both directions for as long as the passages say the argument
 * continues, stopping at a paragraph edge -- where the preacher finished a
 * thought -- and at the budget. The retrieved passage is always included, even
 * when it alone exceeds the budget: returning less than was matched would be
 * worse than returning a long passage.
 */
export function wholeArgument(
  parts: StitchablePart[],
  ordinal: number,
  opts: { maxChars?: number } = {}
): StitchablePart[] {
  const budget = opts.maxChars ?? STITCH_MAX_CHARS
  const byOrdinal = new Map(parts.map((p) => [p.ordinal, p]))
  const seed = byOrdinal.get(ordinal)
  if (!seed) return []

  const run = [seed]
  let used = seed.content.length

  let low = ordinal
  while (byOrdinal.get(low)?.continuesPrev) {
    const prev = byOrdinal.get(low - 1)
    if (!prev || used + prev.content.length > budget) break
    run.unshift(prev)
    used += prev.content.length
    low -= 1
  }

  let high = ordinal
  while (byOrdinal.get(high)?.continuesNext) {
    const next = byOrdinal.get(high + 1)
    if (!next || used + next.content.length > budget) break
    run.push(next)
    used += next.content.length
    high += 1
  }

  return run
}
