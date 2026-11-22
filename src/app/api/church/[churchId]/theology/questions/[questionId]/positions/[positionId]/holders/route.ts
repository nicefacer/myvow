/**
 * Records that a named person holds this position, in a named work.
 *
 * The source is checked against this church's own comparison scope inside
 * createHolder, so a request body cannot attach an attribution to another
 * congregation's private material -- nor learn whether such a source exists.
 */
import { NextResponse } from 'next/server'
import { createHolder } from '@/lib/theology/curation'
import { curationFailure, jsonBody, requireChurchAdmin } from '../../../../../_auth'

export const dynamic = 'force-dynamic'

export async function POST(
  req: Request,
  { params }: { params: Promise<{ churchId: string; positionId: string }> }
) {
  const { churchId, positionId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    const body = await jsonBody(req)
    return NextResponse.json(await createHolder(churchId, positionId, body), { status: 201 })
  } catch (err) {
    return curationFailure(err)
  }
}
