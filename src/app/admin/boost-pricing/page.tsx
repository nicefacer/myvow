import { Zap } from 'lucide-react'
import { BoostPricingEditor } from '@/components/admin/BoostPricingEditor'
import { BOOST_PLACEMENTS, BOOSTABLE_TYPES, BOOSTABLE_LABEL, PLACEMENT_LABEL } from '@/lib/pricing/boost-pricing'

export const metadata = { title: 'Boost Pricing | MyVow Admin' }
export const dynamic = 'force-dynamic'

/**
 * Boost pricing (spec 6.4): what it costs to hold each position on MyVow's
 * pages, per content type. Rewritten from a mockup that showed hardcoded
 * prices and saved nothing; every value here is a real BoostPricing row, read
 * by both the card (Stripe) and wallet rails.
 */
export default function AdminBoostPricingPage() {
  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Zap className="h-5 w-5 text-rose-400" aria-hidden="true" />
          Boost pricing
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          The price of each placement, per content type, and how long a boost lasts. A placement with no price is
          not offered. A change applies only to boosts bought afterwards: every purchase keeps the price and length
          it was bought at. This is separate from the platform fee on sales, which is set on the Platform fee page.
        </p>
      </div>
      <BoostPricingEditor
        types={BOOSTABLE_TYPES.map((t) => ({ value: t, label: BOOSTABLE_LABEL[t] }))}
        placements={BOOST_PLACEMENTS.map((p) => ({ value: p, label: PLACEMENT_LABEL[p] }))}
      />
    </div>
  )
}
