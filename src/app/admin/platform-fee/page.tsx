import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { format } from 'date-fns'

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
        The platform&rsquo;s share of each booking. Changing it inserts a new version rather
        than editing the current one, and the rate in force at booking is frozen onto every
        escrow row &mdash; so a change here never rewrites what a past booking charged.
      </p>

      <Card className="mt-6 max-w-md">
        <CardHeader>
          <CardTitle>Current rate</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-3xl font-semibold">
            {current ? (current.feeBps / 100).toFixed(2) : '—'}%
          </p>
          {current && (
            <p className="mt-1 text-xs text-slate-500">
              In force since {format(current.effectiveFrom, 'd MMM yyyy')}
            </p>
          )}
        </CardContent>
      </Card>

      <h2 className="mt-8 font-serif text-lg">History</h2>
      <table className="mt-3 w-full max-w-2xl text-sm">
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
      </table>
    </div>
  )
}
