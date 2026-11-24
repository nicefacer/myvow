/**
 * The staged retrieval pipeline: gather candidates, rerank them, assemble the
 * final hits. This file only composes the stages; the logic lives in them.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

import { sermonCandidates } from '@/lib/retrieval/candidates'
import { rerankCandidates, type RerankAdapter } from '@/lib/retrieval/rerank'
import { assemble } from '@/lib/retrieval/assemble'
import { finalK, perSermonCap } from '@/lib/retrieval/config'
import type { Candidate, Provenance, RetrievalResult } from '@/lib/retrieval/types'

export interface RetrieveInput {
  /** The member's question. The reranker reads this, not the embedding. */
  query: string
  churchId: string
  queryEmbedding: number[]
  /** Which sources to draw from. Sermons only for now. */
  sources?: Provenance[]
  adapter?: RerankAdapter
}

export async function retrieve(input: RetrieveInput): Promise<RetrievalResult> {
  const { query, churchId, queryEmbedding, sources = ['sermon'], adapter } = input

  const pool: Candidate[] = sources.includes('sermon')
    ? await sermonCandidates({ churchId, queryEmbedding })
    : []
  if (pool.length === 0) return { hits: [], reranked: false }

  const { candidates, reranked } = await rerankCandidates(query, pool, adapter)

  // The per-sermon cap belongs to the reranked path. With the reranker off the
  // only change from before is the wider, screened pool, not a cap on cosine order.
  const hits = assemble(candidates, {
    finalK: finalK(),
    perSermonCap: reranked ? perSermonCap() : Infinity,
  })
  return { hits, reranked }
}
