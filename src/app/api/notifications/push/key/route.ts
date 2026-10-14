import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

/**
 * GET /api/notifications/push/key
 * The VAPID PUBLIC key the browser needs to subscribe. Signed-in only; null
 * when web push is not configured on this deployment. Never returns the
 * private key.
 */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ key: process.env.VAPID_PUBLIC_KEY || null })
}
