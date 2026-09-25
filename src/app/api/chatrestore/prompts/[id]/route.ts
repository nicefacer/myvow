import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { updateSavedPrompt, deleteSavedPrompt } from '@/lib/prompts/saved-prompts'

export const dynamic = 'force-dynamic'

async function currentUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  return user?.id ?? null
}

const patchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  body: z.string().trim().min(1).max(8000).optional(),
  scope: z.enum(['PRIVATE', 'CHURCH']).optional(),
  churchId: z.string().uuid().nullish(),
})

const STATUS: Record<string, number> = { not_found: 404, forbidden: 403, not_a_member: 403 }

/** PATCH /api/chatrestore/prompts/{id} -- edit or re-scope a prompt. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const parsed = patchSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please check the prompt fields.' }, { status: 400 })
  }

  const result = await updateSavedPrompt(userId, id, parsed.data)
  if (!result.ok) {
    const message =
      result.reason === 'not_a_member'
        ? 'You can only share a prompt with a church you are a member of.'
        : result.reason === 'forbidden'
          ? 'You can only edit your own prompts.'
          : 'No such prompt.'
    return NextResponse.json({ error: message }, { status: STATUS[result.reason] })
  }
  return NextResponse.json({ ok: true })
}

/** DELETE /api/chatrestore/prompts/{id} -- the author, or a church admin of a shared prompt. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const result = await deleteSavedPrompt(userId, id)
  if (!result.ok) {
    const message = result.reason === 'forbidden' ? 'You cannot delete this prompt.' : 'No such prompt.'
    return NextResponse.json({ error: message }, { status: STATUS[result.reason] })
  }
  return NextResponse.json({ ok: true })
}
