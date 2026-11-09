import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { activeDisclosureFor, hasActiveNppAcknowledgement } from '@/lib/consent'
import { safeCallbackPath } from '@/lib/callback-url'
import { COMPANY } from '@/lib/company'
import { PrivacyNoticeReader } from '@/components/legal/PrivacyNoticeReader'
import { pageMetadata } from '@/lib/seo'

/**
 * The clinical Notice of Privacy Practices, and where a member lands when the
 * clinical gate stops them.
 *
 * Rendered from the sealed document in the ledger rather than from
 * CLINICAL_NPP_V1, for the same reason the engagement disclosure page is:
 * recordNppAcknowledgement seals the hash of whatever version the database is
 * serving, so a page rendering the constant would show a member one text and
 * record their acknowledgement against another the moment a v2 is seeded. The
 * database decides which notice is in force; the constant is only how a
 * version gets there.
 *
 * Readable signed out on purpose. 45 CFR 164.520 wants the notice available,
 * and a login wall in front of it would be the opposite of that. Acknowledging
 * needs a session, which the reader handles.
 */
/**
 * Indexable, and deliberately so: 45 CFR 164.520 wants this notice available,
 * and a notice nobody can find is only nominally available. It had no metadata
 * at all, so it inherited the site-wide title and competed with the homepage.
 */
export const metadata = pageMetadata({
  title: 'Notice of Privacy Practices',
  description:
    'How MyVow may use and disclose your protected health information, the rights you have over that information, and how to exercise them or raise a complaint.',
  path: '/privacy-notice',
  keywords: ['notice of privacy practices', 'HIPAA notice', 'protected health information'],
})

export const dynamic = 'force-dynamic'

export default async function PrivacyNoticePage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>
}) {
  const params = await searchParams
  // Validated here as well as in the reader. This page is one a member is
  // pushed to by a gate, which is exactly where an open redirect is worth the
  // most to somebody: a real link, on the real domain, that bounces them
  // elsewhere the moment they press the button they were told to press.
  const raw = Array.isArray(params.callbackUrl) ? undefined : params.callbackUrl
  const callbackUrl = safeCallbackPath(raw, '/counseling')

  let doc
  try {
    doc = await activeDisclosureFor('CLINICAL_THERAPIST', 'NOTICE_OF_PRIVACY_PRACTICES')
  } catch {
    // activeDisclosureFor throws when nothing is seeded. On a gate's landing
    // page that would be a 500 in front of someone who was told to read
    // something, so it is said plainly instead. Nothing is recorded either
    // way.
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="font-serif text-2xl text-slate-900">Notice of Privacy Practices</h1>
        <p role="alert" className="mt-4 text-sm text-red-600">
          This notice is temporarily unavailable. Please contact {COMPANY.privacyEmail}, and do not
          start a session with a licensed therapist until you have read it.
        </p>
      </div>
    )
  }

  // Signed out is fine here; it only decides whether the button offers to
  // record an acknowledgement or simply to continue.
  //
  // Guarded for the same reason the lookup above is, and with its own catch
  // rather than inside that try: this pair failing does not mean the notice is
  // unavailable, and saying so would be untrue. It decides one sentence on the
  // page, so a database hiccup degrades to "not acknowledged yet" -- the member
  // is offered the button again, and the worst that costs is a second
  // append-only receipt for a notice they did read. A 500 in front of someone
  // who was told to read this is the outcome worth avoiding.
  let alreadyAcknowledged = false
  try {
    const session = await getServerSession(authOptions)
    const email = session?.user?.email
    const user = email
      ? await prisma.user.findUnique({ where: { email }, select: { subjectId: true } })
      : null
    alreadyAcknowledged = user?.subjectId
      ? await hasActiveNppAcknowledgement(user.subjectId)
      : false
  } catch (err) {
    console.error('[privacy-notice] could not read acknowledgement state', err)
  }

  return (
    <PrivacyNoticeReader
      title={doc.title}
      bodyMarkdown={doc.bodyMarkdown}
      version={doc.version}
      callbackUrl={callbackUrl}
      alreadyAcknowledged={alreadyAcknowledged}
    />
  )
}
