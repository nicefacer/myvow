/** Removes one attribution, and any argument attributed to it. */
import { NextResponse } from 'next/server'
import { deleteHolder } from '@/lib/theology/curation'
import { curationFailure, requireChurchAdmin } from '../../../../../../_auth'

export const dynamic = 'force-dynamic'

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ churchId: string; holderId: string }> }
) {
  const { churchId, holderId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    await deleteHolder(churchId, holderId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return curationFailure(err)
  }
}
