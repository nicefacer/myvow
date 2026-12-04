/**
 * Making an institutional source retrievable.
 *
 * The other half of registerSource. A lecture, a debate transcript, a journal
 * article or a position paper arrives as text; this chunks it, embeds it,
 * writes source_passages, screens it for scripture and only then marks the
 * source READY.
 *
 * Reuses the sermon pipeline's chunker and its embedding adapter rather than
 * growing a second set. Two chunkers would drift, and a passage chunked one
 * way and ranked against passages chunked another is a ranking nobody can
 * reason about -- the UNION in search.ts reads both tables side by side.
 *
 * READY comes last, deliberately, exactly as it does for a sermon. Until that
 * line the source is invisible to retrieval, so a half-embedded work can never
 * answer a question with three passages of twelve. A failure leaves the source
 * FAILED with its reason, which is a state somebody can see and retry rather
 * than a source that silently returns nothing.
 *
 * Unlike a sermon transcript, an institutional source's text is NOT encrypted
 * at rest. The reasoning is the difference in what the two contain: a sermon
 * transcript names congregants and describes their circumstances, which is
 * personal data about people who never signed up for MyVow. A published
 * lecture or journal article is a public work by a named author. Encrypting it
 * would protect nobody and would make the corpus unreadable to the vector
 * index it exists to be searched by.
 */
import { prisma } from '@/lib/prisma'
import { chunkTranscript } from '@/lib/sermons/chunking'
import { assertEmbeddingShape, sermonAiAdapter, type SermonAiAdapter } from '@/lib/sermons/ai'
import {
  SCRIPTURE_CHECK_REVISION,
  type VerseLookup,
} from '@/lib/sermons/scripture-check'
import { lookupVerses as corpusLookupVerses } from '@/lib/scripture/corpus'
import { planChunkFindings, sermonCitations } from '@/lib/scripture/sermon-scan'
import { SourceRejectedError } from '@/lib/theology/sources'

/**
 * The largest body of text one source may carry.
 *
 * Matches the sermon route's transcript ceiling: a 500,000-character work is
 * roughly a 900-page book, and anything larger is a corpus rather than a
 * source and should be registered as several.
 */
export const MAX_SOURCE_CHARS = 500_000

export interface IndexSourceDeps {
  ai?: SermonAiAdapter
  /** Seam for tests. Defaults to the seeded corpus. */
  lookupVerses?: VerseLookup
}

/**
 * Chunks, embeds and screens one institutional source's text.
 *
 * Refuses a sermon-backed source by name rather than letting the database
 * trigger refuse it with a message about table names: a sermon's passages are
 * its chunks, and asking to index one here is a caller mistake with an obvious
 * correction.
 */
export async function indexSource(
  input: { sourceId: string; text: string },
  deps: IndexSourceDeps = {}
): Promise<{ passages: number; findings: number }> {
  const text = input.text.trim()
  if (!text) throw new SourceRejectedError('There is no text to index.')
  if (text.length > MAX_SOURCE_CHARS) {
    throw new SourceRejectedError(
      `That text is longer than ${MAX_SOURCE_CHARS} characters. Register it as several sources.`,
      413
    )
  }

  const source = await prisma.theologicalSource.findUnique({
    where: { id: input.sourceId },
    select: { id: true, sermonId: true, visibility: true, churchId: true, withdrawnAt: true },
  })
  if (!source) throw new SourceRejectedError('That source does not exist.', 404)
  if (source.sermonId) {
    throw new SourceRejectedError(
      "That source is a published sermon. Its passages are the sermon's own chunks; re-index the sermon instead.",
      409
    )
  }
  if (source.withdrawnAt) {
    throw new SourceRejectedError('That source has been withdrawn and cannot be indexed.', 409)
  }

  const ai = deps.ai ?? sermonAiAdapter

  await prisma.theologicalSource.update({
    where: { id: source.id },
    data: { status: 'INDEXING' },
  })

  try {
    const chunks = chunkTranscript(text)
    if (chunks.length === 0) throw new SourceRejectedError('That text produced no passages.')

    const vectors = await ai.embed(chunks.map((c) => c.content))
    if (vectors.length !== chunks.length) {
      throw new Error(`Got ${vectors.length} embeddings for ${chunks.length} passages.`)
    }

    // A retry must not leave the previous attempt's passages behind, or
    // retrieval would return each passage more than once.
    await prisma.sourcePassage.deleteMany({ where: { sourceId: source.id } })

    for (let i = 0; i < chunks.length; i += 1) {
      assertEmbeddingShape(vectors[i])
      const created = await prisma.sourcePassage.create({
        data: {
          sourceId: source.id,
          // Written from the source here and overwritten by the database
          // trigger from the source anyway. Passed rather than omitted because
          // the column is NOT NULL and a caller reading this file should see
          // where the value comes from.
          visibility: source.visibility,
          churchId: source.churchId,
          ordinal: chunks[i].ordinal,
          content: chunks[i].content,
        },
        select: { id: true },
      })
      // Prisma cannot write a vector column, so this one field goes in raw.
      // The value is a joined list of numbers that have each passed a finite
      // check, so it cannot carry SQL. $1::uuid, not $1: the parameter binds
      // as text and Postgres has no uuid = text operator.
      await prisma.$executeRawUnsafe(
        `UPDATE source_passages SET embedding = '[${vectors[i].join(',')}]'::vector WHERE id = $1::uuid`,
        created.id
      )
    }

    // Screened before the source is retrievable, so a reader never meets an
    // unchecked passage. Not a gate: answer-time screening in search.ts judges
    // every passage regardless, and a corpus outage here must not keep a
    // source offline. A failure leaves the passages unchecked, which the
    // revision column makes visible to a later sweep.
    let findings = 0
    try {
      findings = (await checkSourceScripture(source.id, deps.lookupVerses)).findings
    } catch (err) {
      console.error('[theology] scripture check deferred', source.id, err)
    }

    // READY last. Until this line the source is invisible to retrieval.
    await prisma.theologicalSource.update({
      where: { id: source.id },
      data: { status: 'READY' },
    })

    return { passages: chunks.length, findings }
  } catch (err) {
    // FAILED with its reason, rather than a source that silently returns
    // nothing. The reason goes in withdrawnReason's neighbour -- there is no
    // lastError column here, so the status alone carries it and the detail
    // goes to the log, which is where a half-indexed source is diagnosed.
    await prisma.theologicalSource.update({
      where: { id: source.id },
      data: { status: 'FAILED' },
    })
    console.error(
      '[theology] indexing failed',
      source.id,
      err instanceof Error ? err.message : err
    )
    throw err
  }
}

/**
 * Records which scripture in a source's passages the corpus cannot vouch for.
 *
 * The parallel of checkSermonScripture, and deliberately a parallel rather
 * than a shared function: that one reads an encrypted transcript and writes
 * document_chunks, and generalising it over two tables would mean a function
 * that takes both a decryptor and a table name. Each is about thirty lines;
 * the shared part -- what counts as a finding -- is already shared, in
 * planChunkFindings.
 *
 * Throws when the corpus cannot be read, leaving the passages unchecked.
 * Recording "nothing found" when nothing was looked at would mark a source
 * clear that was never examined.
 */
export async function checkSourceScripture(
  sourceId: string,
  lookup: VerseLookup = corpusLookupVerses
): Promise<{ passages: number; findings: number }> {
  const source = await prisma.theologicalSource.findUnique({
    where: { id: sourceId },
    select: { id: true, withdrawnAt: true },
  })
  if (!source || source.withdrawnAt) return { passages: 0, findings: 0 }

  const passages = await prisma.sourcePassage.findMany({
    where: { sourceId },
    orderBy: { ordinal: 'asc' },
    select: { id: true, ordinal: true, content: true },
  })
  if (passages.length === 0) return { passages: 0, findings: 0 }

  const verses = await lookup(sermonCitations(passages.map((p) => p.content)))

  // No whole-work text is passed. planChunkFindings takes a transcript to
  // catch a recitation that spans two chunks; the passages here were chunked
  // from one string with overlap, so passing that string would be ideal, but
  // it is not stored -- an institutional source keeps its passages, not its
  // source text. Passage-by-passage still catches everything inside a passage,
  // which is the same position the sermon checker falls back to when a
  // transcript will not decrypt.
  const plan = planChunkFindings(null, passages, verses)

  const now = new Date()
  let findings = 0
  await prisma.$transaction(
    passages.map((p) => {
      const found = plan.get(p.ordinal) ?? []
      findings += found.length
      // updateMany, not update: a re-index may have replaced these rows since
      // they were read, and a vanished row is not an error here.
      return prisma.sourcePassage.updateMany({
        where: { id: p.id },
        data: {
          scriptureFindings: found.map((f) => ({ ...f })),
          scriptureFindingCount: found.length,
          scriptureCheckRevision: SCRIPTURE_CHECK_REVISION,
          scriptureCheckedAt: now,
        },
      })
    })
  )

  return { passages: passages.length, findings }
}
