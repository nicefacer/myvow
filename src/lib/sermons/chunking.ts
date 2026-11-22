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

/**
 * A chunk that remembers where in its document it came from.
 *
 * The chunker above is deliberately untouched by any of this. It has a Python
 * port in azure_functions, and the two are held to one shared case table
 * (__tests__/fixtures/sermon-chunking-cases.json), so changing its behaviour
 * means changing both or letting them drift. Everything here wraps it instead:
 * chunkTranscript still answers exactly as it did, and the port stays correct
 * without being touched.
 */
export interface DocumentChunkDraft extends Chunk {
  /** The nearest enclosing heading, or null above the first one. */
  heading: string | null
  /** Every enclosing heading, outermost first. Empty above the first one. */
  headingPath: string[]
  /** The page this passage starts on, where the document has pages. */
  pageNumber: number | null
}

interface Section {
  heading: string | null
  headingPath: string[]
  start: number
  end: number
}

/**
 * Splits the text at its headings, so no chunk straddles two of them.
 *
 * This is the whole of the parent-heading rule, and the reason it is done by
 * splitting rather than by labelling afterwards: a passage that begins under
 * "Forgiveness" and ends under "Church discipline" belongs to neither, and
 * whichever heading it were labelled with would be half wrong at the point a
 * member is told what they are reading.
 */
function sections(text: string, headings: Array<{ text: string; offset: number; level: number }>): Section[] {
  const ordered = [...headings].filter((h) => h.text.trim()).sort((a, b) => a.offset - b.offset)
  if (ordered.length === 0) return [{ heading: null, headingPath: [], start: 0, end: text.length }]

  const out: Section[] = []
  // Anything before the first heading has no parent, which is honest: a
  // document's preamble is not under its first section.
  if (ordered[0].offset > 0) {
    out.push({ heading: null, headingPath: [], start: 0, end: ordered[0].offset })
  }

  const openPath: Array<{ text: string; level: number }> = []
  ordered.forEach((h, i) => {
    while (openPath.length > 0 && openPath[openPath.length - 1].level >= h.level) openPath.pop()
    openPath.push({ text: h.text.trim(), level: h.level })
    out.push({
      heading: h.text.trim(),
      headingPath: openPath.map((p) => p.text),
      start: h.offset,
      end: i + 1 < ordered.length ? ordered[i + 1].offset : text.length,
    })
  })
  return out
}

/** The 1-based page an offset falls on, or null when the document has none. */
function pageAt(offset: number, pages: Array<{ page: number; offset: number }>): number | null {
  if (pages.length === 0) return null
  let found: number | null = null
  for (const p of pages) {
    if (p.offset <= offset) found = p.page
    else break
  }
  return found ?? pages[0].page
}

/**
 * Chunks a whole document, keeping each passage's heading and page with it.
 *
 * Ordinals run across the document, not within a section: they are the
 * document's reading order, and [documentId, ordinal] is unique.
 */
export function chunkDocument(input: {
  text: string
  headings?: Array<{ text: string; offset: number; level: number }>
  pages?: Array<{ page: number; offset: number }>
  targetChars?: number
  overlapChars?: number
}): DocumentChunkDraft[] {
  const headings = input.headings ?? []
  const pages = input.pages ?? []
  const out: DocumentChunkDraft[] = []
  let ordinal = 0

  for (const section of sections(input.text, headings)) {
    const body = input.text.slice(section.start, section.end)
    const chunks = chunkTranscript(body, {
      targetChars: input.targetChars,
      overlapChars: input.overlapChars,
    })
    for (const chunk of chunks) {
      out.push({
        ordinal,
        content: chunk.content,
        heading: section.heading,
        headingPath: section.headingPath,
        // The section's own start, not the chunk's: offsets inside a section
        // are into collapsed text and do not map back to the original.
        pageNumber: pageAt(section.start, pages),
      })
      ordinal += 1
    }
  }

  return out
}
