import type { Metadata } from 'next'
import { BOOST_TYPES_DEFERRED } from '@/lib/boost/catalogue'
import { BoostCatalogueEditor } from '@/components/admin/BoostCatalogueEditor'
import { BoostPurchaseList } from '@/components/admin/BoostPurchaseList'

export const metadata: Metadata = { title: 'Boosting | MyVow Admin' }

/**
 * Boosting: the catalogue admins set, and the sales it produced.
 *
 * Replaces /admin/boost-pricing, which was a mockup -- `defaultValue` inputs
 * and a Save button with no handler, in front of an API route that already
 * existed and was never called.
 *
 * Boosting is placement. Admission to a directory is a separate, reviewed
 * thing and lives in Promotion requests; this page cannot and does not put an
 * unapproved listing in front of anybody.
 */
export default function AdminBoostingPage() {
  return (
    <div className="max-w-5xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Boosting</h1>
        <p className="mt-1 max-w-3xl text-sm text-gray-500">
          What can be boosted, what it costs, and what has been bought. These prices are what
          coaches and members see on their own settings page.
        </p>
      </div>

      <BoostCatalogueEditor deferred={BOOST_TYPES_DEFERRED} />
      <BoostPurchaseList />
    </div>
  )
}
