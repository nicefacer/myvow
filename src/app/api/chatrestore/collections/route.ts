import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { workspaceUser } from '@/lib/chatrestore/api-user'
import {
  MAX_COLLECTIONS_PER_USER,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
} from '@/lib/chatrestore/workspace'

/**
 * Collections -- the member's library.
 *
 * What a collection is for: a conversation can be closed by a panic, locked by
 * the safety layer, or deleted by the member, and anything useful in it goes
 * with it. The library is the copy that survives that -- the passage that
 * helped, the prayer, the assignment -- kept deliberately rather than by
 * accident.
 *
 * The item bodies are sealed (see the items route). This endpoint deals only
 * in collection names and counts, which the member wrote themselves.
 *
 * Plain ASCII only, like the rest of this repository.
 */

const createSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  description: z.string().trim().max(MAX_DESCRIPTION_LENGTH).optional(),
})

export async function GET() {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const collections = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreCollection.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: 'desc' },
      take: MAX_COLLECTIONS_PER_USER,
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { items: true } },
      },
    })
  )

  return NextResponse.json({
    collections: collections.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      itemCount: c._count.items,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),
  })
}

export async function POST(request: NextRequest) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `cr-collections:${user.id}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many changes. Give it a moment.' }, { status: 429 })
  }

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Give the collection a name.' }, { status: 400 })
  }

  const existing = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreCollection.count({ where: { userId: user.id } })
  )
  if (existing >= MAX_COLLECTIONS_PER_USER) {
    return NextResponse.json(
      { error: `You can have ${MAX_COLLECTIONS_PER_USER} collections. Delete one to add another.` },
      { status: 409 }
    )
  }

  const collection = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreCollection.create({
      data: {
        userId: user.id,
        name: parsed.data.name,
        description: parsed.data.description || null,
      },
      select: { id: true, name: true, description: true, createdAt: true, updatedAt: true },
    })
  )

  return NextResponse.json(
    {
      collection: {
        ...collection,
        itemCount: 0,
        createdAt: collection.createdAt.toISOString(),
        updatedAt: collection.updatedAt.toISOString(),
      },
    },
    { status: 201 }
  )
}
