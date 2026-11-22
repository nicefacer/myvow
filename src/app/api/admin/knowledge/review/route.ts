import { NextResponse } from 'next/server'
import { reviewQueue } from '@/lib/knowledge/review'
import { requireStaff, serverError } from '@/lib/knowledge/http'

/**
 * GET /api/admin/knowledge/review
 *
 * The queue of contributed material waiting to be read.
 *
 * Each row carries its permission grant, because the grant is what the
 * reviewer is reviewing: who granted it, on what footing, under which licence,
 * and whether they ticked the two that cannot be walked back -- training and
 * commercial use. A queue that showed titles and contributors would invite a
 * decision made on the title.
 */
export async function GET() {
  const auth = await requireStaff()
  if ('error' in auth) return auth.error

  try {
    return NextResponse.json({ queue: await reviewQueue({ limit: 100 }) })
  } catch (err) {
    return serverError('review queue', err)
  }
}
