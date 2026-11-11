import { prisma } from '@/lib/prisma'
import { TableScroll } from '@/components/ui/table-scroll'

export const metadata = { title: 'Counselor Standards | MyVow Admin' }
export const dynamic = 'force-dynamic'

/** Below this many bookings, a rate is noise rather than signal. */
const MIN_BOOKINGS_FOR_SIGNAL = 5
/** Upheld-dispute rate at or above this is surfaced for review. */
const REVIEW_THRESHOLD = 0.2

export default async function CounselorStandardsPage() {
  const counselors = await prisma.counselor.findMany({
    where: { isApproved: true },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      providerType: true,
      escrows: {
        select: { disputeClaim: { select: { resolutionRefundBps: true } } },
      },
    },
  })

  const rows = counselors
    .map((c) => {
      const total = c.escrows.length
      const disputed = c.escrows.filter((e) => e.disputeClaim).length
      const upheld = c.escrows.filter((e) => (e.disputeClaim?.resolutionRefundBps ?? 0) > 0).length
      const upheldRate = total ? upheld / total : 0
      return {
        id: c.id,
        name: `${c.firstName} ${c.lastName}`,
        providerType: c.providerType,
        total,
        disputed,
        upheld,
        upheldRate,
        needsReview: total >= MIN_BOOKINGS_FOR_SIGNAL && upheldRate >= REVIEW_THRESHOLD,
      }
    })
    .sort((a, b) => b.upheldRate - a.upheldRate)

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Counselor standards</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">
        Upheld disputes as a share of bookings. Rates are only meaningful past{' '}
        {MIN_BOOKINGS_FOR_SIGNAL} bookings, so anyone below that is shown but never flagged
        &mdash; a single dispute on a first booking says nothing about a counselor.
      </p>

      {rows.length === 0 && (
        <p className="mt-6 text-sm text-slate-500">No approved counselors yet.</p>
      )}

      <TableScroll label="Table"><table className="mt-6 w-full max-w-4xl text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase text-slate-500">
            <th className="py-2">Counselor</th>
            <th>Lane</th>
            <th>Bookings</th>
            <th>Disputed</th>
            <th>Upheld</th>
            <th>Rate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={`border-b ${row.needsReview ? 'bg-amber-50' : ''}`}>
              <td className="py-2">
                {row.name}
                {row.needsReview && (
                  <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-xs font-medium text-amber-900">
                    review
                  </span>
                )}
              </td>
              <td className="text-slate-600">
                {row.providerType.replace(/_/g, ' ').toLowerCase()}
              </td>
              <td>{row.total}</td>
              <td>{row.disputed}</td>
              <td>{row.upheld}</td>
              <td>{row.total ? `${(row.upheldRate * 100).toFixed(0)}%` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
    </div>
  )
}
