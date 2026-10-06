import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const MAX_ENDPOINT = 2048
const MAX_KEY = 512
const MAX_UA = 512

function isString(v: unknown): v is string {
  return typeof v === 'string'
}

async function readJson(request: NextRequest): Promise<any | null> {
  try {
    return await request.json()
  } catch {
    return null
  }
}

function validEndpoint(v: unknown): v is string {
  if (!isString(v) || v.length === 0 || v.length > MAX_ENDPOINT) return false
  try {
    return new URL(v).protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * POST /api/notifications/push/subscribe
 * Body: the browser PushSubscription JSON ({ endpoint, keys: { p256dh, auth } },
 * optional userAgent). Upserts on endpoint, so re-subscribing is idempotent.
 * If the same browser endpoint was last used by another account on a shared
 * device, it is reassigned to the caller (the endpoint identifies the device).
 */
export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as any)?.id as string | undefined
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await readJson(request)
  const endpoint = body?.endpoint
  const p256dh = body?.keys?.p256dh
  const auth = body?.keys?.auth
  if (
    !validEndpoint(endpoint) ||
    !isString(p256dh) || p256dh.length === 0 || p256dh.length > MAX_KEY ||
    !isString(auth) || auth.length === 0 || auth.length > MAX_KEY
  ) {
    return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 })
  }
  const userAgent = isString(body?.userAgent) ? body.userAgent.slice(0, MAX_UA) : null

  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { userId, endpoint, p256dh, auth, userAgent },
    update: { userId, p256dh, auth, userAgent },
  })
  return NextResponse.json({ ok: true })
}

/**
 * DELETE /api/notifications/push/subscribe
 * Body: { endpoint }. Removes that subscription only if it belongs to the
 * caller; someone else's endpoint is left untouched (same response, no oracle).
 */
export async function DELETE(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as any)?.id as string | undefined
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await readJson(request)
  const endpoint = body?.endpoint
  if (!isString(endpoint) || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT) {
    return NextResponse.json({ error: 'Invalid endpoint' }, { status: 400 })
  }
  await prisma.pushSubscription.deleteMany({ where: { endpoint, userId } })
  return NextResponse.json({ ok: true })
}
