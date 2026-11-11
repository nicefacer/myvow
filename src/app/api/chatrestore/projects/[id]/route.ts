import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { workspaceUser } from '@/lib/chatrestore/api-user'
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  PROJECT_COLORS,
} from '@/lib/chatrestore/workspace'

/**
 * Rename, recolour, archive or delete one project.
 *
 * Every write is scoped with `userId` as well as `id`, so a guessed id belongs
 * to nobody and updates nothing -- and the RLS policy on the table says the
 * same thing a second time. updateMany/deleteMany rather than update/delete
 * for exactly that reason: they take a filter, so ownership is part of the
 * statement instead of something checked in a separate read first.
 *
 * Plain ASCII only, like the rest of this repository.
 */

const colorValues = PROJECT_COLORS.map((c) => c.token) as [string, ...string[]]

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_NAME_LENGTH).optional(),
    description: z.string().trim().max(MAX_DESCRIPTION_LENGTH).nullable().optional(),
    color: z.enum(colorValues).optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change.' })

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `cr-projects:${user.id}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many changes. Give it a moment.' }, { status: 429 })
  }

  const { id } = await params
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const { name, description, color, archived } = parsed.data
  const updated = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreProject.updateMany({
      where: { id, userId: user.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
        ...(color !== undefined ? { color } : {}),
        // Archiving is a timestamp rather than a flag, so the list can be
        // ordered by when things were put away and an un-archive is one write.
        ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
      },
    })
  )

  if (updated.count === 0) {
    return NextResponse.json({ error: 'Project not found.' }, { status: 404 })
  }

  return NextResponse.json({ updated: true })
}

/**
 * Delete a project.
 *
 * The conversations filed under it are NOT deleted. The foreign key is ON
 * DELETE SET NULL, so they are unfiled and stay in the chat list where the
 * member left them. Deleting a folder must never be a way to lose a
 * conversation -- someone tidying up at a bad moment should not be able to
 * destroy the record of what they were working through.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `cr-projects:${user.id}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many changes. Give it a moment.' }, { status: 429 })
  }

  const { id } = await params
  const deleted = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreProject.deleteMany({ where: { id, userId: user.id } })
  )

  if (deleted.count === 0) {
    return NextResponse.json({ error: 'Project not found.' }, { status: 404 })
  }

  return NextResponse.json({ deleted: true })
}
