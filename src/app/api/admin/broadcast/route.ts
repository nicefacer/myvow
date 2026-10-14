import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { logAudit } from '@/lib/audit'
import { notifyMany } from '@/lib/notifications/notify'

/**
 * Admin broadcast (Slice 15c-1 / Task 5). ADMIN/SUPER_ADMIN only; fails closed.
 * Fans an 'announcements' notification out to every active account through
 * notifyMany (in-app row always; email/push per each user's own preference).
 */
async function requireAdmin() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, role: true } })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) return null
  return user
}

const broadcastSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
  message: z.string().trim().min(1, 'Message is required').max(1000),
  // Same-site path or https URL only; never javascript:/data: etc.
  link: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || /^\/(?!\/)/.test(v) || /^https:\/\//i.test(v), 'Link must be a site path or https URL')
    .optional()
    .nullable(),
})

const ID_BATCH = 1000

async function loadAllUserIds(): Promise<string[]> {
  const ids: string[] = []
  let cursor: string | undefined
  for (;;) {
    const batch = await prisma.user.findMany({
      where: { deletedAt: null },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: ID_BATCH,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })
    for (const u of batch) ids.push(u.id)
    if (batch.length < ID_BATCH) break
    cursor = batch[batch.length - 1].id
  }
  return ids
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { success } = rateLimit({ key: `admin-broadcast:${admin.id}`, limit: 5, windowMs: 600_000 })
  if (!success) return NextResponse.json({ error: 'Too many broadcasts. Try again later.' }, { status: 429 })

  const parsed = broadcastSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  }
  const { title, message } = parsed.data
  const link = parsed.data.link ? parsed.data.link : null

  const userIds = await loadAllUserIds()
  await notifyMany(userIds, { category: 'announcements', title, message, link })

  await logAudit({
    userId: admin.id,
    userEmail: admin.email,
    action: 'CREATE',
    entity: 'AdminBroadcast',
    changes: { recipientCount: { new: userIds.length } },
  })

  return NextResponse.json({ recipientCount: userIds.length })
}
