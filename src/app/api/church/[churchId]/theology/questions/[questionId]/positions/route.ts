/** Adds one interpretation to this church's question. */
import { NextResponse } from 'next/server'
import { createPosition } from '@/lib/theology/curation'
import { curationFailure, jsonBody, requireChurchAdmin } from '../../../_auth'

export const dynamic = 'force-dynamic'

export async function POST(
  req: Request,
  { params }: { params: Promise<{ churchId: string; questionId: string }> }
) {
  const { churchId, questionId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    const body = await jsonBody(req)
    return NextResponse.json(await createPosition(churchId, questionId, body), { status: 201 })
  } catch (err) {
    return curationFailure(err)
  }
}
