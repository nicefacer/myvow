import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { activeDisclosureFor } from '@/lib/consent'
import { DisclosureGate } from '@/components/counseling/DisclosureGate'

export const metadata = {
  // Per-counselor consent gate, shown mid-booking. Not a landing page.
  robots: { index: false, follow: true },
  title: 'Before you connect | MyVow',
}

export const dynamic = 'force-dynamic'

export default async function ConsentPage({
  params,
}: {
  params: Promise<{ counselorId: string }>
}) {
  const { counselorId } = await params

  const counselor = await prisma.counselor.findUnique({
    where: { id: counselorId },
    select: { id: true, firstName: true, lastName: true, providerType: true, isApproved: true },
  })
  if (!counselor || !counselor.isApproved) notFound()

  // Throws when no disclosure is active for this lane. Refusing to render is
  // correct: the alternative is connecting someone without telling them what
  // protections apply.
  const doc = await activeDisclosureFor(counselor.providerType)

  return (
    <DisclosureGate
      counselorId={counselor.id}
      counselorName={`${counselor.firstName} ${counselor.lastName}`}
      providerType={counselor.providerType}
      title={doc.title}
      bodyMarkdown={doc.bodyMarkdown}
    />
  )
}
