/**
 * Splits a transcript into overlapping passages for embedding.
 *
 * Overlap is the point. Without it, a question whose answer straddles a chunk
 * boundary matches neither side well, and the retrieval silently misses the
 * best passage in the sermon -- a failure nothing in the system would surface.
 * Overlapping costs a little storage and removes the whole class.
 *
 * Splits on word boundaries: half a word carries no meaning into an embedding.
 */
export interface Chunk {
  ordinal: number
  content: string
}

/** Roughly 250 tokens -- comfortably inside any embedding model's window. */
export const CHUNK_TARGET_CHARS = 1000
export const CHUNK_OVERLAP_CHARS = 150

export function chunkTranscript(
  text: string,
  opts: { targetChars?: number; overlapChars?: number } = {}
): Chunk[] {
  const target = opts.targetChars ?? CHUNK_TARGET_CHARS
  const overlap = opts.overlapChars ?? CHUNK_OVERLAP_CHARS

  // Collapse whitespace so chunk sizes mean the same thing regardless of how
  // the transcript was line-wrapped.
  const normalised = text.replace(/\s+/g, ' ').trim()
  if (!normalised) return []
  if (normalised.length <= target) return [{ ordinal: 0, content: normalised }]

  const chunks: Chunk[] = []
  let start = 0
  let ordinal = 0

  while (start < normalised.length) {
    let end = Math.min(start + target, normalised.length)

    // Back off to a word boundary, unless this is the final chunk.
    if (end < normalised.length) {
      const lastSpace = normalised.lastIndexOf(' ', end)
      if (lastSpace > start) end = lastSpace
    }

    const content = normalised.slice(start, end).trim()
    if (content) {
      chunks.push({ ordinal, content })
      ordinal += 1
    }

    if (end >= normalised.length) break

    // Step back by the overlap, then forward to the next word boundary so the
    // following chunk does not begin mid-word. Guarded to always advance:
    // without `start + 1` a pathological input could loop forever.
    const rewound = Math.max(end - overlap, start + 1)
    const spaceAfter = normalised.indexOf(' ', rewound)
    start = spaceAfter === -1 || spaceAfter >= end ? rewound : spaceAfter + 1
  }

  return chunks
}
