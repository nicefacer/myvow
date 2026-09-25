import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { createSavedPrompt, listVisiblePrompts } from '@/lib/prompts/saved-prompts'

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

/** GET /api/chatrestore/prompts -- the caller's own prompts and their churches' shared ones. */
export async function GET() {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ prompts: await listVisiblePrompts(userId) })
}

const createSchema = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(8000),
  scope: z.enum(['PRIVATE', 'CHURCH']).default('PRIVATE'),
  churchId: z.string().uuid().optional(),
})

/** POST /api/chatrestore/prompts -- save a prompt, optionally shared with a church. */
export async function POST(req: Request) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = createSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please check the prompt fields.', issues: parsed.error.flatten() }, { status: 400 })
  }

  const result = await createSavedPrompt({ authorUserId: userId, ...parsed.data })
  if (!result.ok) {
    return NextResponse.json(
      { error: 'You can only share a prompt with a church you are a member of.' },
      { status: 403 }
    )
  }
  return NextResponse.json({ id: result.id }, { status: 201 })
}
