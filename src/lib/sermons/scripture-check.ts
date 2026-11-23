/**
 * Scripture in a church's sermons, checked before a member can be shown it.
 *
 * Two checks, deliberately, because neither is enough alone.
 *
 * At ingestion (and by the sermon-jobs sweep for anything not yet checked)
 * the whole transcript is scanned and the findings are stored on each
 * passage. That is the only place a citation at the end of one passage and
 * its recitation at the start of the next can be seen together, and it is
 * what the church's report is built from.
 *
 * At answer time every retrieved passage is scanned again, live, and the
 * stored findings are applied on top. That is the check the member actually
 * depends on: it covers passages indexed before this check existed, passages
 * written by another pipeline, and a checker or corpus that has changed since
 * ingestion. It costs one indexed corpus query for a handful of passages and
 * a scan measured in microseconds, which is small beside the model call it
 * precedes.
 *
 * Where scripture cannot be vouched for, the sentence carrying it is cut from
 * the passage -- the same surgery sanitiseResponse applies to a model answer
 * -- rather than the passage being dropped. A pastor's teaching is still
 * worth having without the one verse the transcript got wrong, and a whole
 * sermon is never rejected for it. The stored transcript and passage are
 * never edited: correcting them is the church's call, which is what the
 * report is for.
 */
import { prisma } from '@/lib/prisma'
import type { Citation } from '@/lib/scripture/citations'
import { lookupVerses as corpusLookupVerses } from '@/lib/scripture/corpus'
import {
  scanSermonText,
  stripCitedSentences,
  planChunkFindings,
  sermonCitations,
  MAX_EXCERPT_CHARS,
  type ChunkFinding,
  type SermonFindingKind,
} from '@/lib/scripture/sermon-scan'
import { cutSentencesAt } from '@/lib/scripture/verify'
import { formatCitation } from '@/lib/scripture/citations'
import { decryptFromBytes } from '@/lib/encryption'
import { scriptureContextFor } from '@/lib/knowledge/tradition'
import { type ScriptureContext } from '@/lib/scripture/context'
import { type CanonId } from '@/lib/scripture/books'

/**
 * Bump whenever sermon-scan.ts or quotes.ts changes what it finds. Every
 * passage checked under an older revision is then re-checked by the sweep,
 * so the church's report never reflects a checker that no longer runs.
 *
 * 2 (2026-11-22): the scanner resolves books within a canon now
 * (Phase B Task 5), so a passage checked under revision 1 was judged against
 * the 66-book list whatever its library reads. For a Protestant library the
 * verdicts are identical; for any other, a deuterocanonical citation was
 * recorded as unresolvable and would stay that way in the stored findings
 * until the sweep re-judges it.
 *
 * 3 (2026-11-23): revision 2 said the above and was not true of this path.
 * The scanner accepted a canon, but nothing here passed one, so every passage
 * was still judged against the 66-book list -- which means a Catholic or
 * Orthodox library's Sirach citation was recorded as unresolvable and then cut
 * from the passage on its way out of search, while the answering path, which
 * did have the canon threaded through it, would have accepted the same
 * citation. The canon is now read from the document's own library. Every
 * passage checked under 1 or 2 is re-judged by the sweep.
 */
export const SCRIPTURE_CHECK_REVISION = 3

/** Sermons re-checked per sweep, so one cron call stays short. */
export const SWEEP_MAX_SERMONS = 25

/** Findings listed per sermon in the report; the total is always given. */
export const REPORT_MAX_FINDINGS = 20

export type VerseLookup = (citations: Citation[]) => Promise<Map<string, string>>

const KINDS: ReadonlySet<SermonFindingKind> = new Set([
  'WORDING_MISMATCH',
  'NONEXISTENT_REFERENCE',
  'UNRESOLVED_CITATION',
])

/**
 * Stored findings, validated.
 *
 * Null for "nothing stored". Throws on anything malformed: the caller must
 * then treat the passage as unverifiable rather than as clean, because a
 * corrupted findings column is not evidence that the passage is sound.
 */
export function parseStoredFindings(raw: unknown): ChunkFinding[] | null {
  if (raw === null || raw === undefined) return null
  if (!Array.isArray(raw)) throw new Error('Stored scripture findings are not a list.')
  return raw.map((f) => {
    const r = f as Record<string, unknown>
    if (
      !r ||
      typeof r.kind !== 'string' ||
      !KINDS.has(r.kind as SermonFindingKind) ||
      typeof r.citation !== 'string' ||
      typeof r.excerpt !== 'string' ||
      typeof r.at !== 'number' ||
      !Number.isInteger(r.at) ||
      r.at < 0
    ) {
      throw new Error('Stored scripture finding is malformed.')
    }
    return {
      kind: r.kind as SermonFindingKind,
      citation: r.citation,
      excerpt: r.excerpt.slice(0, MAX_EXCERPT_CHARS),
      at: r.at,
    }
  })
}

export interface ScreenablePassage {
  content: string
  /** The passage's scriptureFindings column, as read. */
  storedFindings?: unknown
}

/**
 * The passages as a member's answer may draw on them.
 *
 * Fails closed at every step: a lookup that throws, a scan that throws, or a
 * stored finding that will not parse each leave the passage with no
 * scripture in it at all. A passage with nothing left is dropped.
 *
 * `scripture` is required rather than defaulted to the platform's, and it is
 * one object rather than two arguments. Both parts of that matter.
 *
 * A default is what caused the bug this signature exists to prevent: screening
 * ran against the 66-book list whatever the library read, so a Catholic
 * library's faithful Sirach quotation was cut from its own passage, while the
 * answering path -- which did carry the canon -- would have accepted it.
 *
 * And the canon travels WITH the edition because passing one without the other
 * is worse than passing neither, as this module's own header says: with the
 * canon alone, Sirach resolves to a book and is then looked up in an edition
 * that does not contain it, so a faithful quotation is reported as a misquote
 * of a verse that does not exist. That is exactly how the first attempt at
 * this fix failed.
 */
export async function screenSermonPassages<T extends ScreenablePassage>(
  passages: T[],
  opts: { lookup?: VerseLookup; scripture: ScriptureContext }
): Promise<Array<Omit<T, 'storedFindings'>>> {
  if (passages.length === 0) return []
  const { canon, translation } = opts.scripture
  const lookup = opts.lookup ?? ((citations: Citation[]) => corpusLookupVerses(citations, translation))

  let verses: Map<string, string> | null
  try {
    verses = await lookup(sermonCitations(passages.map((p) => p.content), canon))
  } catch (err) {
    console.error('[sermons] corpus unavailable; withholding sermon scripture', err)
    verses = null
  }

  const out: Array<Omit<T, 'storedFindings'>> = []
  for (const passage of passages) {
    const { storedFindings, ...rest } = passage
    const content = screenOne(passage.content, storedFindings, verses, canon)
    if (content.trim()) out.push({ ...rest, content })
  }
  return out
}

function screenOne(
  content: string,
  stored: unknown,
  verses: Map<string, string> | null,
  canon: CanonId
): string {
  try {
    const storedAts = (parseStoredFindings(stored) ?? [])
      .map((f) => f.at)
      .filter((at) => at < content.length)
    if (!verses) return stripCitedSentences(cutSentencesAt(content, storedAts), canon)
    const live = scanSermonText(content, verses, canon).map((f) => f.start)
    return cutSentencesAt(content, [...live, ...storedAts])
  } catch (err) {
    console.error('[sermons] scripture screening failed; withholding passage scripture', err)
    return stripCitedSentences(content, canon)
  }
}

/**
 * The citations a passage will still carry once it has been screened.
 *
 * Parsed from the passage with its unverifiable sentences already cut, which
 * is the whole point: a sermon that misquoted Ephesians 5:25 loses that
 * sentence on the way to a member, so it must not be findable by that
 * reference either. Indexing the citations present in the raw content would
 * make the index disagree with what anyone can actually read.
 *
 * Parsed under the library's own canon, so a parish's Sirach citation is
 * indexed and a Protestant chapel's is not. The same passage uploaded to two
 * libraries indexes differently, which is what reading a different canon
 * means.
 */
export function visibleCitations(
  content: string,
  found: ChunkFinding[],
  canon: CanonId
): string[] {
  const visible = cutSentencesAt(
    content,
    found.map((f) => f.at).filter((at) => at < content.length)
  )
  return sermonCitations([visible], canon).map(formatCitation)
}

/**
 * Checks one sermon's passages and stores what was found.
 *
 * Throws when the corpus cannot be read, leaving the passages unchecked for
 * the sweep to retry -- recording "nothing found" when nothing was looked at
 * would clear a sermon on the church's report that was never examined.
 */
export async function checkSermonScripture(
  sermonId: string,
  opts: { lookup?: VerseLookup; transcript?: string | null } = {}
): Promise<{ passages: number; findings: number }> {
  const sermon = await prisma.knowledgeDocument.findUnique({
    where: { id: sermonId },
    select: { id: true, ownerId: true, takedownAt: true, encryptedTranscript: true },
  })
  if (!sermon || sermon.takedownAt) return { passages: 0, findings: 0 }

  // Which canon decides what counts as a book. Resolved from the document's
  // own library rather than taken as an argument: both callers pass only an
  // id, and a canon parameter is a thing that can disagree with the document
  // being checked.
  //
  // This was missing, and the revision note above claimed otherwise. The
  // scanner has taken a canon since Phase B, but nothing on this path passed
  // one, so every passage was judged against the 66-book list whatever its
  // library reads -- and a Catholic or Orthodox library's Sirach citation was
  // recorded as unresolvable and then CUT from the passage on the way out of
  // search. The answering path had the canon threaded through it (allowlist,
  // corpus filter, verifier); this path had not, so the two disagreed about
  // the same citation.
  const { canon, translation } = await scriptureContextFor(sermon.ownerId)

  const chunks = await prisma.documentChunk.findMany({
    where: { documentId: sermonId },
    orderBy: { ordinal: 'asc' },
    select: { id: true, ordinal: true, content: true },
  })
  if (chunks.length === 0) return { passages: 0, findings: 0 }

  let transcript = opts.transcript ?? null
  if (transcript === null && sermon.encryptedTranscript) {
    try {
      transcript = decryptFromBytes(Buffer.from(sermon.encryptedTranscript))
    } catch (err) {
      // Passage-by-passage still catches everything inside a passage.
      console.error('[sermons] transcript unreadable; checking passages alone', sermonId, err)
      transcript = null
    }
  }

  const texts = [...(transcript ? [transcript] : []), ...chunks.map((c) => c.content)]
  const lookup =
    opts.lookup ?? ((citations: Citation[]) => corpusLookupVerses(citations, translation))
  const verses = await lookup(sermonCitations(texts, canon))
  const plan = planChunkFindings(transcript, chunks, verses, canon)

  const now = new Date()
  let findings = 0
  await prisma.$transaction(
    chunks.map((c) => {
      const found = plan.get(c.ordinal) ?? []
      findings += found.length
      // updateMany, not update: a re-embed may have replaced these rows
      // since they were read, and a vanished row is not an error here.
      return prisma.documentChunk.updateMany({
        where: { id: c.id },
        data: {
          scriptureFindings: found.map((f) => ({ ...f })),
          scriptureFindingCount: found.length,
          citations: visibleCitations(c.content, found, canon),
          scriptureCheckRevision: SCRIPTURE_CHECK_REVISION,
          scriptureCheckedAt: now,
        },
      })
    })
  )
  return { passages: chunks.length, findings }
}

const STALE = {
  OR: [
    { scriptureCheckRevision: null },
    { scriptureCheckRevision: { lt: SCRIPTURE_CHECK_REVISION } },
  ],
}

/**
 * Checks sermons with passages never checked, or checked by an older
 * revision: those indexed before this check existed, those written by another
 * pipeline, and all of them after the checker changes.
 */
export async function checkPendingSermonScripture(
  opts: { maxSermons?: number; lookup?: VerseLookup } = {}
): Promise<{ checked: number; failed: number }> {
  const pending = await prisma.documentChunk.findMany({
    where: { ...STALE, document: { takedownAt: null } },
    select: { documentId: true },
    distinct: ['documentId'],
    take: opts.maxSermons ?? SWEEP_MAX_SERMONS,
  })

  let checked = 0
  let failed = 0
  for (const { documentId: sermonId } of pending) {
    try {
      await checkSermonScripture(sermonId, { lookup: opts.lookup })
      checked += 1
    } catch (err) {
      console.error('[sermons] scripture check failed', sermonId, err)
      failed += 1
    }
  }
  return { checked, failed }
}

export type SermonScriptureStatus = 'CLEAR' | 'NEEDS_REVIEW' | 'PENDING'

export interface SermonScriptureReport {
  /**
   * CLEAR: every passage checked, nothing found. NEEDS_REVIEW: something was
   * found. PENDING: some passage is not checked yet, so CLEAR cannot be said.
   */
  status: SermonScriptureStatus
  totalFindings: number
  findings: Array<{ kind: SermonFindingKind; citation: string; excerpt: string }>
}

/**
 * For a church's own admins: which of its sermons carry scripture the system
 * could not verify, and what.
 *
 * Keyed by sermon id. A sermon with no passages (still processing, failed, or
 * taken down) has no entry: there is nothing to report on. Scoped to the
 * church on the passage and again on its sermon, as search is.
 */
export async function sermonScriptureReport(
  churchId: string,
  sermonIds?: string[]
): Promise<Map<string, SermonScriptureReport>> {
  const scope = {
    churchId,
    document: { churchId, takedownAt: null },
    ...(sermonIds ? { sermonId: { in: sermonIds } } : {}),
  }

  const [all, stale, flagged] = await Promise.all([
    prisma.documentChunk.groupBy({ by: ['documentId'], where: scope, _count: { _all: true } }),
    prisma.documentChunk.groupBy({ by: ['documentId'], where: { ...scope, ...STALE }, _count: { _all: true } }),
    prisma.documentChunk.findMany({
      where: { ...scope, scriptureFindingCount: { gt: 0 } },
      orderBy: [{ documentId: 'asc' }, { ordinal: 'asc' }],
      select: { documentId: true, scriptureFindings: true },
    }),
  ])

  const pending = new Set(stale.map((s) => s.documentId))
  const found = new Map<string, Map<string, { kind: SermonFindingKind; citation: string; excerpt: string }>>()
  for (const row of flagged) {
    let list: ChunkFinding[]
    try {
      list = parseStoredFindings(row.scriptureFindings) ?? []
    } catch {
      // Unreadable findings still mean the passage was flagged. Say so
      // rather than show the sermon as clear.
      list = [{ kind: 'WORDING_MISMATCH', citation: 'unknown', excerpt: 'A passage could not be read back.', at: 0 }]
    }
    const bySermon = found.get(row.documentId) ?? new Map()
    // Passages overlap, so one misquote is often stored on two of them.
    for (const f of list) {
      bySermon.set(`${f.kind}|${f.citation}|${f.excerpt}`, {
        kind: f.kind,
        citation: f.citation,
        excerpt: f.excerpt,
      })
    }
    found.set(row.documentId, bySermon)
  }

  const out = new Map<string, SermonScriptureReport>()
  for (const { documentId: sermonId } of all) {
    const list = Array.from(found.get(sermonId)?.values() ?? [])
    out.set(sermonId, {
      status: list.length > 0 ? 'NEEDS_REVIEW' : pending.has(sermonId) ? 'PENDING' : 'CLEAR',
      totalFindings: list.length,
      findings: list.slice(0, REPORT_MAX_FINDINGS),
    })
  }
  return out
}
