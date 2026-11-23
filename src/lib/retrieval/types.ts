/**
 * Shared shapes for the staged retrieval pipeline.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

import type { SermonHit } from '@/lib/sermons/search'

/** Where a candidate came from. Sermons only for now; later sources extend this. */
export type Provenance = 'sermon'

/** One passage moving through the pipeline, with the scores each stage gave it. */
export interface Candidate {
  text: string
  provenance: Provenance
  /** The first-stage (vector similarity) score, or null if unknown. */
  firstStageScore: number | null
  /** The reranker's score, or null if the candidate was never reranked. */
  rerankScore: number | null
  hit: SermonHit
}

/** What the pipeline hands back: the chosen hits, and whether a reranker ordered them. */
export interface RetrievalResult {
  hits: SermonHit[]
  reranked: boolean
}
