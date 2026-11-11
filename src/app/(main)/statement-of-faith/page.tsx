import type { Metadata } from 'next'
import { StatementOfFaithSlides } from '@/components/statement-of-faith/slide-deck'
import { companyUrl } from '@/lib/company'

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/statement-of-faith') },
  title: 'Statement of Faith · MyVow',
  description:
    'Our Statement of Doctrine — the core beliefs that guide the faith, teaching, and ministry of MyVow.',
}

export default function StatementOfFaithPage() {
  return <StatementOfFaithSlides />
}
