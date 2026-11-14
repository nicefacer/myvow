/**
 * How wide this church's members research, set by this church's admin.
 *
 * GET reads the setting alongside what the church has contributed, because the
 * two are easy to confuse and the screen shows them together. PATCH changes
 * the setting, and changes nothing else: a church narrowing what its members
 * read does not retract a single source it has published.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import {
  ComparisonScopeError,
  readTheologySettings,
  setComparisonScope,
} from '@/lib/theology/settings'

export const dynamic = 'force-dynamic'

async function requireChurchAdmin(churchId: string) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { userId: actor.userId }
}

export async function GET(_req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    return NextResponse.json({ settings: await readTheologySettings(churchId) })
  } catch (err) {
    if (err instanceof ComparisonScopeError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[theology] settings read failed', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'That could not be read.' }, { status: 500 })
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 })
  }

  try {
    const scope = await setComparisonScope(
      churchId,
      String((body as { comparisonScope?: unknown })?.comparisonScope ?? '')
    )
    return NextResponse.json({ comparisonScope: scope })
  } catch (err) {
    if (err instanceof ComparisonScopeError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[theology] settings write failed', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'That could not be saved.' }, { status: 500 })
  }
}
