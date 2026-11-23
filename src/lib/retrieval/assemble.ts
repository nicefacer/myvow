/**
 * Assembly: choose the passages the answer will be grounded in.
 *
 * Takes candidates in the order the caller gave, skips any whose sermon has
 * already contributed perSermonCap passages, and stops at finalK. The cap is
 * applied while taking, so a capped sermon never back-fills the result: the
 * result can be shorter than finalK. The input is not sorted.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

import { finalK, perSermonCap } from '@/lib/retrieval/config'
import type { Candidate } from '@/lib/retrieval/types'
import type { SermonHit } from '@/lib/sermons/search'

export function assemble(
  candidates: Candidate[],
  opts: { finalK?: number; perSermonCap?: number } = {}
): SermonHit[] {
  const k = opts.finalK ?? finalK()
  const cap = opts.perSermonCap ?? perSermonCap()
  const takenPerSermon = new Map<string, number>()
  const out: SermonHit[] = []

  for (const candidate of candidates) {
    if (out.length >= k) break
    const sermonId = candidate.hit.sermonId
    const taken = takenPerSermon.get(sermonId) ?? 0
    if (taken >= cap) continue
    takenPerSermon.set(sermonId, taken + 1)
    out.push(candidate.hit)
  }

  return out
}
