import type { Metadata } from 'next'
import { NewsletterConfirm } from '@/components/newsletter/NewsletterConfirm'

export const metadata: Metadata = {
  title: 'Confirm your subscription · MyVow',
  // A per-person link: nothing here should be indexed.
  robots: { index: false, follow: false },
}

export default async function NewsletterConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const { token } = await searchParams
  return (
    <main className="container mx-auto max-w-lg px-4 py-20">
      <NewsletterConfirm token={typeof token === 'string' ? token : ''} />
    </main>
  )
}
