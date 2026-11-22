/**
 * What the curation screen's pickers may offer.
 *
 * The citable sources come from the same scope resolution the brief uses, so
 * the picker can never offer a work the resulting attribution would be dropped
 * for. Offering something that silently fails later is worse than offering
 * less.
 */
import { NextResponse } from 'next/server'
import { citableSources, listTraditions } from '@/lib/theology/curation'
import { curationFailure, requireChurchAdmin } from '../_auth'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    const [sources, traditions] = await Promise.all([citableSources(churchId), listTraditions()])
    return NextResponse.json({ sources, traditions })
  } catch (err) {
    return curationFailure(err)
  }
}
