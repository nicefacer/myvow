/**
 * The one way a resource's status changes.
 *
 * Every status move in this subsystem goes through advanceResource: the
 * contributor's submit button, the staff reviewer, the job runner, the
 * withdrawal. Two things happen together, in one transaction, and that is the
 * whole point of the function:
 *
 *   1. the move is checked against the table in resource-status.ts, so a
 *      resource cannot become READY without being indexed or reappear after a
 *      withdrawal;
 *   2. a ResourceProcessingEvent is written, so the contributor's timeline is
 *      complete by construction rather than because every call site
 *      remembered.
 *
 * A status column with no ledger beside it answers "where is it" and destroys
 * "what has happened to it" -- and the second question is the one a
 * contributor who handed over their father's sermons actually asks.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { Prisma, ProcessingActor, ResourceStatus } from '@prisma/client'
import { assertTransition, STATUS_LABELS } from '@/lib/knowledge/resource-status'

export interface AdvanceInput {
  resourceId: string
  to: ResourceStatus
  actor: ProcessingActor
  actorUserId?: string | null
  /** Shown to the contributor verbatim, so it is written for them to read. */
  note?: string | null
  /** Extra columns to set in the same transaction, e.g. a review note. */
  data?: Prisma.KnowledgeResourceUpdateInput
  /** Expected current status. Given, the move is refused if it has changed. */
  expect?: ResourceStatus
}

export type AdvanceResult =
  | { ok: true; from: ResourceStatus; to: ResourceStatus }
  /** Already there. Not an error: a retried request should be a no-op. */
  | { ok: true; from: ResourceStatus; to: ResourceStatus; noop: true }
  | { ok: false; reason: 'UNKNOWN_RESOURCE' | 'RACED' }

/**
 * Moves a resource, writing the ledger entry with it.
 *
 * The update is conditional on the status we read, so two workers that both
 * saw EMBEDDING cannot both promote the same resource to READY. Losing that
 * race is reported as RACED rather than thrown: the other caller did the work,
 * and nothing is wrong.
 */
export async function advanceResource(input: AdvanceInput): Promise<AdvanceResult> {
  const current = await prisma.knowledgeResource.findUnique({
    where: { id: input.resourceId },
    select: { status: true },
  })
  if (!current) return { ok: false, reason: 'UNKNOWN_RESOURCE' }
  if (input.expect && current.status !== input.expect) return { ok: false, reason: 'RACED' }

  // Idempotent on purpose. A job runner that crashed after the update and
  // before the commit will try again, and a duplicate ledger entry saying the
  // resource became EMBEDDING twice would be a worse record than one saying it
  // became EMBEDDING once.
  if (current.status === input.to) {
    return { ok: true, from: current.status, to: input.to, noop: true }
  }

  assertTransition(current.status, input.to)

  const moved = await prisma.$transaction(async (tx) => {
    const changed = await tx.knowledgeResource.updateMany({
      where: { id: input.resourceId, status: current.status },
      data: { ...(input.data ?? {}), status: input.to } as Prisma.KnowledgeResourceUpdateManyMutationInput,
    })
    if (changed.count === 0) return false

    await tx.resourceProcessingEvent.create({
      data: {
        resourceId: input.resourceId,
        fromStatus: current.status,
        toStatus: input.to,
        actor: input.actor,
        actorUserId: input.actorUserId ?? null,
        note: input.note ?? null,
      },
    })
    return true
  })

  if (!moved) return { ok: false, reason: 'RACED' }
  return { ok: true, from: current.status, to: input.to }
}

export interface TimelineEntry {
  at: Date
  status: ResourceStatus
  label: string
  detail: string
  waitingOn: 'CONTRIBUTOR' | 'MYVOW' | 'NOBODY'
  /** The note written at the time, if any. Never generated. */
  note: string | null
  /** Who moved it. Staff and system are both "MyVow" to a contributor. */
  actor: ProcessingActor
}

/**
 * The timeline as the portal shows it: oldest first, with words.
 *
 * The staff member's user id is deliberately NOT included. A contributor is
 * owed the account of what happened to their material, not the name of the
 * employee who read it -- and a note signed by a named reviewer invites a reply
 * to a person rather than to the queue.
 */
export async function resourceTimeline(resourceId: string, limit = 100): Promise<TimelineEntry[]> {
  const rows = await prisma.resourceProcessingEvent.findMany({
    where: { resourceId },
    orderBy: { at: 'asc' },
    take: limit,
    select: { at: true, toStatus: true, note: true, actor: true },
  })
  return rows.map((row) => ({
    at: row.at,
    status: row.toStatus,
    label: STATUS_LABELS[row.toStatus].label,
    detail: STATUS_LABELS[row.toStatus].detail,
    waitingOn: STATUS_LABELS[row.toStatus].waitingOn,
    note: row.note,
    actor: row.actor,
  }))
}
