/**
 * This church's own research subjects.
 *
 * GET lists them including drafts -- the curation screen is the one place a
 * half-assembled survey should be visible, because it is the place somebody is
 * assembling it. POST creates one, DRAFT by default.
 */
import { NextResponse } from 'next/server'
import { createQuestion, listChurchQuestions } from '@/lib/theology/curation'
import { curationFailure, jsonBody, requireChurchAdmin } from '../_auth'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    return NextResponse.json({ questions: await listChurchQuestions(churchId) })
  } catch (err) {
    return curationFailure(err)
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const auth = await requireChurchAdmin(churchId)
  if ('error' in auth) return auth.error

  try {
    const body = await jsonBody(req)
    const result = await createQuestion(churchId, body, auth.userId)
    // rejectedCitations is returned rather than swallowed: a reference the
    // corpus could not vouch for is a mistake to show the curator while they
    // are still looking at the form.
    return NextResponse.json(result, { status: 201 })
  } catch (err) {
    return curationFailure(err)
  }
}
