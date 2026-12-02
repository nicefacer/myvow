/**
 * Assembly: choose the passages the answer will be grounded in.
 *
 * Two passes over the candidates in the order the caller gave. The first takes
 * a candidate only while its sermon is under perSermonCap, and stops at finalK,
 * so diversity is preferred whenever there is any to be had. If that leaves the
 * result short of finalK, the second pass takes the skipped candidates, still
 * in the given order, ignoring the cap. A church whose corpus is one sermon
 * therefore gets finalK passages, not perSermonCap: the narrowness belongs to
 * the corpus, and withholding the pastor's other passages buys the member
 * nothing. The input is not sorted.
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
  const skipped: Candidate[] = []

  for (const candidate of candidates) {
    if (out.length >= k) break
    const sermonId = candidate.hit.sermonId
    const n = takenPerSermon.get(sermonId) ?? 0
    if (n >= cap) {
      skipped.push(candidate)
      continue
    }
    takenPerSermon.set(sermonId, n + 1)
    out.push(candidate.hit)
  }

  // Back-fill only while short. The guard makes a second pass after a full
  // first pass impossible by construction.
  for (const candidate of skipped) {
    if (out.length >= k) break
    out.push(candidate.hit)
  }

  return out
}
