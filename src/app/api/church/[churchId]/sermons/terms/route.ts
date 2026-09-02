import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'
import { hashTerms } from '@/lib/pricing/rosca'
import { buildSermonAttestationTerms, SERMON_TERMS_VERSION } from '@/lib/sermons/attestation'

/**
 * The rights confirmation to display before an upload.
 *
 * Served from the server, and its hash returned alongside it, so what the
 * uploader saw and what gets recorded cannot drift. The upload route
 * recomputes the hash from the submitted text and rejects a mismatch, which is
 * what stops a client posting terms it never displayed.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ churchId: string }> }) {
  const { churchId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const church = await prisma.church.findUnique({
    where: { id: churchId },
    select: { name: true },
  })
  if (!church) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const termsText = buildSermonAttestationTerms({ churchName: church.name })

  return NextResponse.json({
    termsText,
    termsHash: hashTerms(termsText),
    termsVersion: SERMON_TERMS_VERSION,
  })
}
