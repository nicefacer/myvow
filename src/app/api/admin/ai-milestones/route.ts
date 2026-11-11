import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAdminSession } from '@/lib/security/admin-guard'

/**
 * Milestone CRUD for the back office.
 *
 * Middleware gates everything under /api/admin to an authenticated ADMIN or
 * SUPER_ADMIN that has cleared the code step-up. Each handler below checks
 * again against the database, so middleware is not the only gate on an admin
 * write path -- the same second layer the shop admin routes have.
 */

const milestoneSchema = z.object({
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(2000),
  detail: z.string().trim().max(4000).optional().nullable(),
  status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED']),
  period: z.string().trim().min(1).max(60),
  targetDate: z.string().datetime().optional().nullable(),
  completedAt: z.string().datetime().optional().nullable(),
  progress: z.number().int().min(0).max(100),
  sortOrder: z.number().int().min(0).max(9999),
  isPublished: z.boolean(),
})

/** Every milestone, drafts included. */
export async function GET() {
  const guard = await requireAdminSession()
  if (!guard.ok) return guard.response

  const milestones = await prisma.aiMilestone.findMany({
    orderBy: [{ targetDate: 'asc' }, { sortOrder: 'asc' }],
  })
  return NextResponse.json({ milestones })
}

/** Create a milestone. */
export async function POST(request: NextRequest) {
  const guard = await requireAdminSession()
  if (!guard.ok) return guard.response

  const parsed = milestoneSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid milestone.' },
      { status: 400 }
    )
  }

  const { targetDate, completedAt, detail, ...rest } = parsed.data
  const milestone = await prisma.aiMilestone.create({
    data: {
      ...rest,
      detail: detail || null,
      targetDate: targetDate ? new Date(targetDate) : null,
      completedAt: completedAt ? new Date(completedAt) : null,
    },
  })

  return NextResponse.json({ milestone }, { status: 201 })
}
