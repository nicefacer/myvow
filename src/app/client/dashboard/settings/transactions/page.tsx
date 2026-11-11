import type { Metadata } from 'next'
import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { getIdentity } from '@/lib/identity'
import { listMemberTransactions, netSpendByCurrency, TRANSACTION_LOG_MAX } from '@/lib/member-transactions'
import { TransactionLog, formatMinor } from '@/components/account/TransactionLog'

export const metadata: Metadata = { title: 'Transactions · MyVow' }
export const dynamic = 'force-dynamic'

export default async function TransactionsPage() {
  const user = await requireUser('/auth/c/login')
  const [record, identity] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { role: true, subjectId: true } }),
    getIdentity(user.id),
  ])
  if (!record) return null
  const transactions = await listMemberTransactions(
    { userId: user.id, role: record.role, subjectId: record.subjectId, email: identity?.email ?? null },
    TRANSACTION_LOG_MAX
  )
  const totals = Object.entries(netSpendByCurrency(transactions))

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <Link href="/client/dashboard/settings" className="text-sm text-mv-plum hover:text-mv-rose-ink">
          &larr; Settings
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-mv-plum">Transactions</h1>
        <p className="text-slate-500 mt-1">
          Every payment you have made on MyVow: shop orders, plans, coaching, courses, events and wallet activity.
        </p>
        {totals.length > 0 && (
          <p className="mt-3 text-sm text-slate-700">
            Completed spend:{' '}
            {totals.map(([currency, cents], i) => (
              <span key={currency} className="font-semibold">
                {i > 0 ? ', ' : ''}
                {formatMinor(cents, currency)}
              </span>
            ))}
          </p>
        )}
      </div>
      <TransactionLog transactions={transactions} title="All transactions" />
      {transactions.length >= TRANSACTION_LOG_MAX && (
        <p className="text-xs text-slate-500">Showing your {TRANSACTION_LOG_MAX} most recent transactions.</p>
      )}
    </div>
  )
}
