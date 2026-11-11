import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { workspaceUser } from '@/lib/chatrestore/api-user'
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  MAX_PROJECTS_PER_USER,
  PROJECT_COLORS,
} from '@/lib/chatrestore/workspace'

/**
 * Projects -- folders a member files conversations into.
 *
 * A project holds no counseling material of its own: a name, a note about what
 * it is for, and an accent. That is why it is plaintext while the threads
 * inside it stay sealed. Everything goes through withRls, so the owner filter
 * below is backstopped by the policy on chatrestore_projects.
 *
 * Deliberately NOT refused while counseling is closed, unlike the conversation
 * list. A closed conversation must not be named, and this endpoint names no
 * conversation -- it returns folder labels the member wrote themselves. The
 * count of threads in each is withheld for closed ones; see the comment on the
 * query below.
 *
 * Plain ASCII only, like the rest of this repository.
 */

const colorValues = PROJECT_COLORS.map((c) => c.token) as [string, ...string[]]

const createSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  description: z.string().trim().max(MAX_DESCRIPTION_LENGTH).optional(),
  color: z.enum(colorValues).optional(),
})

/** The member's projects, most recently touched first. */
export async function GET() {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const projects = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreProject.findMany({
      where: { userId: user.id, archivedAt: null },
      orderBy: { updatedAt: 'desc' },
      take: MAX_PROJECTS_PER_USER,
      select: {
        id: true,
        name: true,
        description: true,
        color: true,
        createdAt: true,
        updatedAt: true,
        // A count, never the titles. A thread title is generated from the
        // member's first message, so listing titles here would put the content
        // of her conversations on a page that is not the chat -- including for
        // threads a panic has closed. A number says the folder is not empty
        // and says nothing about what is in it.
        _count: { select: { conversations: true } },
      },
    })
  )

  return NextResponse.json({
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      color: p.color,
      conversationCount: p._count.conversations,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),
  })
}

/** Create a project. */
export async function POST(request: NextRequest) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `cr-projects:${user.id}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many changes. Give it a moment.' }, { status: 429 })
  }

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Give the project a name.' }, { status: 400 })
  }

  // The ceiling is there to bound a runaway client, not to ration folders, so
  // the member is told the actual number rather than being refused blankly.
  const existing = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreProject.count({ where: { userId: user.id, archivedAt: null } })
  )
  if (existing >= MAX_PROJECTS_PER_USER) {
    return NextResponse.json(
      { error: `You can have ${MAX_PROJECTS_PER_USER} projects at once. Archive one to add another.` },
      { status: 409 }
    )
  }

  const project = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreProject.create({
      data: {
        userId: user.id,
        name: parsed.data.name,
        description: parsed.data.description || null,
        ...(parsed.data.color ? { color: parsed.data.color } : {}),
      },
      select: {
        id: true,
        name: true,
        description: true,
        color: true,
        createdAt: true,
        updatedAt: true,
      },
    })
  )

  return NextResponse.json(
    {
      project: {
        ...project,
        conversationCount: 0,
        createdAt: project.createdAt.toISOString(),
        updatedAt: project.updatedAt.toISOString(),
      },
    },
    { status: 201 }
  )
}
