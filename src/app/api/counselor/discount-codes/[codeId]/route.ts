import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { counselorForEmail } from '@/lib/pricing/redeem'

const patchSchema = z.object({ isActive: z.boolean() })

/** Owns-this-code check, used by both handlers below. */
async function ownedCode(email: string, codeId: string) {
  const counselor = await counselorForEmail(email)
  if (!counselor) return null
  const code = await prisma.discountCode.findUnique({
    where: { id: codeId },
    select: { id: true, ownerCounselorId: true },
  })
  if (!code || code.ownerCounselorId !== counselor.id) return null
  return code
}

export async function PATCH(req: Request, { params }: { params: Promise<{ codeId: string }> }) {
  const { codeId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const code = await ownedCode(session.user.email, codeId)
  if (!code) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  await prisma.discountCode.update({
    where: { id: codeId },
    data: { isActive: parsed.data.isActive },
  })
  return NextResponse.json({ ok: true })
}

/**
 * Deactivates rather than deletes.
 *
 * A code with redemptions is part of the financial record of those bookings,
 * so removing the row would orphan them.
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ codeId: string }> }) {
  const { codeId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const code = await ownedCode(session.user.email, codeId)
  if (!code) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  await prisma.discountCode.update({ where: { id: codeId }, data: { isActive: false } })
  return NextResponse.json({ ok: true })
}
