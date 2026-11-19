/** Edits or removes one interpretation. */
import { NextResponse } from 'next/server'
import { deletePosition, updatePosition } from '@/lib/theology/curation'
import { curationFailure, jsonBody, requireChurchAdmin } from '../../../../_auth'

export const dynamic = 'force-dynamic'

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ churchId: string; positionId: string }> }
) {
  const { churchId, positionId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    await updatePosition(churchId, positionId, await jsonBody(req))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return curationFailure(err)
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ churchId: string; positionId: string }> }
) {
  const { churchId, positionId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    await deletePosition(churchId, positionId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return curationFailure(err)
  }
}
