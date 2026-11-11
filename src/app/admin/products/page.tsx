'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, Plus, Upload } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { uploadShopMedia } from '@/components/shop/uploadShopMedia'

/**
 * The shop catalogue, for admins (Slice 23d). Rewritten from a mockup whose
 * form saved nothing and whose list showed published products only.
 *
 * - MyVow's own products (seller "MyVow") are created and edited here,
 *   physical or digital, with stock and the shipping charge an admin sets.
 * - Members' products are reviewed in Content Approval; here an admin can see
 *   every one, in any status, and take one off sale.
 * - A digital product needs its download attached before it can be published.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

type Product = {
  id: string
  name: string
  slug: string
  description: string
  longDescription: string | null
  category: string
  price: string
  salePrice: string | null
  status: string
  isPhysical: boolean
  inventory: number
  shippingCents: number | null
  featured: boolean
  proceedsTo: string | null
  sellerUserId: string | null
  sellerName: string
  digitalMediaId: string | null
  displayPrice: number
}

const CATEGORIES = ['Books', 'Apparel', 'Devotionals', 'Music', 'Art', 'Accessories', 'Courses', 'Gift Cards', 'Other']
const STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'OUT_OF_STOCK', 'ARCHIVED']

export default function AdminProductsPage() {
  const [products, setProducts] = useState<Product[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'myvow' | 'sellers'>('all')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Product | 'new' | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/shop/products', { cache: 'no-store' })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? 'Could not load products.')
      setProducts(body.products)
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (products ?? []).filter(
      (p) =>
        (filter === 'all' || (filter === 'myvow' ? p.sellerUserId === null : p.sellerUserId !== null)) &&
        (!q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q) || p.sellerName.toLowerCase().includes(q))
    )
  }, [products, filter, query])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Products</h1>
          <p className="text-sm text-gray-500">
            MyVow&rsquo;s own products, and everything members sell. Members&rsquo; listings are approved in Content Approval.
          </p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
          <Plus className="h-4 w-4" aria-hidden="true" /> New MyVow product
        </button>
      </div>

      {editing && (
        <ProductEditor
          product={editing === 'new' ? null : editing}
          onDone={() => {
            setEditing(null)
            void load()
          }}
        />
      )}

      <div className="flex flex-wrap gap-2">
        {(['all', 'myvow', 'sellers'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-sm ${filter === f ? 'bg-slate-900 text-white' : 'border border-slate-200'}`}
          >
            {f === 'all' ? 'All' : f === 'myvow' ? 'MyVow' : 'Member sellers'}
          </button>
        ))}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, category or seller"
          aria-label="Search products"
          className="ml-auto w-64 rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
        />
      </div>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!products ? (
        <Loader2 className="h-5 w-5 animate-spin text-slate-500" aria-label="Loading products" />
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">No products.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="px-4 py-2 font-medium">Product</th>
                <th className="px-4 py-2 font-medium">Seller</th>
                <th className="px-4 py-2 font-medium">Kind</th>
                <th className="px-4 py-2 font-medium text-right">Price / buyer pays</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2">
                    <p className="font-medium text-slate-900">{p.name}</p>
                    <p className="text-xs text-slate-500">{p.category}</p>
                  </td>
                  <td className="px-4 py-2 text-slate-600">{p.sellerName}</td>
                  <td className="px-4 py-2 text-slate-600">
                    {p.isPhysical
                      ? `Physical, ${p.inventory} in stock, ${formatCurrency((p.shippingCents ?? 0) / 100)} shipping`
                      : p.digitalMediaId
                        ? 'Digital, file attached'
                        : 'Digital, no file yet'}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatCurrency(Number(p.salePrice ?? p.price))} / {formatCurrency(p.displayPrice)}
                  </td>
                  <td className="px-4 py-2 text-xs">{p.status.toLowerCase().replace('_', ' ')}</td>
                  <td className="px-4 py-2 text-right">
                    {p.sellerUserId === null ? (
                      <button type="button" onClick={() => setEditing(p)} className="rounded-lg border border-slate-200 px-2 py-1 text-xs">
                        Edit
                      </button>
                    ) : p.status !== 'ARCHIVED' ? (
                      <ArchiveButton slug={p.slug} onDone={load} />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function ArchiveButton({ slug, onDone }: { slug: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  async function archive() {
    if (!window.confirm('Take this member product off sale?')) return
    setBusy(true)
    await fetch(`/api/products/${encodeURIComponent(slug)}`, { method: 'DELETE' }).catch(() => null)
    setBusy(false)
    onDone()
  }
  return (
    <button type="button" onClick={archive} disabled={busy} className="rounded-lg border border-slate-200 px-2 py-1 text-xs disabled:opacity-50">
      {busy ? 'Archiving' : 'Take off sale'}
    </button>
  )
}

function ProductEditor({ product, onDone }: { product: Product | null; onDone: () => void }) {
  const [name, setName] = useState(product?.name ?? '')
  const [description, setDescription] = useState(product?.description ?? '')
  const [longDescription, setLongDescription] = useState(product?.longDescription ?? '')
  const [category, setCategory] = useState(product?.category ?? CATEGORIES[0])
  const [price, setPrice] = useState(product ? String(Number(product.price)) : '')
  const [salePrice, setSalePrice] = useState(product?.salePrice ? String(Number(product.salePrice)) : '')
  const [isPhysical, setIsPhysical] = useState(product?.isPhysical ?? true)
  const [inventory, setInventory] = useState(String(product?.inventory ?? 0))
  const [shipping, setShipping] = useState(product?.shippingCents != null ? (product.shippingCents / 100).toFixed(2) : '')
  const [featured, setFeatured] = useState(product?.featured ?? false)
  const [proceedsTo, setProceedsTo] = useState(product?.proceedsTo ?? 'general')
  const [status, setStatus] = useState(product?.status ?? 'DRAFT')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    const body = {
      name,
      description,
      longDescription: longDescription || null,
      category,
      price: Number(price),
      salePrice: salePrice ? Number(salePrice) : null,
      isPhysical,
      inventory: isPhysical ? Number.parseInt(inventory, 10) || 0 : 0,
      shippingCents: isPhysical ? Math.round(Number(shipping || '0') * 100) : null,
      featured,
      proceedsTo,
      status,
    }
    try {
      const res = await fetch(product ? `/api/products/${encodeURIComponent(product.slug)}` : '/api/products', {
        method: product ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'Not saved.')
        return
      }
      onDone()
    } catch {
      setError('Not saved. Please check your connection.')
    } finally {
      setSaving(false)
    }
  }

  const attach = (purpose: 'shop-product-file' | 'shop-product-image') => async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !product) return
    setUploading(purpose)
    setError(null)
    try {
      const mediaId = await uploadShopMedia(product.id, purpose, file)
      const patch = purpose === 'shop-product-file' ? { digitalMediaId: mediaId } : { images: [`/api/media/objects/${mediaId}`] }
      const res = await fetch(`/api/products/${encodeURIComponent(product.slug)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ?? 'The upload was not saved.')
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setUploading(null)
    }
  }

  const input = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm'
  return (
    <form onSubmit={save} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold">{product ? `Edit ${product.name}` : 'New MyVow product'}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={150} className={input} />
        </label>
        <label className="block text-sm">
          Category
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={input}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="block text-sm">
        Short description
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} required minLength={10} maxLength={500} rows={2} className={input} />
      </label>
      <label className="block text-sm">
        Full description (optional)
        <textarea value={longDescription} onChange={(e) => setLongDescription(e.target.value)} maxLength={20_000} rows={4} className={input} />
      </label>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block text-sm">
          Price (USD)
          <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" required className={input} />
        </label>
        <label className="block text-sm">
          Sale price (optional)
          <input value={salePrice} onChange={(e) => setSalePrice(e.target.value)} inputMode="decimal" className={input} />
        </label>
        <label className="block text-sm">
          Proceeds to
          <select value={proceedsTo} onChange={(e) => setProceedsTo(e.target.value)} className={input}>
            <option value="general">General</option>
            <option value="building">Building</option>
            <option value="programs">Programs</option>
          </select>
        </label>
        <label className="block text-sm">
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={input}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.toLowerCase().replace('_', ' ')}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="rounded-xl bg-slate-50 p-4 space-y-3">
        <legend className="text-sm font-medium">Shipping and logistics</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isPhysical} onChange={(e) => setIsPhysical(e.target.checked)} />
          Physical product (MyVow ships it)
        </label>
        {isPhysical ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              In stock
              <input value={inventory} onChange={(e) => setInventory(e.target.value)} inputMode="numeric" className={input} />
            </label>
            <label className="block text-sm">
              Shipping charge per item (USD)
              <input value={shipping} onChange={(e) => setShipping(e.target.value)} inputMode="decimal" placeholder="5.00" className={input} />
            </label>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Digital: buyers download the attached file after paying. {product ? '' : 'Save the product first, then attach the file.'}
          </p>
        )}
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} />
        Featured in the shop
      </label>
      {product && (
        <div className="flex flex-wrap gap-2">
          {!isPhysical && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {uploading === 'shop-product-file' ? 'Uploading' : product.digitalMediaId ? 'Replace download file' : 'Attach download file'}
              <input type="file" className="sr-only" onChange={attach('shop-product-file')} disabled={uploading !== null} />
            </label>
          )}
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {uploading === 'shop-product-image' ? 'Uploading' : 'Picture'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={attach('shop-product-image')} disabled={uploading !== null} />
          </label>
        </div>
      )}
      <div role="alert" className="text-sm text-red-700 empty:hidden">{error}</div>
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? 'Saving' : 'Save'}
        </button>
        <button type="button" onClick={onDone} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">
          Close
        </button>
      </div>
    </form>
  )
}
