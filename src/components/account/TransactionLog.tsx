import Link from 'next/link'
import { Receipt } from 'lucide-react'
import type { MemberTransaction, TransactionStatus } from '@/lib/member-transactions'

const STATUS_CLASS: Record<TransactionStatus, string> = {
  completed: 'bg-emerald-100 text-emerald-700',
  pending: 'bg-amber-100 text-amber-700',
  refunded: 'bg-sky-100 text-sky-700',
  failed: 'bg-rose-100 text-rose-700',
  disputed: 'bg-rose-100 text-rose-700',
  cancelled: 'bg-slate-200 text-slate-500',
}

export function formatMinor(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100)
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`
  }
}

/**
 * The member's transaction log (Settings). Rows come from
 * listMemberTransactions; this only renders them.
 */
export function TransactionLog({
  transactions,
  fullLogHref,
  title = 'Transaction log',
}: {
  transactions: MemberTransaction[]
  /** When set, a "View all" link is shown (the settings summary). */
  fullLogHref?: string
  title?: string
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7" aria-labelledby="transaction-log-heading">
      <div className="flex items-center justify-between mb-5">
        <h2 id="transaction-log-heading" className="font-semibold text-lg text-mv-plum flex items-center gap-2">
          <Receipt className="w-5 h-5 text-mv-rose-ink" />
          {title}
        </h2>
        {fullLogHref && transactions.length > 0 && (
          <Link href={fullLogHref} className="text-sm font-medium text-mv-plum hover:text-mv-rose-ink transition">
            View all
          </Link>
        )}
      </div>
      {transactions.length === 0 ? (
        <p className="text-sm text-slate-500 py-4 text-center">No transactions yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-100">
                <th scope="col" className="py-2 pr-3 font-medium">Date</th>
                <th scope="col" className="py-2 pr-3 font-medium">Description</th>
                <th scope="col" className="py-2 pr-3 font-medium text-right">Amount</th>
                <th scope="col" className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((t) => (
                <tr key={t.id}>
                  <td className="py-3 pr-3 whitespace-nowrap text-slate-500">
                    {t.occurredAt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                  </td>
                  <td className="py-3 pr-3 text-slate-900">{t.description}</td>
                  <td
                    className={`py-3 pr-3 text-right whitespace-nowrap font-medium ${
                      t.direction === 'in' ? 'text-emerald-700' : 'text-slate-900'
                    }`}
                  >
                    {t.direction === 'in' ? '+' : '-'}
                    {formatMinor(t.amountCents, t.currency)}
                  </td>
                  <td className="py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${STATUS_CLASS[t.status]}`}>
                      {t.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
