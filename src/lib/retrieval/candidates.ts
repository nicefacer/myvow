/**
 * Stage one of the retrieval pipeline: gather a wide pool of candidate passages.
 *
 * One function per corpus. Each wraps an existing search and tags its hits as
 * Candidates, keeping the order the search returned. Nothing here sorts: a later
 * stage reorders.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

import { searchSermons } from '@/lib/sermons/search'
import { candidatePool } from '@/lib/retrieval/config'
import type { Candidate } from '@/lib/retrieval/types'

/**
 * Fetches the sermon candidate pool for one church. The limit defaults to the
 * whole pool, not the final k, because the reranker needs more to choose from.
 */
export async function sermonCandidates(input: {
  churchId: string
  queryEmbedding: number[]
  limit?: number
}): Promise<Candidate[]> {
  const hits = await searchSermons({
    churchId: input.churchId,
    queryEmbedding: input.queryEmbedding,
    limit: input.limit ?? candidatePool(),
  })
  return hits.map((hit) => ({
    text: hit.content,
    provenance: 'sermon',
    firstStageScore: hit.similarity,
    rerankScore: null,
    hit,
  }))
}
