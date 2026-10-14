import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerForum, requireActor, limitWrites, parseBody } from '@/lib/coach-forum/http'
import { updateCategory, deleteCategory } from '@/lib/coach-forum/forum'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ categoryId: string }> }

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).nullable(),
    sortOrder: z.number().int().min(0).max(1000),
  })
  .partial()

export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const { categoryId } = await params
    const patch = await parseBody(req, patchSchema)
    const category = await updateCategory(forumId, categoryId, patch)
    return NextResponse.json({ category })
  })
}

export async function DELETE(_req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const { categoryId } = await params
    await deleteCategory(forumId, categoryId)
    return NextResponse.json({ ok: true })
  })
}
