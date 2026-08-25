import type { Metadata } from 'next'
import { StatementOfFaithSlides } from '@/components/statement-of-faith/slide-deck'

export const metadata: Metadata = {
  title: 'Statement of Faith · MyVow',
  description:
    'Our Statement of Doctrine — the core beliefs that guide the faith, teaching, and ministry of MyVow.',
}

export default function StatementOfFaithPage() {
  return <StatementOfFaithSlides />
}
