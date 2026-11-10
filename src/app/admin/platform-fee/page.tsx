import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { format } from 'date-fns'
import { PlatformFeeForm } from '@/components/admin/PlatformFeeForm'
import { DEFAULT_PLATFORM_FEE_BPS } from '@/lib/escrow/money'
import { TableScroll } from '@/components/ui/table-scroll'

export const metadata = { title: 'Platform Fee | MyVow Admin' }
export const dynamic = 'force-dynamic'

export default async function PlatformFeePage() {
  const history = await prisma.platformFeeSetting.findMany({
    orderBy: { effectiveFrom: 'desc' },
    take: 20,
  })
  const current = history.find((h) => h.retiredAt === null)

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Platform fee</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        The platform&rsquo;s selling commission: its share of each coaching booking, coach
        product order and coach course sale. Changing it inserts a new version rather than
        editing the current one, and the rate in force at the time is frozen onto every
        booking, order and sale &mdash; so a change here never rewrites what a past sale
        charged. A coach with her own override keeps it. This is not the boost fee, which
        is priced per placement.
      </p>

      <Card className="mt-6 max-w-md">
        <CardHeader>
          <CardTitle>Current rate</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-3xl font-semibold">
            {current ? (current.feeBps / 100).toFixed(2) : '—'}%
          </p>
          {current ? (
            <p className="mt-1 text-xs text-slate-500">
              In force since {format(current.effectiveFrom, 'd MMM yyyy')}
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-500">
              No rate has been set, so the built-in default of{' '}
              {(DEFAULT_PLATFORM_FEE_BPS / 100).toFixed(2)}% applies.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6 max-w-2xl">
        <CardHeader>
          <CardTitle>Change the rate</CardTitle>
        </CardHeader>
        <CardContent>
          <PlatformFeeForm currentBps={current?.feeBps ?? null} />
        </CardContent>
      </Card>

      <h2 className="mt-8 font-serif text-lg">History</h2>
      <TableScroll label="Table"><table className="mt-3 w-full max-w-2xl text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase text-slate-500">
            <th className="py-2">Rate</th>
            <th>From</th>
            <th>Retired</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {history.map((row) => (
            <tr key={row.id} className="border-b">
              <td className="py-2">{(row.feeBps / 100).toFixed(2)}%</td>
              <td>{format(row.effectiveFrom, 'd MMM yyyy')}</td>
              <td>{row.retiredAt ? format(row.retiredAt, 'd MMM yyyy') : '—'}</td>
              <td className="text-slate-600">{row.note ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>
    </div>
  )
}
