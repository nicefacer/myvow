import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { activeDisclosureFor } from '@/lib/consent'
import { hasLiveBaa } from '@/lib/baa'
import { COMPANY } from '@/lib/company'
import { BaaSigningForm } from '@/components/counseling/BaaSigningForm'

/**
 * Where a counselor signs the HIPAA Business Associate Agreement.
 *
 * Rendered from the sealed row in the ledger rather than from MYVOW_BAA_V1:
 * signBaa records the hash of whatever version the database is serving, so a
 * page rendering the constant would have a counselor read one agreement and be
 * bound to another the moment a v2 is seeded. The constant is how a version
 * gets into the ledger; the ledger is what decides which one is in force.
 */
export const dynamic = 'force-dynamic'

export default async function CounselorBaaPage() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) redirect('/auth/c/login?callbackUrl=/counselor/baa')

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  const counselor = user
    ? await prisma.counselor.findUnique({
        where: { userId: user.id },
        select: { id: true, firstName: true, lastName: true, isApproved: true, providerType: true },
      })
    : null
  if (!counselor) redirect('/unauthorized')

  let doc
  try {
    doc = await activeDisclosureFor('CLINICAL_THERAPIST', 'BUSINESS_ASSOCIATE_AGREEMENT')
  } catch {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="font-serif text-2xl text-slate-900">Business Associate Agreement</h1>
        <p role="alert" className="mt-4 text-sm text-red-600">
          No agreement is published right now, so there is nothing to sign yet. Contact
          {COMPANY.privacyEmail}.
        </p>
      </div>
    )
  }

  // Inside a try for the same reason the document read above is: this is a
  // landing page a counselor is sent to because they are blocked, and a 500
  // here leaves them blocked with nothing to press. Its own catch, and its own
  // degradation: if we cannot tell whether a signature is on file, show the
  // form. Signing again is refused by the route with ALREADY_SIGNED, which this
  // form treats as success, so the failure mode is a redundant click rather
  // than a counselor who cannot reach the agreement at all.
  let alreadySigned = false
  try {
    alreadySigned = await hasLiveBaa({ counselorId: counselor.id })
  } catch (err) {
    console.error('[baa] could not read signature state', err)
  }

  if (alreadySigned) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="font-serif text-2xl text-slate-900">{doc.title}</h1>
        <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          Version {doc.version} of this agreement is already on file for you. If we publish a new
          version, you will be asked to sign that one before your next clinical match.
        </p>
        <p className="mt-4 text-sm text-slate-600">
          The text you signed is kept exactly as you accepted it, along with its hash. Ask
          {COMPANY.privacyEmail} for a copy at any time.
        </p>
      </div>
    )
  }

  // A pastoral coach has no PHI to put under an agreement, and signBaa would
  // refuse them anyway for having no clinical extension. Saying so here is
  // kinder than a form that cannot succeed.
  if (counselor.providerType !== 'CLINICAL_THERAPIST' || !counselor.isApproved) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="font-serif text-2xl text-slate-900">{doc.title}</h1>
        <p role="alert" className="mt-4 text-sm text-slate-700">
          This agreement is signed by approved clinical providers. If you believe you should be
          able to sign it, contact {COMPANY.privacyEmail}.
        </p>
      </div>
    )
  }

  return (
    <BaaSigningForm
      title={doc.title}
      bodyMarkdown={doc.bodyMarkdown}
      version={doc.version}
      counselorName={`${counselor.firstName} ${counselor.lastName}`}
    />
  )
}
