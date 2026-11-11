import { format } from 'date-fns'
import { prisma } from '@/lib/prisma'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ShopFeeForm } from '@/components/admin/ShopFeeForm'
import { DEFAULT_PROCESSING_RATE, processingRate } from '@/lib/shop/pricing'
import { TableScroll } from '@/components/ui/table-scroll'

export const metadata = { title: 'Shop Fee | MyVow Admin' }
export const dynamic = 'force-dynamic'

/**
 * The shop admin fee (Slice 23, Model A). Buyer pays product price + this fee
 * + card processing (+ tax); the seller receives the product price; a refund
 * returns the product price only.
 */
export default async function ShopFeePage() {
  const history = await prisma.shopFeeSetting.findMany({ orderBy: { effectiveFrom: 'desc' }, take: 20 })
  const current = history.find((h) => h.retiredAt === null) ?? null
  const rate = processingRate()
  const describe = (kind: string, amount: number) =>
    kind === 'PERCENT' ? `${(amount / 100).toFixed(2)}% of the price` : `$${(amount / 100).toFixed(2)} per item`

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="font-serif text-2xl">Shop fee</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          MyVow&rsquo;s fee on shop sales, paid by the buyer on top of the product price. Sellers always receive the full
          product price. Buyers see the product price plus transaction fees (this fee and card processing at{' '}
          {(rate.percentBps / 100).toFixed(1)}% + {rate.fixedCents}c
          {rate.percentBps === DEFAULT_PROCESSING_RATE.percentBps && rate.fixedCents === DEFAULT_PROCESSING_RATE.fixedCents ? (
            <>, Stripe&rsquo;s published rate</>
          ) : null}
          ); on a refund only the product price is returned. Changing it never alters orders already placed. This is
          separate from the coaching platform fee and from boost prices.
        </p>
      </div>

      <Card className="max-w-md">
        <CardHeader>
          <CardTitle>Current fee</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-2xl font-semibold">{current ? describe(current.kind, current.amount) : 'None set'}</p>
          {current ? (
            <p className="mt-1 text-xs text-slate-500">In force since {format(current.effectiveFrom, 'd MMM yyyy')}</p>
          ) : (
            <p className="mt-1 text-xs text-slate-500">Until one is set, buyers pay only the price and card processing.</p>
          )}
        </CardContent>
      </Card>

      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Change the fee</CardTitle>
        </CardHeader>
        <CardContent>
          <ShopFeeForm current={current ? { kind: current.kind, amount: current.amount } : null} />
        </CardContent>
      </Card>

      <div>
        <h2 className="font-serif text-lg">History</h2>
        <TableScroll label="Table"><table className="mt-3 w-full max-w-2xl text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase text-slate-500">
              <th className="py-2">Fee</th>
              <th>From</th>
              <th>Retired</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {history.map((row) => (
              <tr key={row.id} className="border-b">
                <td className="py-2">{describe(row.kind, row.amount)}</td>
                <td>{format(row.effectiveFrom, 'd MMM yyyy')}</td>
                <td>{row.retiredAt ? format(row.retiredAt, 'd MMM yyyy') : '--'}</td>
                <td className="text-slate-600">{row.note ?? '--'}</td>
              </tr>
            ))}
          </tbody>
        </table></TableScroll>
      </div>
    </div>
  )
}
