import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { respondToHandoff } from '@/lib/counselor/case-handoff'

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

const schema = z.object({ handoffId: z.string().uuid(), accept: z.boolean() })

/**
 * POST /api/client/case-handoff
 *
 * The client accepts or declines a proposed handoff of their case. Only the
 * client the case belongs to may respond -- respondToHandoff matches the acting
 * user's subject token to the handoff's. Accepting records agreement and lets
 * the receiving counselor open a new, consented engagement; it grants no access
 * on its own.
 */
export async function POST(req: Request) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = schema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A handoffId and accept flag are required.' }, { status: 400 })
  }

  const result = await respondToHandoff({
    handoffId: parsed.data.handoffId,
    actingUserId: userId,
    accept: parsed.data.accept,
  })
  if (!result.ok) {
    const status = result.reason === 'not_found' ? 404 : result.reason === 'not_your_case' ? 403 : 409
    const message =
      result.reason === 'not_found'
        ? 'No such handoff.'
        : result.reason === 'not_your_case'
          ? 'This handoff is not yours to answer.'
          : 'This handoff has already been answered.'
    return NextResponse.json({ error: message }, { status })
  }
  return NextResponse.json({ ok: true, status: result.status })
}
