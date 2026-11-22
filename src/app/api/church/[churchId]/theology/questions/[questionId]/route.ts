/**
 * One of this church's research subjects: read for editing, update, delete.
 *
 * Deleting takes the positions, attributions and arguments with it, by foreign
 * key cascade. That is the right shape -- a position with no question is not
 * a position -- and it is why the screen asks before calling this.
 */
import { NextResponse } from 'next/server'
import { deleteQuestion, readChurchQuestion, updateQuestion } from '@/lib/theology/curation'
import { curationFailure, jsonBody, requireChurchAdmin } from '../../_auth'

export const dynamic = 'force-dynamic'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ churchId: string; questionId: string }> }
) {
  const { churchId, questionId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    const question = await readChurchQuestion(churchId, questionId)
    if (!question) {
      return NextResponse.json(
        { error: 'That question does not belong to this church.' },
        { status: 404 }
      )
    }
    return NextResponse.json({ question })
  } catch (err) {
    return curationFailure(err)
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ churchId: string; questionId: string }> }
) {
  const { churchId, questionId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    const body = await jsonBody(req)
    return NextResponse.json(await updateQuestion(churchId, questionId, body, auth.userId))
  } catch (err) {
    return curationFailure(err)
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ churchId: string; questionId: string }> }
) {
  const { churchId, questionId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    await deleteQuestion(churchId, questionId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return curationFailure(err)
  }
}
