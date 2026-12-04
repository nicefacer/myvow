/**
 * One embedding of a question, for pooling candidates to judge.
 *
 * A module of its own so the judging path can be tested without the
 * embeddings service: a suite mocks this, where mocking the whole retrieval
 * adapter would also stub out the arms that are the thing being tested.
 */
import { sermonAiAdapter } from '@/lib/sermons/ai'

export async function embedQuery(text: string): Promise<number[]> {
  const [embedding] = await sermonAiAdapter.embed([text])
  return embedding
}
