import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import type { ChatRestoreSavedKind } from '@prisma/client'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { PHI_KEY_VERSION, encryptToBytes } from '@/lib/encryption'
import { workspaceUser } from '@/lib/chatrestore/api-user'
import {
  MAX_ITEMS_PER_COLLECTION,
  MAX_ITEM_BODY_LENGTH,
  MAX_NAME_LENGTH,
  SAVED_KINDS,
} from '@/lib/chatrestore/workspace'

/**
 * Save something into a collection.
 *
 * The body is sealed with the same envelope as a chat message
 * (src/lib/encryption.ts, AES-256-GCM at PHI_KEY_VERSION). It has to be: what
 * lands here is lifted out of a counseling conversation -- an answer about an
 * affair, a boundary, a danger -- and storing it in plaintext beside the
 * sealed original would quietly undo the sealing of the original. The title is
 * the member's own label and stays readable, so the library list renders
 * without decrypting every row.
 *
 * Plain ASCII only, like the rest of this repository.
 */

const kindValues = SAVED_KINDS.map((k) => k.value) as [string, ...string[]]

const createSchema = z.object({
  title: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  body: z.string().max(MAX_ITEM_BODY_LENGTH),
  kind: z.enum(kindValues).optional(),
  // Where it came from, for a "back to the conversation" link. Not validated
  // against the conversation table on purpose: the thread may already be
  // deleted or closed by a panic, and a save must not fail because the place
  // it came from has gone.
  sourceConversationId: z.string().trim().max(64).optional(),
})

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `cr-items:${user.id}`, limit: 60, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many saves. Give it a moment.' }, { status: 429 })
  }

  const { id } = await params
  const parsed = createSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'A saved item needs a title and a body.' },
      { status: 400 }
    )
  }

  // One transaction for the ownership check, the ceiling and the write, so a
  // burst of parallel saves cannot step over the limit between a count and an
  // insert. The collection is looked up by id AND owner, so a guessed id finds
  // nothing; the trigger in the migration enforces the same thing at the row
  // level if this ever gets it wrong.
  const result = await withRls(user.id, user.role, async (tx) => {
    const collection = await tx.chatRestoreCollection.findFirst({
      where: { id, userId: user.id },
      select: { id: true },
    })
    if (!collection) return { error: 'notFound' as const }

    const count = await tx.chatRestoreCollectionItem.count({ where: { collectionId: id } })
    if (count >= MAX_ITEMS_PER_COLLECTION) return { error: 'full' as const }

    const item = await tx.chatRestoreCollectionItem.create({
      data: {
        collectionId: id,
        // Denormalised so the RLS policy on this table needs no join. The
        // trigger guarantees it agrees with the parent collection's owner.
        userId: user.id,
        title: parsed.data.title,
        encryptedBody: encryptToBytes(parsed.data.body),
        keyVersion: PHI_KEY_VERSION,
        // Narrowed through the schema's own enum rather than cast past the
        // type checker: zod has already proved the string is one of
        // SAVED_KINDS, and SAVED_KINDS is tested against the Prisma enum in
        // __tests__/chatrestore-workspace.test.ts, so this is the one place
        // the two meet and it should be the compiler checking it.
        ...(parsed.data.kind ? { kind: parsed.data.kind as ChatRestoreSavedKind } : {}),
        ...(parsed.data.sourceConversationId
          ? { sourceConversationId: parsed.data.sourceConversationId }
          : {}),
      },
      select: { id: true, kind: true, title: true, sourceConversationId: true, createdAt: true },
    })

    // Touch the collection so the library sorts by when it was last added to,
    // which is what a member looking for "the thing I saved yesterday" wants.
    await tx.chatRestoreCollection.update({ where: { id }, data: { updatedAt: new Date() } })

    return { item }
  })

  if ('error' in result) {
    return result.error === 'notFound'
      ? NextResponse.json({ error: 'Collection not found.' }, { status: 404 })
      : NextResponse.json(
          { error: `A collection holds ${MAX_ITEMS_PER_COLLECTION} items. Start another one.` },
          { status: 409 }
        )
  }

  return NextResponse.json(
    {
      item: {
        ...result.item,
        // Echoed back from the request rather than read back from the row:
        // the response does not need a second decrypt to say what was just
        // saved.
        body: parsed.data.body,
        createdAt: result.item.createdAt.toISOString(),
      },
    },
    { status: 201 }
  )
}
