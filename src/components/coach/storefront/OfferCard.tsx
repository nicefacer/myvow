'use client'

import { useState } from 'react'
import { BadgeCheck, Clock } from 'lucide-react'
import { formatPriceCents } from '@/lib/coach-products/pricing'

/**
 * One in-chat offer, as it sits in the thread (slice 22b-2).
 *
 * The buyer sees Accept and Decline while it is open; Accept goes to the
 * escrow checkout the route returns. The coach who sent it sees its status and
 * can Withdraw while it is open. Any failure is shown in a role="alert" region
 * -- this is money, and a silent failure is the worst outcome.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export interface OfferView {
  id: string
  kind: string
  title: string
  description: string | null
  amountCents: number
  currency: string
  includedDeliverables: string
  exclusions: string
  durationLabel: string | null
  deliveryDays: number | null
  /** ISO string: this crosses the server/client boundary as JSON. */
  expiresAt: string
  status: string
}

/** Read an offer from untrusted JSON; null when it is not a usable card. */
export function parseOffer(raw: unknown): OfferView | null {
  if (typeof raw !== 'object' || raw === null) return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.title !== 'string' || typeof o.amountCents !== 'number') return null
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  const nullableText = (v: unknown) => (typeof v === 'string' && v ? v : null)
  return {
    id: o.id,
    kind: text(o.kind),
    title: o.title,
    description: nullableText(o.description),
    amountCents: o.amountCents,
    currency: text(o.currency) || 'USD',
    includedDeliverables: text(o.includedDeliverables),
    exclusions: text(o.exclusions),
    durationLabel: nullableText(o.durationLabel),
    deliveryDays: typeof o.deliveryDays === 'number' ? o.deliveryDays : null,
    expiresAt: text(o.expiresAt),
    status: text(o.status),
  }
}

/**
 * The server resolves lazy expiry when it sends the card; this repeats it so a
 * card left open in a tab past its expiry stops offering Accept.
 */
function statusNow(offer: OfferView): string {
  if (offer.status === 'SENT' && offer.expiresAt && new Date(offer.expiresAt) <= new Date()) return 'EXPIRED'
  return offer.status
}

const STATUS_LABEL: Record<string, string> = {
  SENT: 'Open',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
}

const KIND_LABEL: Record<string, string> = {
  CUSTOM_SESSION: 'Custom session',
  BUNDLE: 'Bundle',
  PRODUCT_LINK: 'Service offer',
}

export function OfferCard({
  offer,
  viewer,
  onChanged,
}: {
  offer: OfferView
  /** 'coach' for the sender, 'buyer' for the person it was offered to. */
  viewer: 'coach' | 'buyer'
  /** Called after a decline or withdraw so the thread can refetch. */
  onChanged?: () => void
}) {
  const [busy, setBusy] = useState<null | 'accept' | 'decline' | 'withdraw'>(null)
  const [error, setError] = useState<string | null>(null)
  const status = statusNow(offer)
  const open = status === 'SENT'

  async function act(action: 'accept' | 'decline' | 'withdraw') {
    if (busy) return
    setBusy(action)
    setError(null)
    try {
      const res = await fetch(`/api/coach/offers/${encodeURIComponent(offer.id)}/${action}`, { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'That did not go through. Please try again.')
        return
      }
      if (action === 'accept' && typeof data?.checkoutUrl === 'string') {
        window.location.href = data.checkoutUrl
        return
      }
      onChanged?.()
    } catch {
      setError('That did not go through. Please check your connection and try again.')
    } finally {
      setBusy(null)
    }
  }

  const expires = offer.expiresAt
    ? new Date(offer.expiresAt).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })
    : null

  return (
    <div className="w-full max-w-md rounded-2xl border border-mv-plum/15 bg-white p-4 text-left text-mv-ink shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-mv-plum/75">
            {KIND_LABEL[offer.kind] ?? 'Offer'}
          </p>
          <p className="font-semibold text-mv-plum break-words">{offer.title}</p>
        </div>
        <p className="shrink-0 text-lg font-semibold text-mv-plum">
          {formatPriceCents(offer.amountCents, offer.currency)}
        </p>
      </div>

      {(offer.durationLabel || offer.deliveryDays) && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-mv-ink/65">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          {[offer.durationLabel, offer.deliveryDays ? `delivered within ${offer.deliveryDays} days` : null]
            .filter(Boolean)
            .join(' - ')}
        </p>
      )}

      {offer.description && <p className="mt-2 text-sm whitespace-pre-wrap">{offer.description}</p>}

      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="text-xs font-semibold text-mv-ink/65">Included</dt>
          <dd className="whitespace-pre-wrap">{offer.includedDeliverables}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-mv-ink/65">Not included</dt>
          <dd className="whitespace-pre-wrap">{offer.exclusions}</dd>
        </div>
      </dl>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-mv-plum/10 pt-3">
        <p className="flex items-center gap-1.5 text-xs text-mv-ink/65">
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {STATUS_LABEL[status] ?? status}
          {open && expires ? ` until ${expires}` : ''}
        </p>

        {open && viewer === 'buyer' && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => act('decline')}
              disabled={busy !== null}
              className="rounded-full border border-mv-plum/20 px-3 py-1.5 text-sm font-medium text-mv-plum disabled:opacity-50"
            >
              {busy === 'decline' ? 'Declining' : 'Decline'}
            </button>
            <button
              type="button"
              onClick={() => act('accept')}
              disabled={busy !== null}
              className="rounded-full bg-mv-plum px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy === 'accept' ? 'Opening checkout' : 'Accept and pay'}
            </button>
          </div>
        )}

        {open && viewer === 'coach' && (
          <button
            type="button"
            onClick={() => act('withdraw')}
            disabled={busy !== null}
            className="rounded-full border border-mv-plum/20 px-3 py-1.5 text-sm font-medium text-mv-plum disabled:opacity-50"
          >
            {busy === 'withdraw' ? 'Withdrawing' : 'Withdraw'}
          </button>
        )}
      </div>

      <div role="alert" className="text-sm text-red-700 empty:hidden mt-2">
        {error}
      </div>
    </div>
  )
}
