import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { ALERT_SEVERITIES, CATEGORIES, SEVERITIES } from '@/lib/notifications/categories'

export const dynamic = 'force-dynamic'

const MAX_PAGE = 50

const listQuery = z.object({
  unread: z.enum(['true', 'false']).optional(),
  category: z.enum(CATEGORIES).optional(),
  severity: z.enum(SEVERITIES).optional(),
  /** Only ACTION/URGENT notices (the alert strip). */
  alerts: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
  /** id of the last row of the previous page (createdAt-desc order). */
  cursor: z.string().min(1).max(64).optional(),
})

const updateBody = z.union([
  z.object({ markAllRead: z.literal(true), category: z.enum(CATEGORIES).optional() }),
  z.object({ notificationIds: z.array(z.string().min(1).max(64)).min(1).max(200) }),
])

async function sessionUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  const id = (session?.user as { id?: unknown } | undefined)?.id
  return typeof id === 'string' && id ? id : null
}

/**
 * GET /api/notifications -- the caller's own notices, newest first, plus the
 * counts the bell needs (unread, unread alerts, unread per category). Never
 * anyone else's: every query is scoped to the session user.
 */
export async function GET(request: NextRequest) {
  const userId = await sessionUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = listQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid query' }, { status: 400 })
  const q = parsed.data
  const take = q.limit ?? MAX_PAGE

  const where = {
    userId,
    ...(q.unread === 'true' ? { isRead: false } : {}),
    ...(q.category ? { category: q.category } : {}),
    ...(q.severity ? { severity: q.severity } : {}),
    ...(q.alerts === 'true' ? { severity: { in: [...ALERT_SEVERITIES] } } : {}),
  }

  const [rows, total, unreadCount, alertCount, byCategory] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: take + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        category: true,
        severity: true,
        title: true,
        message: true,
        link: true,
        isRead: true,
        createdAt: true,
      },
    }),
    prisma.notification.count({ where: { userId } }),
    prisma.notification.count({ where: { userId, isRead: false } }),
    prisma.notification.count({
      where: { userId, isRead: false, severity: { in: [...ALERT_SEVERITIES] } },
    }),
    prisma.notification.groupBy({
      by: ['category'],
      where: { userId, isRead: false },
      _count: { _all: true },
    }),
  ])

  const hasMore = rows.length > take
  const notifications = hasMore ? rows.slice(0, take) : rows
  const unreadByCategory: Record<string, number> = {}
  for (const row of byCategory) unreadByCategory[row.category] = row._count._all

  return NextResponse.json({
    notifications,
    total,
    unreadCount,
    alertCount,
    unreadByCategory,
    nextCursor: hasMore ? notifications[notifications.length - 1]?.id ?? null : null,
  })
}

/** PUT /api/notifications -- mark some, all, or all-in-a-category as read. Own rows only. */
export async function PUT(request: NextRequest) {
  const userId = await sessionUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = updateBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const body = parsed.data

  const result =
    'markAllRead' in body
      ? await prisma.notification.updateMany({
          where: { userId, isRead: false, ...(body.category ? { category: body.category } : {}) },
          data: { isRead: true },
        })
      : await prisma.notification.updateMany({
          // userId in the filter: another person's ids are silently ignored.
          where: { id: { in: body.notificationIds }, userId },
          data: { isRead: true },
        })

  return NextResponse.json({ success: true, updated: result.count })
}
