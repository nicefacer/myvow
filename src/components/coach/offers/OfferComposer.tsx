'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Tag } from 'lucide-react'

/**
 * Compose a priced offer and send it into the selected thread (slice 22b-2).
 *
 * Three kinds: a custom session or a bundle (bespoke scope, accepted into
 * escrow), or one of her own listed products at a price she chooses for this
 * client (accepted down the ordinary product checkout). A coach who cannot
 * send offers sees why instead of a form -- a form that always fails is worse
 * than none.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

const KINDS = [
  { value: 'CUSTOM_SESSION', label: 'Custom session' },
  { value: 'BUNDLE', label: 'Bundle' },
  { value: 'PRODUCT_LINK', label: 'One of my products' },
] as const

export type OfferProduct = { id: string; title: string; packages: { id: string; name: string; priceCents: number }[] }

const inputClass =
  'w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-mv-rose/40'

/** "120", "120.5" or "120.50" -> 12050; null when it is not a usable amount. */
function toCents(amount: string): number | null {
  const trimmed = amount.trim()
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(trimmed)) return null
  return Math.round(Number(trimmed) * 100)
}

export function OfferComposer({
  conversationId,
  blockedReason,
  products = [],
}: {
  conversationId: string
  /** Set when this coach cannot send offers yet; the form is not rendered. */
  blockedReason: string | null
  /** Her own published products, for a product-link offer. */
  products?: OfferProduct[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<(typeof KINDS)[number]['value']>('CUSTOM_SESSION')
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [durationLabel, setDurationLabel] = useState('')
  const [deliveryDays, setDeliveryDays] = useState('')
  const [included, setIncluded] = useState('')
  const [exclusions, setExclusions] = useState('')
  const [description, setDescription] = useState('')
  const [expiresInDays, setExpiresInDays] = useState('14')
  const [productId, setProductId] = useState('')
  const [packageId, setPackageId] = useState('')
  const isProductLink = kind === 'PRODUCT_LINK'
  const chosenProduct = products.find((p) => p.id === productId) ?? null

  /** Picking a product fills the title and price from its cheapest package; both stay editable. */
  function chooseProduct(id: string) {
    setProductId(id)
    const product = products.find((p) => p.id === id)
    const first = product?.packages[0]
    setPackageId(first?.id ?? '')
    if (product) setTitle(product.title.slice(0, 150))
    if (first) setAmount((first.priceCents / 100).toFixed(2))
  }
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (blockedReason) {
    return (
      <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        {blockedReason}
      </p>
    )
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-xl border border-mv-plum/20 bg-white px-4 py-2 text-sm font-semibold text-mv-plum hover:bg-mv-mist"
      >
        <Tag className="h-4 w-4" aria-hidden="true" />
        Send an offer
      </button>
    )
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (sending) return
    const amountCents = toCents(amount)
    if (amountCents === null) {
      setError('Enter a price like 120 or 120.50.')
      return
    }
    setSending(true)
    setError(null)
    try {
      const res = await fetch('/api/coach/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId,
          kind,
          title,
          description: description || null,
          amountCents,
          productId: isProductLink ? productId : null,
          packageId: isProductLink ? packageId : null,
          includedDeliverables: included || null,
          exclusions: exclusions || null,
          durationLabel: durationLabel || null,
          deliveryDays: deliveryDays ? Number.parseInt(deliveryDays, 10) : null,
          expiresInDays: Number.parseInt(expiresInDays, 10) || 14,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        // The form keeps everything typed, so nothing is lost on a refusal.
        setError(data?.error ?? 'The offer was not sent. Please try again.')
        return
      }
      setTitle('')
      setAmount('')
      setDurationLabel('')
      setDeliveryDays('')
      setIncluded('')
      setExclusions('')
      setDescription('')
      setProductId('')
      setPackageId('')
      setOpen(false)
      router.refresh()
    } catch {
      setError('The offer was not sent. Please check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-slate-900">Send an offer</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-slate-500 hover:text-slate-700">
          Cancel
        </button>
      </div>
      <p className="text-xs text-slate-500">
        The client pays through MyVow and the same platform fee applies as for a listed service. Asking for
        payment outside MyVow is not allowed.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-slate-700">Type</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={inputClass}>
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-slate-700">Price (USD)</span>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            required
            placeholder="120.00"
            className={inputClass}
          />
        </label>
      </div>

      {isProductLink && (
        products.length === 0 ? (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            You have no published products yet. Publish one in My Services to offer it here.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-slate-700">Product</span>
              <select value={productId} onChange={(e) => chooseProduct(e.target.value)} required className={inputClass}>
                <option value="">Choose a product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-slate-700">Package</span>
              <select
                value={packageId}
                onChange={(e) => {
                  setPackageId(e.target.value)
                  const pkg = chosenProduct?.packages.find((x) => x.id === e.target.value)
                  if (pkg) setAmount((pkg.priceCents / 100).toFixed(2))
                }}
                required
                disabled={!chosenProduct}
                className={inputClass}
              >
                {(chosenProduct?.packages ?? []).map((pkg) => (
                  <option key={pkg.id} value={pkg.id}>
                    {pkg.name} (listed at ${(pkg.priceCents / 100).toFixed(2)})
                  </option>
                ))}
              </select>
            </label>
          </div>
        )
      )}

      <label className="block text-sm">
        <span className="text-slate-700">Title</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          minLength={3}
          maxLength={150}
          placeholder="Couples intensive"
          className={inputClass}
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm">
          <span className="text-slate-700">Duration</span>
          <input
            value={durationLabel}
            onChange={(e) => setDurationLabel(e.target.value)}
            maxLength={60}
            placeholder="90 minutes"
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          <span className="text-slate-700">Delivered within (days)</span>
          <input
            value={deliveryDays}
            onChange={(e) => setDeliveryDays(e.target.value)}
            type="number"
            min={1}
            max={365}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          <span className="text-slate-700">Open for (days)</span>
          <input
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(e.target.value)}
            type="number"
            min={1}
            max={60}
            required
            className={inputClass}
          />
        </label>
      </div>

      <label className="block text-sm">
        <span className="text-slate-700">What is included{isProductLink ? ' (optional: defaults to the listed package)' : ''}</span>
        <textarea
          value={included}
          onChange={(e) => setIncluded(e.target.value)}
          required={!isProductLink}
          minLength={isProductLink ? undefined : 20}
          maxLength={4000}
          rows={3}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        <span className="text-slate-700">What is not included{isProductLink ? ' (optional)' : ''}</span>
        <textarea
          value={exclusions}
          onChange={(e) => setExclusions(e.target.value)}
          required={!isProductLink}
          minLength={isProductLink ? undefined : 10}
          maxLength={4000}
          rows={2}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        <span className="text-slate-700">Note to the client (optional)</span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={2000}
          rows={2}
          className={inputClass}
        />
      </label>

      <div className="flex items-center justify-between gap-3">
        <div role="alert" className="text-sm text-red-700">
          {error}
        </div>
        <button
          type="submit"
          disabled={sending}
          className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Send offer
        </button>
      </div>
    </form>
  )
}
