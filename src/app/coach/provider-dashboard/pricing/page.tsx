import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DiscountCodeList } from '@/components/coach/DiscountCodeList'

export const metadata = { title: 'Pricing | MyVow Coach' }
export const dynamic = 'force-dynamic'

const MODEL_LABEL: Record<string, string> = {
  FIXED: 'Fixed price',
  SLIDING_SCALE: 'Sliding scale',
  INTRO: 'Introductory consultation',
}

export default async function PricingPage() {
  const session = await getServerSession(authOptions)
  const user = session?.user?.email
    ? await prisma.user.findUnique({
        where: { email: session.user.email },
        select: { id: true },
      })
    : null

  const counselor = user
    ? await prisma.counselor.findUnique({ where: { userId: user.id }, select: { id: true } })
    : null

  const services = user
    ? await prisma.coachService.findMany({
        where: { profile: { userId: user.id } },
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          title: true,
          priceCents: true,
          currency: true,
          pricingModel: true,
          minPriceCents: true,
          maxPriceCents: true,
          scopeAgreements: {
            where: { retiredAt: null },
            select: { id: true },
            take: 1,
          },
        },
      })
    : []

  const codes = counselor
    ? await prisma.discountCode.findMany({
        where: { ownerCounselorId: counselor.id },
        orderBy: { createdAt: 'desc' },
      })
    : []

  return (
    <div className="p-6">
      <h1 className="font-serif text-2xl">Pricing</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-600">
        Set what you charge and how. Discounts you offer come out of your share, not the
        platform&rsquo;s &mdash; so a code is yours to use as you see fit.
      </p>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Your services</CardTitle>
        </CardHeader>
        <CardContent>
          {services.length === 0 ? (
            <p className="text-sm text-slate-500">
              You have no services listed yet. Add one from your profile to set a price.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-slate-500">
                    <th className="py-2">Service</th>
                    <th>Model</th>
                    <th>Price</th>
                    <th>Scope agreed</th>
                  </tr>
                </thead>
                <tbody>
                  {services.map((s) => (
                    <tr key={s.id} className="border-b">
                      <td className="py-2">{s.title}</td>
                      <td className="text-slate-600">{MODEL_LABEL[s.pricingModel]}</td>
                      <td>
                        {s.pricingModel === 'SLIDING_SCALE' && s.minPriceCents !== null
                          ? `${s.currency} ${(s.minPriceCents / 100).toFixed(2)}–${((s.maxPriceCents ?? 0) / 100).toFixed(2)}`
                          : `${s.currency} ${(s.priceCents / 100).toFixed(2)}`}
                      </td>
                      <td>
                        {s.scopeAgreements.length > 0 ? (
                          <span className="text-green-700">Yes</span>
                        ) : (
                          <span className="text-amber-700">
                            Not written &mdash; disputes have nothing to judge against
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Discount codes</CardTitle>
        </CardHeader>
        <CardContent>
          <DiscountCodeList
            initial={codes.map((c) => ({
              id: c.id,
              code: c.code,
              discountType: c.discountType,
              discountValue: c.discountValue,
              currency: c.currency,
              maxRedemptions: c.maxRedemptions,
              currentRedemptions: c.currentRedemptions,
              isActive: c.isActive,
              isSingleUse: c.isSingleUse,
              validUntil: c.validUntil.toISOString(),
              note: c.note,
            }))}
          />
        </CardContent>
      </Card>
    </div>
  )
}
