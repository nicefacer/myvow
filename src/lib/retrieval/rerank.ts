/**
 * The reranking stage: a cross-encoder rescoring of first-stage candidates.
 *
 * Sermon text is REGIONAL personal data (see src/lib/residency/classification.ts),
 * so it is reranked only on MyVow's own infrastructure. There is deliberately NO
 * vendor fallback here: with RERANK_BASE_URL unset and no adapter injected the
 * stage is off and nothing is called. Do not copy the fallback shape of
 * clientFor in src/lib/sermons/ai.ts.
 *
 * This sits on the counselling hot path, so a reranker failure must never reach
 * the caller as an error. rerankCandidates degrades to the first-stage order.
 * Logs carry the failure class only, never a member's words or passage text.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

import { rerankApiKey, rerankBaseUrl, rerankModel, rerankTimeoutMs } from './config'
import type { Candidate } from './types'

export interface RerankAdapter {
  /** One score per text, in input order. */
  score(query: string, texts: string[]): Promise<number[]>
}

type FailureClass = 'timeout' | 'http' | 'shape' | 'non-finite' | 'error'

/** A failure with a known class. Its message never carries query or passage text. */
class RerankFailure extends Error {
  constructor(
    readonly failureClass: FailureClass,
    message: string
  ) {
    super(message)
    this.name = 'RerankFailure'
  }
}

/** Self-hosted Text Embeddings Inference, native POST /rerank. */
export const teiRerankAdapter: RerankAdapter = {
  async score(query: string, texts: string[]): Promise<number[]> {
    const base = rerankBaseUrl()
    if (!base) throw new Error('No reranker base URL is configured.')

    const url = `${base.replace(/\/+$/, '')}/rerank`
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    const apiKey = rerankApiKey()
    if (apiKey) headers.authorization = `Bearer ${apiKey}`

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query, texts, model: rerankModel() }),
      signal: AbortSignal.timeout(rerankTimeoutMs()),
    })
    if (!res.ok) {
      // The response body is deliberately not read: it could echo passage text.
      throw new RerankFailure('http', `Reranker returned HTTP ${res.status} from ${url}.`)
    }

    // TEI returns [{ index, score }] sorted by score, not by input position.
    // Place each score by its index, and refuse anything that is not exactly
    // one score per input: a mis-paired score would credit one sermon's text
    // to another.
    const body = (await res.json()) as unknown
    if (!Array.isArray(body)) {
      throw new RerankFailure('shape', 'Reranker returned a non-array body.')
    }
    if (body.length !== texts.length) {
      throw new RerankFailure('shape', 'Reranker returned an unexpected number of scores.')
    }
    const scores: number[] = new Array(texts.length)
    const seen = new Set<number>()
    for (const item of body as Array<{ index?: unknown; score?: unknown }>) {
      const index = item?.index
      if (
        typeof index !== 'number' ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= texts.length ||
        seen.has(index)
      ) {
        throw new RerankFailure('shape', 'Reranker returned an invalid index.')
      }
      const score = item.score
      if (typeof score !== 'number' || !Number.isFinite(score)) {
        throw new RerankFailure('shape', 'Reranker returned an invalid score.')
      }
      seen.add(index)
      scores[index] = score
    }
    return scores
  },
}

function logDegraded(failureClass: FailureClass): void {
  console.warn(`[retrieval] rerank degraded to first-stage order: ${failureClass}`)
}

/** Races the adapter against our own deadline, for adapters that have no signal to honour. */
function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RerankFailure('timeout', 'Reranker timed out.')), ms)
  })
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer))
}

function classify(err: unknown): FailureClass {
  if (err instanceof RerankFailure) return err.failureClass
  // AbortSignal.timeout surfaces as a TimeoutError DOMException.
  if ((err as { name?: string } | null)?.name === 'TimeoutError') return 'timeout'
  return 'error'
}

/**
 * Reorders candidates by cross-encoder score, best first. Never throws: when
 * the stage is off or anything goes wrong it returns the input array untouched
 * with reranked: false.
 *
 * An explicitly injected adapter turns the stage on whatever the environment
 * says. Otherwise the stage runs only when RERANK_BASE_URL is set.
 */
export async function rerankCandidates(
  query: string,
  candidates: Candidate[],
  adapter?: RerankAdapter
): Promise<{ candidates: Candidate[]; reranked: boolean }> {
  const resolved = adapter ?? (rerankBaseUrl() ? teiRerankAdapter : undefined)
  if (!resolved) return { candidates, reranked: false }
  if (candidates.length === 0) return { candidates, reranked: false }

  try {
    const scores = await withDeadline(
      resolved.score(
        query,
        candidates.map((c) => c.text)
      ),
      rerankTimeoutMs()
    )
    if (!Array.isArray(scores) || scores.length !== candidates.length) {
      throw new RerankFailure('shape', 'Reranker score count does not match candidates.')
    }
    if (!scores.every((s) => typeof s === 'number' && Number.isFinite(s))) {
      throw new RerankFailure('non-finite', 'Reranker returned a non-finite score.')
    }
    const scored = candidates.map((c, i) => ({ ...c, rerankScore: scores[i] }))
    // Array.prototype.sort is stable, so equal scores keep first-stage order.
    scored.sort((a, b) => (b.rerankScore as number) - (a.rerankScore as number))
    return { candidates: scored, reranked: true }
  } catch (err) {
    logDegraded(classify(err))
    return { candidates, reranked: false }
  }
}
