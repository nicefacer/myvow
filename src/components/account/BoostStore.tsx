'use client'

/**
 * The boost store, on every role's settings page.
 *
 * The brief: boosting is activated in all users' dashboards from their
 * settings page. So this lives in AccountSettings -- the same
 * one-component-every-role pattern the rest of that file follows -- and the
 * prices it shows are the ones admins set on /admin/boosting.
 *
 * Until now the payment route existed and nothing in the product ever called
 * it, so boosting was a feature with no way in.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2, Wallet, Zap } from 'lucide-react'

const STORE = '/api/boost/store'
const PAY = '/api/boost/payment'

interface CatalogueEntry {
  entityType: string
  label: string
  description: string | null
  placement: string
  price: string
  durationDays: number
}

interface Item {
  entityType: string
  entityId: string
  title: string
  boostedUntil: string | null
}

interface Group {
  entityType: string
  label: string
  placement: string
  items: Item[]
}

interface Purchase {
  id: string
  entityType: string
  entityTitle: string | null
  pricePaid: string
  currency: string
  endsAt: string
  status: string
}

interface Payload {
  catalogue: CatalogueEntry[]
  groups: Group[]
  walletBalance: string
  purchases: Purchase[]
}

export function BoostStore() {
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(STORE)
      if (!res.ok) throw new Error('Could not load boosting.')
      setData((await res.json()) as Payload)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load boosting.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function boost(item: Item, price: CatalogueEntry) {
    setBusy(item.entityId)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch(PAY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityId: item.entityId,
          entityType: item.entityType,
          paymentMethod: 'WALLET',
        }),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(result?.error ?? 'Could not start the boost.')
      setNotice(`"${item.title}" is boosted for ${price.durationDays} days.`)
      // Reload rather than patching local state: the wallet balance and the
      // purchase list both moved, and guessing their new values here is how
      // the panel ends up disagreeing with the ledger.
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the boost.')
    } finally {
      setBusy(null)
    }
  }

  if (loading) {
    return (
      <p className="flex items-center justify-center gap-2 py-6 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading
      </p>
    )
  }

  // Nothing priced means admins have not opened boosting yet. Saying so beats
  // an empty panel that looks broken.
  if (!data || data.catalogue.length === 0) {
    return (
      <p className="py-2 text-sm text-slate-500">
        Boosting is not open yet. When it is, you will be able to promote your work from here.
      </p>
    )
  }

  const priceFor = (entityType: string) =>
    data.catalogue.find((entry) => entry.entityType === entityType) ?? null

  // Only types that are BOTH priced and something this person owns. A priced
  // type they own nothing of is an offer they cannot take, and an owned type
  // with no price has nothing to charge.
  const offers = data.groups
    .map((group) => ({ group, price: priceFor(group.entityType) }))
    .filter((offer): offer is { group: Group; price: CatalogueEntry } => offer.price !== null)

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-500">
        A boost moves something you have already published higher up where people browse. It does
        not publish anything, and it does not skip a review.
      </p>

      <p className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
        <Wallet className="h-4 w-4 text-slate-500" />
        <span className="text-slate-600">Wallet balance</span>
        <span className="font-semibold text-slate-900">${data.walletBalance}</span>
      </p>

      {notice && (
        <p className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {notice}
        </p>
      )}
      {error && (
        <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      {offers.length === 0 ? (
        <p className="text-sm text-slate-500">
          You do not have anything published to boost yet. Once a post, product, event, program or
          group of yours is live, it will show here.
        </p>
      ) : (
        <div className="space-y-5">
          {offers.map(({ group, price }) => (
            <div key={group.entityType} className="rounded-xl border border-slate-200 p-4">
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold text-slate-900">{group.label}</h3>
                <p className="text-sm font-semibold text-mv-plum">
                  ${price.price} / {price.durationDays} days
                </p>
              </div>
              <p className="mb-3 text-xs text-slate-500">{price.description || price.placement}</p>
              <ul className="divide-y divide-slate-100">
                {group.items.map((item) => {
                  const running = item.boostedUntil !== null
                  return (
                    <li
                      key={item.entityId}
                      className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                    >
                      <span className="min-w-0 truncate text-sm text-slate-700">{item.title}</span>
                      {running ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                          <Zap className="h-3.5 w-3.5 fill-emerald-600" />
                          Boosted until {new Date(item.boostedUntil as string).toLocaleDateString()}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy === item.entityId}
                          onClick={() => void boost(item, price)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-plum-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-plum-700 disabled:opacity-60"
                        >
                          {busy === item.entityId ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Zap className="h-3.5 w-3.5" />
                          )}
                          Boost for ${price.price}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      {data.purchases.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Your boosts</h3>
          <ul className="divide-y divide-slate-100 text-sm">
            {data.purchases.map((purchase) => (
              <li
                key={purchase.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="min-w-0 truncate text-slate-700">
                  {purchase.entityTitle || purchase.entityType}
                </span>
                <span className="text-xs text-slate-500">
                  {purchase.currency} {purchase.pricePaid} &middot;{' '}
                  {purchase.status === 'ACTIVE'
                    ? `until ${new Date(purchase.endsAt).toLocaleDateString()}`
                    : purchase.status.toLowerCase()}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
