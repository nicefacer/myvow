import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

/**
 * GET /api/health            -- liveness: the server is up and rendering.
 * GET /api/health?deep=1     -- readiness: the database answers too.
 *
 * The Dockerfile's HEALTHCHECK, the deploy script's post-release check and
 * the pipeline's monitor-and-rollback stage all call this. It existed in the
 * Dockerfile before it existed in the app, which meant every container would
 * have been marked unhealthy and the deploy health gate could never pass.
 *
 * Deliberately says nothing a visitor should not know: no version of any
 * dependency, no hostnames, no error text. The release SHA is public anyway
 * (it is the image tag) and lets the monitor confirm the new build is the one
 * answering. Never cached, so a load balancer never sees a stale "ok".
 */
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const deep = new URL(request.url).searchParams.get('deep') === '1'
  const release = process.env.RELEASE_SHA ?? 'dev'
  const headers = { 'cache-control': 'no-store' }

  if (!deep) return NextResponse.json({ status: 'ok', release }, { headers })

  try {
    await prisma.$queryRaw`SELECT 1`
    return NextResponse.json({ status: 'ok', release, database: 'ok' }, { headers })
  } catch {
    return NextResponse.json({ status: 'degraded', release, database: 'unreachable' }, { status: 503, headers })
  }
}
