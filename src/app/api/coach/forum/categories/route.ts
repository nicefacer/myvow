import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerForum, requireActor, limitWrites, parseBody } from '@/lib/coach-forum/http'
import { listCategories, createCategory } from '@/lib/coach-forum/forum'

export const dynamic = 'force-dynamic'

export async function GET() {
  return handle(async () => {
    const { forumId } = await requireOwnerForum()
    return NextResponse.json({ categories: await listCategories(forumId) })
  })
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).nullable().optional(),
})

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const input = await parseBody(req, createSchema)
    const category = await createCategory(forumId, input.name, input.description ?? null)
    return NextResponse.json({ category }, { status: 201 })
  })
}
