import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { publicCertificateView } from '@/lib/courses/certificates'

/**
 * Public certificate verification.
 *
 * Deliberately public and deliberately narrow: a minister confirms a
 * certificate is genuine by presenting its token, and gets back only what is
 * printed on the document. It must never become a way to look up whether a
 * given person went through marriage preparation.
 *
 * A malformed token and an unknown one return the identical 404, so the shape
 * of a valid token reveals nothing.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[0-9a-f]{64}$/.test(token)) {
    return NextResponse.json({ valid: false }, { status: 404 })
  }

  const certificate = await prisma.certificate.findUnique({
    where: { token },
    select: {
      recipientNames: true,
      courseTitle: true,
      completedOn: true,
      issuedAt: true,
      contentHash: true,
    },
  })
  if (!certificate) return NextResponse.json({ valid: false }, { status: 404 })

  return NextResponse.json({ valid: true, certificate: publicCertificateView(certificate) })
}
