import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { findPlannedWork, readPlannedWork } from '@/lib/to-do-next'

/**
 * GET /api/admin/to-do-next/[slug]
 *
 * Hands an administrator one of the planning documents listed on
 * /admin/to-do-next as a file download.
 *
 * It exists because these documents must not sit in public/. Phase 3 carries
 * proposed prices and unvalidated claims about what is built; the pillar
 * research is the content plan a competitor would most like to read. Under
 * public/ both would be fetchable by anyone who guessed the filename, with no
 * session involved. Here the session decides, and the middleware's ADMIN floor
 * on /api/admin is the outer lock in front of this one.
 *
 * The slug is looked up in PLANNED_WORK and the filename comes from that
 * entry, so no request can name a file the register does not list.
 */
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']

export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const session = await getServerSession(authOptions)
  const role = session ? (session.user as { role?: string }).role : null
  if (!role || !ADMIN_ROLES.includes(role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { slug } = await params
  const doc = findPlannedWork(slug)
  if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  let body: Buffer
  try {
    body = await readPlannedWork(doc)
  } catch {
    // The register names it but the file is not on disk -- a deployment that
    // dropped docs/to-do-next/, or a row added ahead of its document. Say so
    // rather than returning an empty file the reader would think is the plan.
    return NextResponse.json({ error: 'That document is not available on this deployment.' }, { status: 404 })
  }

  return new NextResponse(new Uint8Array(body), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      // Quoted filename: the download names carry hyphens today, and a future
      // row with a space in its name should not need this header rewritten.
      'Content-Disposition': `attachment; filename="${doc.downloadName}"`,
      'Content-Length': String(body.byteLength),
      // Internal drafts, and they change. Keep them out of shared caches.
      'Cache-Control': 'private, no-store',
    },
  })
}
