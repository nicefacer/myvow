'use client'

/**
 * The church dashboard's Plan and billing card.
 *
 * Subscribing starts a Stripe Checkout session (POST
 * /api/church/[churchId]/billing/checkout); managing an existing plan opens
 * Stripe's billing portal. Nothing here changes the church's plan itself --
 * the signed Stripe webhook does, so after paying the card shows the new plan
 * once Stripe confirms it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useState } from 'react'
import { CHURCH_TIERS } from '@/lib/pricing'
import { SELLABLE_CHURCH_TIERS, type SellableChurchTier } from '@/lib/church/billing-plans'
import type { ChurchBillingView } from '@/lib/church/billing'

type Notice = 'success' | 'cancelled' | null

const STATUS_TEXT: Record<ChurchBillingView['status'], string> = {
  NONE: 'No paid plan yet',
  ACTIVE: 'Active',
  PAST_DUE: 'Payment failed - please update your card',
  CANCELED: 'Plan ended',
}

export function ChurchBillingPanel({
  churchId,
  billing,
  notice,
}: {
  churchId: string
  billing: ChurchBillingView
  notice: Notice
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const current = CHURCH_TIERS.find((t) => t.id === billing.planOnRecord.toUpperCase()) ?? null

  async function go(path: string, body: Record<string, string> | null, key: string) {
    setError(null)
    setBusy(key)
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) {
        setError(data.error ?? 'Something went wrong. Please try again.')
        setBusy(null)
        return
      }
      window.location.href = data.url
    } catch {
      setError('Something went wrong. Please try again.')
      setBusy(null)
    }
  }

  const subscribe = (tier: SellableChurchTier) =>
    go(`/api/church/${churchId}/billing/checkout`, { tier }, tier)
  const manage = () => go(`/api/church/${churchId}/billing/portal`, null, 'portal')

  return (
    <div className="space-y-4" data-billing="panel">
      {notice === 'success' ? (
        <p className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          Thank you. Your payment went through; your plan will show here as soon as Stripe
          confirms it, usually within a minute. Refresh the page if it has not appeared.
        </p>
      ) : null}
      {notice === 'cancelled' ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
          Checkout was cancelled. Nothing was charged.
        </p>
      ) : null}

      <dl className="text-sm">
        <div className="flex justify-between py-2 border-b border-slate-100">
          <dt className="text-slate-600">Status</dt>
          <dd className="font-medium" data-billing="status">{STATUS_TEXT[billing.status]}</dd>
        </div>
        <div className="flex justify-between py-2 border-b border-slate-100">
          <dt className="text-slate-600">Plan</dt>
          <dd className="font-medium" data-billing="plan">
            {current ? `${current.name} (${current.price}${current.cadence})` : billing.planOnRecord}
          </dd>
        </div>
        <div className="flex justify-between py-2">
          <dt className="text-slate-600">Member seats</dt>
          <dd className="font-medium" data-billing="licences">{billing.memberLicences}</dd>
        </div>
      </dl>

      {billing.billingConnected ? (
        <div className="space-y-2">
          {billing.status === 'PAST_DUE' ? (
            <p className="text-sm text-amber-800">
              Your last payment did not go through. Your plan stays on while you update your card.
            </p>
          ) : null}
          <button
            type="button"
            onClick={manage}
            disabled={busy !== null}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {busy === 'portal' ? 'Opening...' : 'Manage billing'}
          </button>
          <p className="text-xs text-slate-500">
            Update your card, download invoices, change plan or cancel, on Stripe&apos;s secure page.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            {billing.status === 'CANCELED'
              ? 'Your plan has ended. Your members keep their accounts; subscribe again to add more than the basic seats.'
              : 'Choose a plan to subscribe your congregation. Payment is by card through Stripe, billed monthly, and you can cancel at any time.'}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {SELLABLE_CHURCH_TIERS.map((id) => {
              const tier = CHURCH_TIERS.find((t) => t.id === id)!
              return (
                <div key={id} className="rounded-lg border border-slate-200 bg-white p-4" data-billing-tier={id}>
                  <p className="font-semibold text-slate-900">{tier.name}</p>
                  <p className="text-sm text-slate-600">
                    {tier.price}
                    {tier.cadence} - {tier.size}
                  </p>
                  <button
                    type="button"
                    onClick={() => subscribe(id)}
                    disabled={busy !== null}
                    className="mt-3 w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {busy === id ? 'Starting checkout...' : `Subscribe to ${tier.name}`}
                  </button>
                </div>
              )
            })}
          </div>
          <p className="text-xs text-slate-500">
            Multi-campus church or denominational network? Enterprise is arranged with our team:{' '}
            <a href="/church#request-briefing" className="underline">
              talk to us
            </a>
            .
          </p>
          {billing.hasBillingAccount ? (
            <button
              type="button"
              onClick={manage}
              disabled={busy !== null}
              className="text-xs text-slate-600 underline"
            >
              View past invoices
            </button>
          ) : null}
        </div>
      )}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </div>
  )
}
