import { prisma } from '@/lib/prisma'
import { ALERT_SEVERITIES } from '@/lib/notifications/categories'

export interface AlertRow {
  id: string
  title: string
  message: string
  link: string | null
  category: string
  createdAt: string
}

export interface AlertSummary {
  rows: AlertRow[]
  total: number
}

export const ALERT_STRIP_LIMIT = 5

/**
 * The signed-in user's unread ACTION/URGENT notices for a dashboard home
 * (Slice 25b). Own rows only. Never throws: a dashboard must render even when
 * this side panel cannot, so any failure reads as "no alerts".
 */
export async function loadAlerts(userId: string, limit = ALERT_STRIP_LIMIT): Promise<AlertSummary> {
  try {
    const where = { userId, isRead: false, severity: { in: [...ALERT_SEVERITIES] } }
    const [rows, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: { id: true, title: true, message: true, link: true, category: true, createdAt: true },
      }),
      prisma.notification.count({ where }),
    ])
    return { rows: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })), total }
  } catch {
    return { rows: [], total: 0 }
  }
}
