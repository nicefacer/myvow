/**
 * Slice 15b: block / unblock a user. Fail-closed: 401 without a session, 400 on
 * a malformed body or a self-block.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { blockUser, unblockUser, BlockValidationError } from '@/lib/social/block'

const bodySchema = z.object({ userId: z.string().min(1).max(200) })

async function resolveUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user) return null
  const id = (session.user as { id?: string }).id
  if (id) return id
  const email = session.user.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  return user?.id ?? null
}

async function handle(request: NextRequest, action: 'block' | 'unblock') {
  const callerId = await resolveUserId()
  if (!callerId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A user is required.' }, { status: 400 })
  const { userId } = parsed.data
  if (userId === callerId) return NextResponse.json({ error: 'You cannot block yourself.' }, { status: 400 })

  try {
    if (action === 'block') {
      const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
      if (!target) return NextResponse.json({ error: 'User not found.' }, { status: 404 })
      await blockUser(callerId, userId)
    } else {
      await unblockUser(callerId, userId)
    }
  } catch (err) {
    if (err instanceof BlockValidationError) return NextResponse.json({ error: err.message }, { status: 400 })
    throw err
  }
  return NextResponse.json({ ok: true })
}

export async function POST(request: NextRequest) {
  return handle(request, 'block')
}

export async function DELETE(request: NextRequest) {
  return handle(request, 'unblock')
}
