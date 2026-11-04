import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminSession } from '@/lib/security/admin-guard'

/** Partial update — the editor sends only what changed. */
const patchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  summary: z.string().trim().min(1).max(2000).optional(),
  detail: z.string().trim().max(4000).nullable().optional(),
  status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED']).optional(),
  period: z.string().trim().min(1).max(60).optional(),
  targetDate: z.string().datetime().nullable().optional(),
  completedAt: z.string().datetime().nullable().optional(),
  progress: z.number().int().min(0).max(100).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  isPublished: z.boolean().optional(),
})

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Second layer behind the middleware gate on /api/admin: this route writes,
  // and should not have one mechanism as its only check.
  const guard = await requireAdminSession()
  if (!guard.ok) return guard.response

  const { id } = await params

  const parsed = patchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid milestone.' },
      { status: 400 }
    )
  }

  const existing = await prisma.aiMilestone.findUnique({ where: { id }, select: { id: true } })
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { targetDate, completedAt, ...rest } = parsed.data
  const milestone = await prisma.aiMilestone.update({
    where: { id },
    data: {
      ...rest,
      // `undefined` leaves the column alone; `null` clears it.
      ...(targetDate !== undefined
        ? { targetDate: targetDate ? new Date(targetDate) : null }
        : {}),
      ...(completedAt !== undefined
        ? { completedAt: completedAt ? new Date(completedAt) : null }
        : {}),
    },
  })

  return NextResponse.json({ milestone })
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireAdminSession()
  if (!guard.ok) return guard.response

  const { id } = await params

  const existing = await prisma.aiMilestone.findUnique({ where: { id }, select: { id: true } })
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  await prisma.aiMilestone.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
