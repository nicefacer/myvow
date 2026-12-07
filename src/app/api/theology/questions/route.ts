/**
 * The research subjects a reader may study.
 *
 * Open to signed-out callers, who get the PUBLIC band alone. That is not a
 * courtesy: it is the only band that survives having no tenancy to attribute,
 * and the scope resolver is what decides it rather than this handler.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { listQuestions } from '@/lib/theology/questions'
import { anonymousViewer, viewerForEmail } from '@/lib/theology/viewer'

export const dynamic = 'force-dynamic'

export async function GET() {
  const session = await getServerSession(authOptions)
  const viewer = session?.user?.email
    ? await viewerForEmail(session.user.email)
    : anonymousViewer()

  const questions = await listQuestions(viewer.scope)

  return NextResponse.json({
    questions,
    scope: { bands: viewer.scope.bands, ownMaterialOnly: viewer.scope.ownMaterialOnly },
  })
}
