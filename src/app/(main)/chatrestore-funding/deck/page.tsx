import InvestorDeck from './InvestorDeck'
import { companyUrl } from '@/lib/company'

export const metadata = {
  alternates: { canonical: companyUrl('/chatrestore-funding/deck') },
  title: 'MyVow | ChatRestore Pre-Seed Investor Deck',
  description: 'Six-slide investor deck for MyVow ChatRestore.',
}

export default function DeckPage() {
  return <InvestorDeck />
}
