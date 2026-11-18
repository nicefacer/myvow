/**
 * Scripture in contributed material, checked before anyone is shown it.
 *
 * The same two checks as the sermon corpus, for the same reason, over a
 * different table:
 *
 *   At ingestion the whole text is scanned and the findings are stored on each
 *   passage. That is the only place a citation at the end of one passage and
 *   its recitation at the start of the next can be seen together, and it is
 *   what the contributor's report is built from.
 *
 *   At answer time every retrieved passage is scanned again, live, by
 *   screenSermonPassages inside searchKnowledge. That is the check a reader
 *   actually depends on.
 *
 * The scan itself is shared outright with the sermon pipeline
 * (src/lib/scripture/sermon-scan.ts): judging whether a quoted verse matches
 * the WEB corpus is about text, not about whose text it is, and a second
 * implementation would be a second thing to get wrong. What differs is the
 * table written and the revision counter, so re-judging one corpus does not
 * force a re-sweep of the other.
 *
 * What is never done: editing the contributor's words. A finding cuts the
 * sentence from what a READER is shown; the stored text and passage are left
 * exactly as contributed. Correcting the text is the contributor's call, which
 * is what the report and the correction request are for. Silently rewriting
 * material somebody entrusted to an archive would be the single worst thing
 * this subsystem could do.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { lookupVerses as corpusLookupVerses } from '@/lib/scripture/corpus'
import { planChunkFindings, sermonCitations, type ChunkFinding } from '@/lib/scripture/sermon-scan'
import { decryptFromBytes } from '@/lib/encryption'
import { parseStoredFindings, type VerseLookup } from '@/lib/sermons/scripture-check'

/**
 * Bump when the scan changes what it finds. Every passage checked under an
 * older revision is re-checked by the sweep, so a contributor's report never
 * reflects a checker that no longer runs.
 *
 * Separate from SCRIPTURE_CHECK_REVISION in the sermon module on purpose: the
 * two corpora can be re-swept independently, and a sermon-side bump should not
 * queue a re-check of every contributed resource on the platform.
 */
export const RESOURCE_SCRIPTURE_REVISION = 1

/** Resources re-checked per sweep, so one cron call stays short. */
export const SWEEP_MAX_RESOURCES = 25

/** Findings listed per resource in the report; the total is always given. */
export const REPORT_MAX_FINDINGS = 20

/**
 * Checks one resource's passages and stores what was found.
 *
 * Throws when the corpus cannot be read, leaving the passages unchecked for
 * the sweep to retry -- recording "nothing found" when nothing was looked at
 * would clear contributed material on the contributor's report that was never
 * examined.
 */
export async function checkResourceScripture(
  resourceId: string,
  opts: { lookup?: VerseLookup; text?: string | null } = {}
): Promise<{ passages: number; findings: number }> {
  const resource = await prisma.knowledgeResource.findUnique({
    where: { id: resourceId },
    select: { id: true, withdrawnAt: true, encryptedBody: true },
  })
  if (!resource || resource.withdrawnAt) return { passages: 0, findings: 0 }

  const chunks = await prisma.resourceChunk.findMany({
    where: { resourceId },
    orderBy: { ordinal: 'asc' },
    select: { id: true, ordinal: true, content: true },
  })
  if (chunks.length === 0) return { passages: 0, findings: 0 }

  let text = opts.text ?? null
  if (text === null && resource.encryptedBody) {
    try {
      text = decryptFromBytes(Buffer.from(resource.encryptedBody))
    } catch (err) {
      // Passage-by-passage still catches everything inside a passage.
      console.error('[knowledge] text unreadable; checking passages alone', resourceId, err)
      text = null
    }
  }

  const texts = [...(text ? [text] : []), ...chunks.map((c) => c.content)]
  const verses = await (opts.lookup ?? corpusLookupVerses)(sermonCitations(texts))
  const plan = planChunkFindings(text, chunks, verses)

  const now = new Date()
  let findings = 0
  await prisma.$transaction(
    chunks.map((c) => {
      const found = plan.get(c.ordinal) ?? []
      findings += found.length
      // updateMany, not update: a re-embed may have replaced these rows since
      // they were read, and a vanished row is not an error here.
      return prisma.resourceChunk.updateMany({
        where: { id: c.id },
        data: {
          scriptureFindings: found.length > 0 ? found.map((f) => ({ ...f })) : Prisma.DbNull,
          scriptureFindingCount: found.length,
          scriptureCheckRevision: RESOURCE_SCRIPTURE_REVISION,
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
    { scriptureCheckRevision: { lt: RESOURCE_SCRIPTURE_REVISION } },
  ],
}

/**
 * Re-checks resources with passages never checked, or checked by an older
 * revision: those indexed before this check existed and all of them after the
 * checker changes.
 */
export async function checkPendingResourceScripture(
  opts: { maxResources?: number; lookup?: VerseLookup } = {}
): Promise<{ checked: number; failed: number }> {
  const pending = await prisma.resourceChunk.findMany({
    where: { ...STALE, resource: { withdrawnAt: null } },
    select: { resourceId: true },
    distinct: ['resourceId'],
    take: opts.maxResources ?? SWEEP_MAX_RESOURCES,
  })

  let checked = 0
  let failed = 0
  for (const { resourceId } of pending) {
    try {
      await checkResourceScripture(resourceId, { lookup: opts.lookup })
      checked += 1
    } catch (err) {
      console.error('[knowledge] scripture check failed', resourceId, err)
      failed += 1
    }
  }
  return { checked, failed }
}

export type ResourceScriptureStatus = 'CLEAR' | 'NEEDS_REVIEW' | 'PENDING'

export interface ResourceScriptureReport {
  status: ResourceScriptureStatus
  total: number
  findings: ChunkFinding[]
}

/**
 * What to tell a contributor about scripture in their material.
 *
 * Three states, and PENDING is the honest one that matters: a resource whose
 * passages have not been checked yet is not CLEAR, and showing it as clear
 * would be a claim nobody made. A finding is not an accusation either -- a
 * transcript mishears "Ephesians" as "Ephesus" far more often than a preacher
 * misquotes a verse -- so the wording in the portal is about the transcript,
 * not about the preaching.
 */
export async function resourceScriptureReport(
  contributorId: string,
  resourceIds: string[]
): Promise<Map<string, ResourceScriptureReport>> {
  const out = new Map<string, ResourceScriptureReport>()
  if (resourceIds.length === 0) return out

  const chunks = await prisma.resourceChunk.findMany({
    where: {
      resourceId: { in: resourceIds },
      // Scoped to the contributor asking. The denormalised column is the
      // filter, as everywhere else in this subsystem.
      contributorId,
    },
    orderBy: [{ resourceId: 'asc' }, { ordinal: 'asc' }],
    select: {
      resourceId: true,
      scriptureFindings: true,
      scriptureFindingCount: true,
      scriptureCheckRevision: true,
    },
  })

  const byResource = new Map<
    string,
    { total: number; findings: ChunkFinding[]; anyUnchecked: boolean; anyChunk: boolean }
  >()
  for (const chunk of chunks) {
    const entry =
      byResource.get(chunk.resourceId) ??
      { total: 0, findings: [], anyUnchecked: false, anyChunk: false }
    entry.anyChunk = true
    if (
      chunk.scriptureCheckRevision === null ||
      chunk.scriptureCheckRevision < RESOURCE_SCRIPTURE_REVISION
    ) {
      entry.anyUnchecked = true
    }
    entry.total += chunk.scriptureFindingCount
    if (entry.findings.length < REPORT_MAX_FINDINGS) {
      let parsed: ChunkFinding[] | null = null
      try {
        parsed = parseStoredFindings(chunk.scriptureFindings)
      } catch {
        // A corrupted findings column is not evidence the passage is sound.
        entry.anyUnchecked = true
      }
      for (const finding of parsed ?? []) {
        if (entry.findings.length >= REPORT_MAX_FINDINGS) break
        entry.findings.push(finding)
      }
    }
    byResource.set(chunk.resourceId, entry)
  }

  for (const resourceId of resourceIds) {
    const entry = byResource.get(resourceId)
    if (!entry || !entry.anyChunk) {
      out.set(resourceId, { status: 'PENDING', total: 0, findings: [] })
      continue
    }
    const status: ResourceScriptureStatus = entry.anyUnchecked
      ? 'PENDING'
      : entry.total > 0
        ? 'NEEDS_REVIEW'
        : 'CLEAR'
    out.set(resourceId, { status, total: entry.total, findings: entry.findings })
  }
  return out
}
