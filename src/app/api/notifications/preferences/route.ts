import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import {
  CATEGORIES,
  DEFAULT_PREFS,
  isValidCategory,
  type ChannelPrefs,
  type NotificationCategory,
} from '@/lib/notifications/categories'

type PrefMap = Record<NotificationCategory, ChannelPrefs>

async function readJson(request: NextRequest): Promise<any | null> {
  try {
    return await request.json()
  } catch {
    return null
  }
}

async function currentUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  const id = (session?.user as any)?.id
  return typeof id === 'string' && id ? id : null
}

/** Saved rows merged over DEFAULT_PREFS, for every known category. */
async function loadPrefs(userId: string): Promise<PrefMap> {
  const rows = await prisma.notificationPreference.findMany({
    where: { userId },
    select: { category: true, email: true, push: true },
  })
  const out = {} as PrefMap
  for (const c of CATEGORIES) out[c] = { ...DEFAULT_PREFS[c] }
  for (const r of rows) {
    if (isValidCategory(r.category)) out[r.category] = { email: r.email, push: r.push }
  }
  return out
}

/**
 * GET /api/notifications/preferences
 * The caller's per-category map { [category]: { email, push } }. In-app is always on and is not
 * part of this map.
 */
export async function GET() {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json(await loadPrefs(userId))
}

interface Change {
  category: NotificationCategory
  email?: boolean
  push?: boolean
}

/** Returns the validated changes, or null if the body is malformed. */
function parseChanges(body: any): Change[] | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null

  const entries: Array<[unknown, any]> = []
  if ('category' in body) {
    entries.push([body.category, body])
  } else {
    for (const [k, v] of Object.entries(body)) entries.push([k, v])
  }
  if (entries.length === 0) return null

  const changes: Change[] = []
  for (const [category, v] of entries) {
    if (!isValidCategory(category)) return null
    if (!v || typeof v !== 'object') return null
    const change: Change = { category }
    if (v.email !== undefined) {
      if (typeof v.email !== 'boolean') return null
      change.email = v.email
    }
    if (v.push !== undefined) {
      if (typeof v.push !== 'boolean') return null
      change.push = v.push
    }
    if (change.email === undefined && change.push === undefined) return null
    changes.push(change)
  }
  return changes
}

/**
 * PUT /api/notifications/preferences
 * Body: { category, email?, push? } or a map { [category]: { email?, push? } }
 * (the same shape GET returns). Upserts the caller's own rows
 * only; any unknown category or non-boolean value rejects the whole request
 * with 400 and writes nothing. A field that is not sent keeps its current
 * value (the saved one, else the category default).
 */
export async function PUT(request: NextRequest) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const changes = parseChanges(await readJson(request))
  if (!changes) return NextResponse.json({ error: 'Invalid preferences' }, { status: 400 })

  const current = await loadPrefs(userId)
  await prisma.$transaction(
    changes.map((c) => {
      const email = c.email ?? current[c.category].email
      const push = c.push ?? current[c.category].push
      return prisma.notificationPreference.upsert({
        where: { userId_category: { userId, category: c.category } },
        create: { userId, category: c.category, email, push },
        update: { email, push },
      })
    }),
  )
  return NextResponse.json(await loadPrefs(userId))
}
