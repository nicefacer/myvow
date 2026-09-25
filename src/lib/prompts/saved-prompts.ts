/**
 * The Team plan's shared workspace: saved ChatRestore prompts.
 *
 * A prompt is either PRIVATE (its author's alone) or CHURCH (shared with every
 * ACTIVE member of one church). The visibility rule is the whole point of the
 * feature and lives here, once: a person sees their own prompts plus the
 * CHURCH-scoped prompts of every church they actively belong to, and nothing
 * else. Editing and deleting are the author's, except that a church admin may
 * remove a CHURCH prompt shared into their church -- a shared workspace needs a
 * janitor.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { canAdminister } from '@/lib/church/membership'

export interface SavedPromptView {
  id: string
  title: string
  body: string
  scope: 'PRIVATE' | 'CHURCH'
  churchId: string | null
  authorUserId: string
  /** True for the requesting user, so a UI can show edit controls. */
  mine: boolean
  updatedAt: Date
}

/** The active-church ids a user may share into or read shared prompts from. */
async function activeChurchIds(userId: string): Promise<string[]> {
  const rows = await prisma.churchMembership.findMany({
    where: { userId, status: 'ACTIVE' },
    select: { churchId: true },
  })
  return rows.map((r) => r.churchId)
}

export type CreateResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'not_a_member' }

/**
 * Saves a prompt.
 *
 * A CHURCH prompt may only be shared into a church the author is an ACTIVE
 * member of -- otherwise anyone could publish into any congregation's
 * workspace. A PRIVATE prompt never carries a churchId, so scope and churchId
 * cannot disagree.
 */
export async function createSavedPrompt(input: {
  authorUserId: string
  title: string
  body: string
  scope: 'PRIVATE' | 'CHURCH'
  churchId?: string | null
}): Promise<CreateResult> {
  let churchId: string | null = null
  if (input.scope === 'CHURCH') {
    if (!input.churchId) return { ok: false, reason: 'not_a_member' }
    const ids = await activeChurchIds(input.authorUserId)
    if (!ids.includes(input.churchId)) return { ok: false, reason: 'not_a_member' }
    churchId = input.churchId
  }

  const row = await prisma.savedPrompt.create({
    data: {
      authorUserId: input.authorUserId,
      title: input.title,
      body: input.body,
      scope: input.scope,
      churchId,
    },
    select: { id: true },
  })
  return { ok: true, id: row.id }
}

/** Every prompt a user may see: their own, plus their churches' shared ones. */
export async function listVisiblePrompts(userId: string): Promise<SavedPromptView[]> {
  const churchIds = await activeChurchIds(userId)
  const rows = await prisma.savedPrompt.findMany({
    where: {
      OR: [
        { authorUserId: userId },
        churchIds.length > 0
          ? { scope: 'CHURCH', churchId: { in: churchIds } }
          : { id: { in: [] } },
      ],
    },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      title: true,
      body: true,
      scope: true,
      churchId: true,
      authorUserId: true,
      updatedAt: true,
    },
  })
  return rows.map((r) => ({ ...r, mine: r.authorUserId === userId }))
}

/** Whether `userId` may edit or delete prompt `id`: the author, or a church admin of a shared one. */
async function canModify(userId: string, promptId: string): Promise<
  { ok: true; churchId: string | null; scope: string } | { ok: false; reason: 'not_found' | 'forbidden' }
> {
  const prompt = await prisma.savedPrompt.findUnique({
    where: { id: promptId },
    select: { authorUserId: true, churchId: true, scope: true },
  })
  if (!prompt) return { ok: false, reason: 'not_found' }
  if (prompt.authorUserId === userId) return { ok: true, churchId: prompt.churchId, scope: prompt.scope }

  // A church admin may remove a prompt shared into their church.
  if (prompt.scope === 'CHURCH' && prompt.churchId) {
    const membership = await prisma.churchMembership.findUnique({
      where: { churchId_userId: { churchId: prompt.churchId, userId } },
      select: { role: true, status: true },
    })
    if (membership?.status === 'ACTIVE' && canAdminister(membership.role)) {
      return { ok: true, churchId: prompt.churchId, scope: prompt.scope }
    }
  }
  return { ok: false, reason: 'forbidden' }
}

export type UpdateResult =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'forbidden' | 'not_a_member' }

/** Updates a prompt's title/body/scope. Only the author or an admin may. */
export async function updateSavedPrompt(
  userId: string,
  promptId: string,
  patch: { title?: string; body?: string; scope?: 'PRIVATE' | 'CHURCH'; churchId?: string | null }
): Promise<UpdateResult> {
  const allowed = await canModify(userId, promptId)
  if (!allowed.ok) return allowed

  const data: Record<string, unknown> = {}
  if (patch.title !== undefined) data.title = patch.title
  if (patch.body !== undefined) data.body = patch.body

  if (patch.scope !== undefined) {
    data.scope = patch.scope
    if (patch.scope === 'PRIVATE') {
      data.churchId = null
    } else {
      // Re-sharing must still be into a church the actor actively belongs to.
      const target = patch.churchId ?? allowed.churchId
      if (!target) return { ok: false, reason: 'not_a_member' }
      const ids = await activeChurchIds(userId)
      if (!ids.includes(target)) return { ok: false, reason: 'not_a_member' }
      data.churchId = target
    }
  }

  await prisma.savedPrompt.update({ where: { id: promptId }, data })
  return { ok: true }
}

/** Deletes a prompt. Only the author or a church admin of a shared one may. */
export async function deleteSavedPrompt(
  userId: string,
  promptId: string
): Promise<{ ok: true } | { ok: false; reason: 'not_found' | 'forbidden' }> {
  const allowed = await canModify(userId, promptId)
  if (!allowed.ok) return allowed
  await prisma.savedPrompt.delete({ where: { id: promptId } })
  return { ok: true }
}
