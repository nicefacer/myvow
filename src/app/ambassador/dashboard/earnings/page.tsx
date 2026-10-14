import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { WalletPanel } from '@/components/wallet/WalletPanel'

export const metadata: Metadata = { title: 'Earnings & Wallet | MyVow' }
export const dynamic = 'force-dynamic'

/** The user's fiat wallet: what they earned, withdrawals to their bank, history. */
export default async function EarningsPage() {
  await requireUser('/auth/a/login')
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Earnings &amp; Wallet</h1>
        <p className="mt-1 max-w-3xl text-slate-500">
          Everything you earn on MyVow lands in your wallet once it is released. Withdraw it to your connected bank
          whenever you like.
        </p>
      </div>
      <WalletPanel />
    </div>
  )
}
