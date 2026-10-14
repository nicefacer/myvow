import Link from 'next/link'
import { formatCurrency } from '@/lib/utils'
import { myShopMetrics } from '@/lib/shop/hub-metrics'
import { listBuyerShopOrders } from '@/lib/shop/buyer'
import { ShopBrowser } from './ShopBrowser'
import { RecommendedForYou } from './RecommendedForYou'
import { MyShopPanel } from './MyShopPanel'
import { ShopPurchases } from '@/components/account/ShopPurchases'

/**
 * My Shop (owner decision 2026-10-14): on the coach, staff and ambassador
 * dashboards, the one place to browse, search and buy from the /shop digital
 * market, see what you bought, and create and sell your own digital products
 * -- with metrics of that activity on top. Money (balance, withdrawals, every
 * transaction) is on Earnings, linked from here. Clients buy from their own
 * Shop page and do not sell.
 *
 * Tabs are links (?tab=), so each is a shareable, back-button-friendly URL.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export type MyShopTab = 'browse' | 'purchases' | 'sell'

export function parseMyShopTab(value: string | string[] | undefined): MyShopTab {
  return value === 'purchases' || value === 'sell' ? value : 'browse'
}

const TABS: { id: MyShopTab; label: string }[] = [
  { id: 'browse', label: 'Browse & buy' },
  { id: 'purchases', label: 'My purchases' },
  { id: 'sell', label: 'Sell' },
]

const cents = (c: number) => formatCurrency(c / 100)

export async function MyShopHub({
  userId,
  basePath,
  tab,
  earningsPath,
}: {
  userId: string
  /** The dashboard root, e.g. "/staff/dashboard"; the hub lives at `${basePath}/shop`. */
  basePath: string
  tab: MyShopTab
  earningsPath: string
}) {
  const shopPath = `${basePath}/shop`
  const [metrics, orders] = await Promise.all([myShopMetrics(userId), tab === 'purchases' ? listBuyerShopOrders(userId) : Promise.resolve(null)])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">My Shop</h1>
        <p className="mt-1 max-w-3xl text-slate-500">
          Browse and buy from the MyVow digital market, and create and sell your own digital products. Your money is on{' '}
          <Link href={earningsPath} className="underline">
            Earnings
          </Link>
          .
        </p>
      </div>

      <section aria-label="Your shop activity" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label="Your products"
          value={String(metrics.listings.live)}
          hint={`live${metrics.listings.inReview ? `, ${metrics.listings.inReview} in review` : ''}${metrics.listings.drafts ? `, ${metrics.listings.drafts} drafts` : ''}`}
        />
        <Metric
          label="Sold this month"
          value={cents(metrics.sales.thisMonthCents)}
          hint={`${metrics.sales.thisMonthCount} sold; ${metrics.sales.allTimeCount} all time (${cents(metrics.sales.allTimeCents)})`}
        />
        <Metric
          label="Bought"
          value={String(metrics.purchases.items)}
          hint={`${metrics.purchases.orders} orders, ${cents(metrics.purchases.spentCents)} spent`}
        />
        <Metric
          label="Top product"
          value={metrics.topProduct ? metrics.topProduct.name : '--'}
          hint={metrics.topProduct ? `${metrics.topProduct.sold} sold` : 'No sales yet'}
        />
      </section>

      <nav aria-label="My Shop sections" className="flex gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={`${shopPath}?tab=${t.id}`}
            aria-current={t.id === tab ? 'page' : undefined}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              t.id === tab ? 'border-mv-plum text-mv-plum' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === 'browse' && (
        <div className="space-y-10">
          <RecommendedForYou userId={userId} basePath={basePath} />
          <ShopBrowser basePath={basePath} showHeading={false} />
        </div>
      )}
      {tab === 'purchases' && orders && <ShopPurchases orders={orders} />}
      {tab === 'sell' && <MyShopPanel shopPath={shopPath} earningsPath={earningsPath} />}
    </div>
  )
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="truncate text-xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  )
}
