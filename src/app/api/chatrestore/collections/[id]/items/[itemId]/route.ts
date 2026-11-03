import { NextRequest, NextResponse } from 'next/server'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { workspaceUser } from '@/lib/chatrestore/api-user'

/**
 * Remove one saved item.
 *
 * Scoped on the item id, its collection and the owner at once, so a guessed id
 * from either half matches nothing. There is no soft delete: the member put
 * this here deliberately and is taking it out deliberately, and a library that
 * keeps what you removed is not a library you would trust with a verse about
 * your marriage.
 *
 * Plain ASCII only, like the rest of this repository.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const user = await workspaceUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `cr-items:${user.id}`, limit: 60, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many changes. Give it a moment.' }, { status: 429 })
  }

  const { id, itemId } = await params
  const deleted = await withRls(user.id, user.role, (tx) =>
    tx.chatRestoreCollectionItem.deleteMany({
      where: { id: itemId, collectionId: id, userId: user.id },
    })
  )

  if (deleted.count === 0) {
    return NextResponse.json({ error: 'Item not found.' }, { status: 404 })
  }

  return NextResponse.json({ deleted: true })
}
