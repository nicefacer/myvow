import { Wallet, TrendingUp, TrendingDown, ArrowRightLeft, ShieldCheck } from 'lucide-react'
import { withRls } from '@/lib/rls'
import { requireUser } from '@/lib/session'
import { formatCurrency } from '@/lib/utils'
import { format } from 'date-fns'

export const metadata = {
  title: 'Earnings & Ledger | MyVow',
}

export const dynamic = 'force-dynamic'

const STATUS_STYLE: Record<string, string> = {
  COMPLETED: 'bg-emerald-50 text-emerald-700',
  PENDING: 'bg-amber-50 text-amber-700',
  FAILED: 'bg-red-50 text-red-700',
}

export default async function EarningsPage() {
  const user = await requireUser('/auth/o/login')

  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)

  // wallets and ledger_transactions are Phase-1 RLS tables (Slice 7); this
  // is the coach's own wallet and earnings, all read through the restricted
  // app role in one transaction.
  const [wallet, incoming, outgoing, monthIncoming, monthOutgoing] = await withRls(
    user.id,
    'COACH',
    (tx) =>
      Promise.all([
        tx.wallet.findUnique({ where: { userId: user.id } }),
        tx.ledgerTransaction.findMany({
          where: { receiverId: user.id },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        tx.ledgerTransaction.findMany({
          where: { senderId: user.id },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        tx.ledgerTransaction.aggregate({
          where: { receiverId: user.id, status: 'COMPLETED', createdAt: { gte: monthStart } },
          _sum: { amount: true },
        }),
        tx.ledgerTransaction.aggregate({
          where: { senderId: user.id, status: 'COMPLETED', createdAt: { gte: monthStart } },
          _sum: { amount: true },
        }),
      ])
  )

  // Merge both directions into one ledger view, signed from this coach's side.
  const transactions = [
    ...incoming.map((t) => ({ ...t, signed: Number(t.amount) })),
    ...outgoing.map((t) => ({ ...t, signed: -Number(t.amount) })),
  ]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 30)

  const balance = Number(wallet?.balance ?? 0)
  const revenueThisMonth = Number(monthIncoming._sum.amount ?? 0)
  const outThisMonth = Number(monthOutgoing._sum.amount ?? 0)

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Earnings &amp; Ledger</h1>
          <p className="text-slate-500 mt-1">
            Your wallet balance and every transaction recorded against your account.
          </p>
        </div>
      </div>

      {/* Top stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 -mr-4 -mt-4 w-24 h-24 bg-white/10 rounded-full blur-xl" />
          <div className="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center mb-4 relative z-10">
            <Wallet className="w-5 h-5 text-white" />
          </div>
          <p className="text-slate-300 font-medium text-sm mb-1">Available balance</p>
          <h2 className="text-3xl font-bold">{formatCurrency(balance)}</h2>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 flex items-center justify-center mb-4">
            <TrendingUp className="w-5 h-5 text-emerald-600" />
          </div>
          <p className="text-slate-500 font-medium text-sm mb-1">Received this month</p>
          <h2 className="text-2xl font-bold text-slate-900">{formatCurrency(revenueThisMonth)}</h2>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
          <div className="w-10 h-10 rounded-lg bg-rose-50 flex items-center justify-center mb-4">
            <TrendingDown className="w-5 h-5 text-rose-600" />
          </div>
          <p className="text-slate-500 font-medium text-sm mb-1">Paid out this month</p>
          <h2 className="text-2xl font-bold text-slate-900">{formatCurrency(outThisMonth)}</h2>
        </div>
      </div>

      {/* Ledger */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
          <ArrowRightLeft className="w-4 h-4 text-slate-500" />
          <h2 className="font-bold text-slate-900">Transaction history</h2>
        </div>

        {transactions.length === 0 ? (
          <p className="p-12 text-center text-sm text-slate-500">
            No transactions recorded against your account yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Date</th>
                  <th className="px-5 py-3 font-medium">Type</th>
                  <th className="px-5 py-3 font-medium">Description</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 text-slate-500">
                      {format(tx.createdAt, 'd MMM yyyy')}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{tx.type}</td>
                    <td className="px-5 py-3 text-slate-900">{tx.description ?? '—'}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`text-xs font-semibold px-2 py-1 rounded-md ${
                          STATUS_STYLE[tx.status] ?? 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                    <td
                      className={`px-5 py-3 text-right font-semibold ${
                        tx.signed >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {tx.signed >= 0 ? '+' : '−'}
                      {formatCurrency(Math.abs(tx.signed))}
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
        These figures are your platform ledger, not tax advice. Consult an accountant about your own
        obligations.
      </p>
    </div>
  )
}
