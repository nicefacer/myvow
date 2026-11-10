import { format } from 'date-fns'
import { requireUser } from '@/lib/session'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { isCourseModerator } from '@/lib/course-builder/access'
import { formatCurrency } from '@/lib/utils'
import { RefundButton } from '@/components/course-builder/admin/RefundButton'

export const metadata = { title: 'Course Sales | MyVow Admin' }
export const dynamic = 'force-dynamic'

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'text-slate-500',
  PAID: 'text-amber-700',
  TRANSFERRED: 'text-emerald-700',
  REFUNDED: 'text-slate-500 line-through',
  EXPIRED: 'text-slate-500',
}

/** Recent coach course sales, their payout state, and refunds. */
export default async function CourseSalesPage() {
  const user = await requireUser('/auth/d/login')
  if (!isCourseModerator(user.role)) notFound()
  const sales = await prisma.coachCourseSale.findMany({
    where: { status: { not: 'PENDING' } },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: {
      id: true,
      status: true,
      grossCents: true,
      currency: true,
      platformTakeCents: true,
      processorFeeCents: true,
      coachPayoutCents: true,
      paidAt: true,
      transferAfter: true,
      lastTransferError: true,
      course: { select: { title: true } },
    },
  })
  return (
    <div className="p-6 space-y-4">
      <div>
        <h1 className="font-serif text-2xl">Course sales</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          The coach&apos;s share is credited to their wallet once the sale settles, net of the platform take and Stripe&apos;s actual fee; it can be withdrawn
          after the clearing period. A refund before settlement returns the money directly; after settlement it also takes the earning back from the wallet
          (or reverses the transfer, for a sale paid out before wallets).
        </p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Course</th>
              <th className="px-4 py-3">Paid</th>
              <th className="px-4 py-3">Gross</th>
              <th className="px-4 py-3">Platform</th>
              <th className="px-4 py-3">Coach</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sales.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No sales yet.
                </td>
              </tr>
            )}
            {sales.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3 text-slate-800">{s.course.title}</td>
                <td className="px-4 py-3 text-slate-600">{s.paidAt ? format(s.paidAt, 'd MMM yyyy') : '--'}</td>
                <td className="px-4 py-3">{formatCurrency(s.grossCents / 100, s.currency)}</td>
                <td className="px-4 py-3">{formatCurrency(s.platformTakeCents / 100, s.currency)}</td>
                <td className="px-4 py-3">
                  {s.coachPayoutCents != null ? formatCurrency(s.coachPayoutCents / 100, s.currency) : s.transferAfter ? `after ${format(s.transferAfter, 'd MMM')}` : '--'}
                  {s.lastTransferError && <p className="text-xs text-amber-700">{s.lastTransferError}</p>}
                </td>
                <td className={`px-4 py-3 font-medium ${STATUS_STYLE[s.status]}`}>{s.status.toLowerCase()}</td>
                <td className="px-4 py-3">{(s.status === 'PAID' || s.status === 'TRANSFERRED') && <RefundButton saleId={s.id} transferred={s.status === 'TRANSFERRED'} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
