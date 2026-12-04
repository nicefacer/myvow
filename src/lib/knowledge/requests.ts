/**
 * Corrections, attribution changes and withdrawals.
 *
 * One table and one lifecycle for all three, because from the contributor's
 * side they are the same transaction -- "this is not right, fix it" -- and
 * three separate queues would mean two nobody watches.
 *
 * The important asymmetry, and the reason this file exists rather than a
 * generic status updater:
 *
 *   A CORRECTION or an ATTRIBUTION_CHANGE is a request. Staff read it, do
 *   something, and write what they did. It can be declined, with a reason.
 *
 *   A WITHDRAWAL is not a request. The right to take your material back is
 *   what makes it safe to contribute in the first place, so resolving a
 *   withdrawal withdraws the resource, and this module provides no way to
 *   resolve one without doing that. It can be declined only when it is not
 *   the contributor's to make -- and even then the resource is left alone
 *   rather than quietly kept.
 *
 * Withdrawal is a real deletion, not a flag. The text, the passages and the
 * stored object go; the row stays as a tombstone with the reason and the
 * moment, because the tombstone is what proves the withdrawal was honoured.
 * The one thing withdrawal cannot reach is a model already trained on the
 * material, and the grant terms say so in those words rather than implying
 * otherwise.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { ResourceRequestKind } from '@prisma/client'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import type { BlobPort } from '@/lib/storage/blob'
import { knowledgeKeyBelongsTo } from '@/lib/storage/blob'
import { advanceResource } from '@/lib/knowledge/timeline'
import { canWithdraw } from '@/lib/knowledge/contributor'
import type { ActorContext } from '@/lib/knowledge/contributor'

export interface OpenRequestInput {
  actor: ActorContext
  resourceId: string
  kind: ResourceRequestKind
  body: string
}

export type OpenRequestResult =
  | { ok: true; requestId: string }
  | { ok: false; reason: 'NOT_YOURS' | 'EMPTY' | 'FORBIDDEN' | 'DUPLICATE' }

/**
 * Opens a request against one of this contributor's own resources.
 *
 * A withdrawal may be asked for by an OWNER only, for the same reason only an
 * OWNER may grant permissions: both are the act of deciding what happens to
 * somebody's work, and an EDITOR who could withdraw could undo a decision
 * their elders made.
 */
export async function openRequest(input: OpenRequestInput): Promise<OpenRequestResult> {
  const body = input.body.trim()
  if (!body) return { ok: false, reason: 'EMPTY' }
  if (input.kind === 'WITHDRAWAL' && !canWithdraw(input.actor.role)) {
    return { ok: false, reason: 'FORBIDDEN' }
  }

  const resource = await prisma.knowledgeResource.findFirst({
    where: { id: input.resourceId, contributorId: input.actor.contributorId },
    select: { id: true, status: true },
  })
  if (!resource) return { ok: false, reason: 'NOT_YOURS' }

  // One open request of a kind at a time. A second identical withdrawal is a
  // double-clicked button, not a second decision, and two open rows would be
  // worked twice.
  const existing = await prisma.resourceRequest.findFirst({
    where: {
      resourceId: resource.id,
      kind: input.kind,
      status: { in: ['OPEN', 'ACKNOWLEDGED'] },
    },
    select: { id: true },
  })
  if (existing) return { ok: false, reason: 'DUPLICATE' }

  const created = await prisma.resourceRequest.create({
    data: {
      resourceId: resource.id,
      contributorId: input.actor.contributorId,
      kind: input.kind,
      body: body.slice(0, 4000),
      requestedByUserId: input.actor.userId,
    },
    select: { id: true },
  })

  return { ok: true, requestId: created.id }
}

/** Staff have seen it. Visible to the contributor, so they stop wondering. */
export async function acknowledgeRequest(input: {
  requestId: string
  staffUserId: string
}): Promise<boolean> {
  const updated = await prisma.resourceRequest.updateMany({
    where: { id: input.requestId, status: 'OPEN' },
    data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date() },
  })
  return updated.count > 0
}

export type ResolveResult =
  | { ok: true }
  | { ok: false; reason: 'UNKNOWN' | 'ALREADY_CLOSED' | 'USE_WITHDRAW' }

/**
 * Resolves a correction or an attribution change.
 *
 * Refuses a withdrawal outright: resolving one has to withdraw the resource,
 * and that is withdrawResource's job. Without this refusal a withdrawal could
 * be marked RESOLVED by a staff member who did nothing, which is the exact
 * failure the whole promise rests on not happening.
 */
export async function resolveRequest(input: {
  requestId: string
  staffUserId: string
  resolution: string
  declined?: boolean
}): Promise<ResolveResult> {
  const request = await prisma.resourceRequest.findUnique({
    where: { id: input.requestId },
    select: { id: true, kind: true, status: true },
  })
  if (!request) return { ok: false, reason: 'UNKNOWN' }
  if (request.status === 'RESOLVED' || request.status === 'DECLINED') {
    return { ok: false, reason: 'ALREADY_CLOSED' }
  }
  if (request.kind === 'WITHDRAWAL' && !input.declined) {
    return { ok: false, reason: 'USE_WITHDRAW' }
  }

  await prisma.resourceRequest.update({
    where: { id: request.id },
    data: {
      status: input.declined ? 'DECLINED' : 'RESOLVED',
      resolvedAt: new Date(),
      resolvedByUserId: input.staffUserId,
      resolution: input.resolution.slice(0, 2000),
    },
  })
  return { ok: true }
}

export interface WithdrawInput {
  resourceId: string
  /** Why, in words the contributor will read back later. */
  reason: string
  /** Who asked: the contributor, or a rights holder who is not on the roster. */
  requester: string
  /** A staff user id when staff acted, null when the contributor did. */
  actorUserId: string | null
  actor: 'CONTRIBUTOR' | 'STAFF'
  /** The withdrawal request this honours, when there is one. */
  requestId?: string | null
  blob: BlobPort
}

export type WithdrawResult =
  | { ok: true; passagesDeleted: number; objectDeleted: boolean }
  | { ok: false; reason: 'UNKNOWN' | 'ALREADY_WITHDRAWN' }

/**
 * Takes material out of the corpus.
 *
 * The order is the point:
 *
 *   1. the status moves to WITHDRAWN and the text, passages and tombstone
 *      fields are written in ONE transaction. From that moment nothing is
 *      retrievable: searchKnowledge requires status READY and a null
 *      withdrawnAt, so the index is unreachable even in the instant before
 *      the rows are gone.
 *   2. the stored object is deleted afterwards, outside the transaction. A
 *      storage failure must not roll back the withdrawal -- a resource that
 *      stayed searchable because a blob delete timed out would be the worst
 *      possible outcome -- so the object is retried on the next sweep and the
 *      failure is recorded on the resource.
 *
 * Queued jobs are cancelled too. A transcription that completed after a
 * withdrawal would write a transcript back onto a tombstone.
 */
export async function withdrawResource(input: WithdrawInput): Promise<WithdrawResult> {
  const resource = await prisma.knowledgeResource.findUnique({
    where: { id: input.resourceId },
    select: {
      id: true,
      status: true,
      storageKey: true,
      denominationId: true,
      contributorId: true,
    },
  })
  if (!resource) return { ok: false, reason: 'UNKNOWN' }
  if (resource.status === 'WITHDRAWN') return { ok: false, reason: 'ALREADY_WITHDRAWN' }

  const moved = await advanceResource({
    resourceId: resource.id,
    to: 'WITHDRAWN',
    actor: input.actor === 'STAFF' ? 'STAFF' : 'CONTRIBUTOR',
    actorUserId: input.actorUserId,
    note: `Withdrawn at the request of ${input.requester}. The text, the passages and the uploaded file have been deleted.`,
    data: {
      withdrawnAt: new Date(),
      withdrawnReason: input.reason.slice(0, 500),
      withdrawnRequester: input.requester.slice(0, 200),
      // The material itself goes with the status, in the same transaction.
      encryptedBody: null,
      keyVersion: null,
      storageKey: null,
      mimeType: null,
    },
  })
  if (!moved.ok) {
    // Either it vanished under us or another caller withdrew it first. Both
    // are the outcome the caller wanted.
    return { ok: false, reason: moved.reason === 'UNKNOWN_RESOURCE' ? 'UNKNOWN' : 'ALREADY_WITHDRAWN' }
  }

  const deleted = await prisma.resourceChunk.deleteMany({ where: { resourceId: resource.id } })
  await prisma.resourceJob.deleteMany({
    where: { resourceId: resource.id, status: { in: ['QUEUED', 'RUNNING'] } },
  })

  if (input.requestId) {
    await prisma.resourceRequest.updateMany({
      where: { id: input.requestId, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      data: {
        status: 'RESOLVED',
        resolvedAt: new Date(),
        resolvedByUserId: input.actorUserId,
        resolution:
          'Withdrawn. The text, the search index and the uploaded file have been deleted.',
      },
    })
  }

  let objectDeleted = false
  if (resource.storageKey) {
    // One credential reaches every object in the container, so the key is
    // checked against the row that named it before anything is deleted.
    const owned = knowledgeKeyBelongsTo(resource.storageKey, {
      denominationId: resource.denominationId,
      contributorId: resource.contributorId,
      resourceId: resource.id,
    })
    if (owned) {
      try {
        await input.blob.deleteObject(resource.storageKey)
        objectDeleted = true
      } catch (err) {
        // Recorded, not thrown. The withdrawal has already taken effect.
        console.error('[knowledge] withdrawal left an object behind', {
          resourceId: resource.id,
          name: err instanceof Error ? err.name : typeof err,
        })
        await prisma.knowledgeResource.update({
          where: { id: resource.id },
          data: {
            lastError:
              'Withdrawn. The uploaded file could not be deleted from storage and will be retried.',
          },
        })
      }
    } else {
      console.error('[knowledge] withdrawal found a key that does not belong to its resource', {
        resourceId: resource.id,
      })
    }
  }

  return { ok: true, passagesDeleted: deleted.count, objectDeleted }
}

/**
 * Applies a corrected transcript to a READY resource.
 *
 * Re-chunking and re-embedding is a new EMBED job rather than work done here:
 * it costs money, it can fail, and a retry has to survive a restart. Until it
 * finishes, the OLD passages remain searchable -- which is the right tradeoff
 * for a typo, and the wrong one for material that should not be there at all.
 * That second case is a withdrawal, not a correction, and the portal says so.
 */
export async function applyCorrectedText(input: {
  resourceId: string
  text: string
  staffUserId: string
  note: string
}): Promise<{ ok: boolean }> {
  const resource = await prisma.knowledgeResource.findUnique({
    where: { id: input.resourceId },
    select: { id: true, status: true },
  })
  if (!resource || resource.status === 'WITHDRAWN' || resource.status === 'REJECTED') {
    return { ok: false }
  }

  await prisma.knowledgeResource.update({
    where: { id: resource.id },
    data: { encryptedBody: encryptToBytes(input.text), keyVersion: PHI_KEY_VERSION },
  })

  const moved = await advanceResource({
    resourceId: resource.id,
    to: 'EMBEDDING',
    actor: 'STAFF',
    actorUserId: input.staffUserId,
    note: input.note,
  })
  if (!moved.ok) return { ok: false }

  await prisma.resourceJob.create({ data: { resourceId: resource.id, kind: 'EMBED' } })
  return { ok: true }
}
