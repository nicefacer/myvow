/** Removes one argument. */
import { NextResponse } from 'next/server'
import { deleteEvidence } from '@/lib/theology/curation'
import { curationFailure, requireChurchAdmin } from '../../../../../../_auth'

export const dynamic = 'force-dynamic'

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ churchId: string; evidenceId: string }> }
) {
  const { churchId, evidenceId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    await deleteEvidence(churchId, evidenceId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return curationFailure(err)
  }
}
