/**
 * Adds one argument a position rests on.
 *
 * A SCRIPTURE entry is refused unless a reference verifies against the corpus;
 * every other kind keeps its argument and reports the references that did not,
 * so a mistyped citation is corrected rather than silently dropped.
 */
import { NextResponse } from 'next/server'
import { createEvidence } from '@/lib/theology/curation'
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
    return NextResponse.json(await createEvidence(churchId, positionId, body), { status: 201 })
  } catch (err) {
    return curationFailure(err)
  }
}
