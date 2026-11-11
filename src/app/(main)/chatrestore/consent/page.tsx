import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { activeDisclosureFor, hasActivePlatformConsent } from '@/lib/consent'
import { DisclosureGate } from '@/components/counseling/DisclosureGate'
import { noindexMetadata } from '@/lib/seo'

/**
 * A consent gate shown once, mid-flow. Not a landing page.
 */
export const metadata = noindexMetadata('Before you begin')

/**
 * The disclosure a member reads once, before their first conversation.
 *
 * Rendered from the sealed document in the ledger rather than from the
 * constant, so what is shown is exactly the text whose hash the consent row
 * will point at.
 */
export const dynamic = 'force-dynamic'

export default async function AiConsentPage() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) redirect('/auth/c/login')

  const user = await prisma.user.findUnique({
    where: { email },
    select: { subjectId: true },
  })
  if (!user?.subjectId) redirect('/auth/c/login')

  if (await hasActivePlatformConsent(user.subjectId)) redirect('/chatrestore')

  const doc = await activeDisclosureFor('AI_COMPANION')

  return (
    <DisclosureGate
      mode="platform"
      counselorId=""
      counselorName="the AI companion"
      providerType="AI_COMPANION"
      title={doc.title}
      bodyMarkdown={doc.bodyMarkdown}
    />
  )
}
