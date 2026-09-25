import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const bodySchema = z.object({ decision: z.enum(['APPROVE', 'REJECT']) })
const TYPES = ['village_post', 'village_comment', 'group_post'] as const

export async function POST(
  req: Request,
  { params }: { params: Promise<{ type: string; id: string }> }
) {
  const { type, id } = await params
  if (!TYPES.includes(type as (typeof TYPES)[number])) {
    return NextResponse.json({ error: 'Unknown content type' }, { status: 400 })
  }

  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const staff = await prisma.user.findUnique({ where: { email: session.user.email }, select: { role: true } })
  if (!staff || !['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(staff.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const status = parsed.data.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED'

  if (type === 'village_post') {
    await prisma.covenantCommunityPost.update({ where: { id }, data: { moderationStatus: status } })
  } else if (type === 'village_comment') {
    await prisma.covenantCommunityComment.update({ where: { id }, data: { moderationStatus: status } })
  } else {
    await prisma.groupPost.update({ where: { id }, data: { moderationStatus: status } })
  }

  return NextResponse.json({ ok: true })
}
