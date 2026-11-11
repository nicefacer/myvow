import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { decryptFromBytes } from '@/lib/encryption'
import { workspaceUser } from '@/lib/chatrestore/api-user'
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_ITEMS_PER_COLLECTION,
  MAX_NAME_LENGTH,
} from '@/lib/chatrestore/workspace'

/**
 * One collection, with its items opened.
 *
 * This is the only endpoint that decrypts a saved body, and it does it for one
 * collection the caller owns. The list endpoint beside it returns names and
 * counts and never touches a body, so browsing the library does not decrypt
 * anything.
 *
 * Plain ASCII only, like the rest of this repository.
 */

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_NAME_LENGTH).optional(),
    description: z.string().trim().max(MAX_DESCRIPTION_LENGTH).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change.' })

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const collection = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreCollection.findFirst({
      // Owner in the filter, not checked afterwards: a guessed id finds
      // nothing rather than finding a row this handler then has to refuse.
      where: { id, userId: user.id },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        items: {
          orderBy: { createdAt: 'desc' },
          take: MAX_ITEMS_PER_COLLECTION,
          select: {
            id: true,
            kind: true,
            title: true,
            encryptedBody: true,
            sourceConversationId: true,
            createdAt: true,
          },
        },
      },
    })
  )

  if (!collection) {
    return NextResponse.json({ error: 'Collection not found.' }, { status: 404 })
  }

  return NextResponse.json({
    collection: {
      id: collection.id,
      name: collection.name,
      description: collection.description,
      createdAt: collection.createdAt.toISOString(),
      updatedAt: collection.updatedAt.toISOString(),
      items: collection.items.map((item) => ({
        id: item.id,
        kind: item.kind,
        title: item.title,
        // A row whose body will not open is served with an empty body and the
        // rest of its fields intact, rather than failing the whole request.
        // The alternative is one unreadable item making an entire library
        // inaccessible -- and the key version that cannot read it is a
        // deployment problem, not something the member can act on.
        body: item.encryptedBody ? safeOpen(item.encryptedBody) : '',
        sourceConversationId: item.sourceConversationId,
        createdAt: item.createdAt.toISOString(),
      })),
    },
  })
}

/** Decrypt, or give back nothing and leave a trace. Never throws. */
function safeOpen(sealed: Buffer): string {
  try {
    return decryptFromBytes(sealed)
  } catch (err) {
    // No ciphertext, no id, no address in the log -- only that one row in this
    // table would not open.
    console.error(
      '[chatrestore-collections] a saved item could not be opened',
      err instanceof Error ? err.message : 'unknown error'
    )
    return ''
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `cr-collections:${user.id}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many changes. Give it a moment.' }, { status: 429 })
  }

  const { id } = await params
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const { name, description } = parsed.data
  const updated = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreCollection.updateMany({
      where: { id, userId: user.id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description: description || null } : {}),
      },
    })
  )

  if (updated.count === 0) {
    return NextResponse.json({ error: 'Collection not found.' }, { status: 404 })
  }

  return NextResponse.json({ updated: true })
}

/**
 * Delete a collection and everything in it.
 *
 * Cascading is right here and wrong for projects: a project is a view over
 * conversations that exist independently, while a collection item exists only
 * inside its collection. Deleting the library means deleting what was in it,
 * which is what the member asked for.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `cr-collections:${user.id}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many changes. Give it a moment.' }, { status: 429 })
  }

  const { id } = await params
  const deleted = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreCollection.deleteMany({ where: { id, userId: user.id } })
  )

  if (deleted.count === 0) {
    return NextResponse.json({ error: 'Collection not found.' }, { status: 404 })
  }

  return NextResponse.json({ deleted: true })
}
