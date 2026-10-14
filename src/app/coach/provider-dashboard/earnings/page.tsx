import Link from 'next/link'
import { Wallet, Clock, TrendingUp, ArrowRightLeft, ShieldCheck } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { formatCurrency } from '@/lib/utils'
import { format } from 'date-fns'
import { walletBalance, walletHistory } from '@/lib/wallet/wallet'

export const metadata = {
  title: 'Earnings & Wallet | MyVow',
}

export const dynamic = 'force-dynamic'

/**
 * The coach's fiat wallet (owner decision 2026-10-14). Earnings land here,
 * the coach pays for things inside MyVow from it, MyVow may debit money owed,
 * and the coach withdraws to their connected bank from My Shop. The balance is
 * the sum of an append-only ledger; this page only reads it. It replaces the
 * old stored `wallets` balance, which nothing credited.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
const KIND_LABEL: Record<string, string> = {
  SALE: 'Sale',
  REFUND: 'Refund',
  WITHDRAWAL: 'Withdrawal to bank',
  WITHDRAWAL_RETURN: 'Withdrawal returned',
  ADMIN_DEBIT: 'Debited by MyVow',
  ADMIN_CREDIT: 'Credited by MyVow',
  PAYMENT: 'Paid from wallet',
}

export default async function EarningsPage() {
  const user = await requireUser('/auth/o/login')
  const now = new Date()
  const [balance, history] = await Promise.all([walletBalance(user.id, now), walletHistory(user.id, 50)])

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Earnings &amp; Wallet</h1>
          <p className="text-slate-500 mt-1">
            Your fiat wallet: what you have earned, what you have spent or withdrawn, and every entry behind it.
          </p>
        </div>
        <Link
          href="/coach/provider-dashboard/shop"
          className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white"
        >
          Withdraw to bank
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 -mr-4 -mt-4 w-24 h-24 bg-white/10 rounded-full blur-xl" />
          <div className="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center mb-4 relative z-10">
            <Wallet className="w-5 h-5 text-white" />
          </div>
          <p className="text-slate-300 font-medium text-sm mb-1">Available balance</p>
          <h2 className="text-3xl font-bold">{formatCurrency(balance.availableCents / 100)}</h2>
          {balance.availableCents < 0 ? (
            <p className="mt-2 text-xs text-amber-200">Your next earnings repay this before anything can be withdrawn.</p>
          ) : null}
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <div className="w-10 h-10 rounded-lg bg-amber-50 flex items-center justify-center mb-4">
            <Clock className="w-5 h-5 text-amber-600" />
          </div>
          <p className="text-slate-500 font-medium text-sm mb-1">On hold</p>
          <h2 className="text-2xl font-bold text-slate-900">{formatCurrency(balance.pendingCents / 100)}</h2>
          {balance.nextAvailableAt ? (
            <p className="mt-1 text-xs text-slate-500">Next release {format(balance.nextAvailableAt, 'd MMM yyyy')}</p>
          ) : null}
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 flex items-center justify-center mb-4">
            <TrendingUp className="w-5 h-5 text-emerald-600" />
          </div>
          <p className="text-slate-500 font-medium text-sm mb-1">Lifetime sales</p>
          <h2 className="text-2xl font-bold text-slate-900">{formatCurrency(balance.lifetimeSalesCents / 100)}</h2>
          <p className="mt-1 text-xs text-slate-500">
            Withdrawn {formatCurrency(balance.withdrawnCents / 100)} &middot; spent {formatCurrency(balance.spentCents / 100)}
          </p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
          <ArrowRightLeft className="w-4 h-4 text-slate-500" />
          <h2 className="font-bold text-slate-900">Wallet history</h2>
        </div>

        {history.length === 0 ? (
          <p className="p-12 text-center text-sm text-slate-500">No wallet activity yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Date</th>
                  <th className="px-5 py-3 font-medium">Type</th>
                  <th className="px-5 py-3 font-medium">Note</th>
                  <th className="px-5 py-3 font-medium">Available</th>
                  <th className="px-5 py-3 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 text-slate-500">{format(e.createdAt, 'd MMM yyyy')}</td>
                    <td className="px-5 py-3 text-slate-600">{KIND_LABEL[e.kind] ?? e.kind}</td>
                    <td className="px-5 py-3 text-slate-900">{e.note ?? '--'}</td>
                    <td className="px-5 py-3 text-slate-500">
                      {e.availableAt <= now ? 'Now' : format(e.availableAt, 'd MMM yyyy')}
                    </td>
                    <td className={`px-5 py-3 text-right font-semibold ${e.amountCents >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {e.amountCents >= 0 ? '+' : '-'}
                      {formatCurrency(Math.abs(e.amountCents) / 100)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-xs text-slate-500 flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        These figures are your MyVow wallet, not tax advice. Consult an accountant about your own obligations.
      </p>
    </div>
  )
}
