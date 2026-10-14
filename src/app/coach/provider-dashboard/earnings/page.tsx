import { ShieldCheck } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { WalletPanel } from '@/components/wallet/WalletPanel'

export const metadata = {
  title: 'Earnings & Wallet | MyVow',
}

export const dynamic = 'force-dynamic'

/**
 * The coach's fiat wallet (owner decision 2026-10-14). Nothing is paid
 * straight to a bank: sessions are held in escrow until the work is done,
 * courses and services until their hold ends, shop sales until the refund
 * period passes -- then each is released INTO this wallet. The coach withdraws
 * to their connected bank from here (WalletPanel). This page replaces the old
 * stored `wallets` balance, which nothing credited.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export default async function EarningsPage() {
  await requireUser('/auth/o/login')

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Earnings &amp; Wallet</h1>
        <p className="text-slate-500 mt-1 max-w-3xl">
          Your earnings are held safely until the work is done -- a session until you and your client both mark it
          complete, a course or service until its hold ends -- then released into your wallet. Withdraw to your
          connected bank whenever you like.
        </p>
      </div>

      <WalletPanel />

      <p className="text-xs text-slate-500 flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        These figures are your MyVow wallet, not tax advice. Consult an accountant about your own obligations.
      </p>
    </div>
  )
}
