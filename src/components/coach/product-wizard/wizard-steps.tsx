'use client'

/**
 * The eight wizard step bodies. Each is a presentational component over the
 * shared ProductDraft plus a `patch` setter and a `mediaActions` bundle for the
 * media step. All persistence lives in ProductWizard.
 */

import { useRef } from 'react'
import { Plus, X, Trash2, Star, UploadCloud, Image as ImageIcon, FileText, Video, Music } from 'lucide-react'
import {
  PRODUCT_TYPES,
  PRODUCT_TYPE_LABEL,
  DELIVERY_METHODS,
  DELIVERY_METHOD_LABEL,
  PACKAGE_TIERS,
  isDigitalProductType,
  type ProductType,
  type DeliveryMethod,
  type PackageTier,
} from '@/lib/coach-products/enums'
import { mediaUrl } from '@/components/course-builder/builder-api'
import type { ProductDraft, PackageDraft, ExtraDraft, FaqDraft } from './types'

type Patch = (partial: Partial<ProductDraft>) => void

const input =
  'w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none transition'
const label = 'block text-sm font-medium text-slate-700 mb-1.5'

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function StepType({ draft, patch }: { draft: ProductDraft; patch: Patch }) {
  return (
    <div className="space-y-6">
      <div>
        <p className={label}>What are you selling?</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {PRODUCT_TYPES.map((t: ProductType) => (
            <button
              key={t}
              type="button"
              onClick={() => patch({ productType: t })}
              className={`text-left rounded-xl border p-4 transition ${
                draft.productType === t
                  ? 'border-plum-500 bg-plum-50 ring-2 ring-plum-200'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <span className="font-medium text-slate-900 text-sm">{PRODUCT_TYPE_LABEL[t]}</span>
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className={label} htmlFor="title">
          Product title
        </label>
        <input
          id="title"
          className={input}
          value={draft.title}
          maxLength={150}
          placeholder="e.g. Marriage Restoration Coaching"
          onChange={(e) => patch({ title: e.target.value })}
        />
      </div>
    </div>
  )
}

export function StepBasic({ draft, patch }: { draft: ProductDraft; patch: Patch }) {
  function toggleDelivery(m: DeliveryMethod) {
    const has = draft.deliveryMethods.includes(m)
    patch({
      deliveryMethods: has
        ? draft.deliveryMethods.filter((x) => x !== m)
        : [...draft.deliveryMethods, m],
    })
  }
  return (
    <div className="space-y-5">
      <label className="block">
        <span className={label}>Short tagline</span>
        <input
          className={input}
          value={draft.tagline}
          maxLength={200}
          placeholder="Helping couples rebuild trust."
          onChange={(e) => patch({ tagline: e.target.value })}
        />
      </label>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block">
          <span className={label}>Category</span>
          <input className={input} value={draft.category} onChange={(e) => patch({ category: e.target.value })} />
        </label>
        <label className="block">
          <span className={label}>Subcategory</span>
          <input className={input} value={draft.subcategory} onChange={(e) => patch({ subcategory: e.target.value })} />
        </label>
        <label className="block">
          <span className={label}>Language</span>
          <input className={input} value={draft.language} onChange={(e) => patch({ language: e.target.value })} />
        </label>
      </div>
      <div>
        <p className={label}>Delivery method</p>
        <div className="flex flex-wrap gap-2">
          {DELIVERY_METHODS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => toggleDelivery(m)}
              className={`rounded-full border px-3 py-1.5 text-sm transition ${
                draft.deliveryMethods.includes(m)
                  ? 'border-plum-500 bg-plum-50 text-plum-800'
                  : 'border-slate-200 text-slate-600 hover:border-slate-300'
              }`}
            >
              {DELIVERY_METHOD_LABEL[m]}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function StepDescription({ draft, patch }: { draft: ProductDraft; patch: Patch }) {
  return (
    <div>
      <label htmlFor="wizard-description" className={label}>Describe your service</label>
      <p id="wizard-description-hint" className="text-xs text-slate-500 mb-2">
        Who it&rsquo;s for, the problem it solves, what happens in sessions, and the outcomes.
      </p>
      <textarea
        id="wizard-description"
        aria-describedby="wizard-description-hint"
        className={`${input} min-h-[220px] leading-relaxed`}
        value={draft.description}
        maxLength={20000}
        onChange={(e) => patch({ description: e.target.value })}
      />
    </div>
  )
}

function EditableList({
  items,
  onChange,
  placeholder,
  addLabel,
}: {
  items: string[]
  onChange: (items: string[]) => void
  placeholder: string
  addLabel: string
}) {
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2">
          <input aria-label={`${addLabel.replace(/^Add /, '')} ${i + 1}`}
            className={input}
            value={item}
            placeholder={placeholder}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
          />
          <button
            type="button"
            aria-label={`Remove ${addLabel.replace(/^Add /, '')} ${i + 1}`}
            className="shrink-0 rounded-xl border border-slate-200 px-3 text-slate-500 hover:text-rose-500 hover:border-rose-200"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-plum-700 hover:text-plum-900"
        onClick={() => onChange([...items, ''])}
      >
        <Plus className="w-4 h-4" /> {addLabel}
      </button>
    </div>
  )
}

export function StepBenefits({ draft, patch }: { draft: ProductDraft; patch: Patch }) {
  return (
    <div>
      <p className={label}>What customers get</p>
      <p className="text-xs text-slate-500 mb-3">Each line is one benefit shown with a tick on the product page.</p>
      <EditableList
        items={draft.benefits}
        onChange={(benefits) => patch({ benefits })}
        placeholder="e.g. 60-minute Zoom session"
        addLabel="Add benefit"
      />
    </div>
  )
}

const emptyPackage = (tier: PackageTier): PackageDraft => ({
  tier,
  name: tier.charAt(0) + tier.slice(1).toLowerCase(),
  description: '',
  priceDollars: '',
  sessionLengthMinutes: '',
  sessionCount: '',
  deliveryDays: '',
  emailSupport: false,
  resources: [],
  originalPriceDollars: '',
  discountPercent: '',
  discountEndsAt: '',
  couponCode: '',
})

export function StepPackages({ draft, patch }: { draft: ProductDraft; patch: Patch }) {
  const usedTiers = new Set(draft.packages.map((p) => p.tier))
  const availableTier = PACKAGE_TIERS.find((t) => !usedTiers.has(t))

  function updatePkg(i: number, partial: Partial<PackageDraft>) {
    patch({ packages: draft.packages.map((p, j) => (j === i ? { ...p, ...partial } : p)) })
  }

  return (
    <div className="space-y-5">
      <p className="text-xs text-slate-500">
        Offer one to three tiers. Prices are what the customer pays; the &ldquo;was&rdquo; price is optional.
      </p>
      {draft.packages.map((pkg, i) => (
        <div key={pkg.tier} className="rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-plum-700">{pkg.tier}</span>
            <button
              type="button"
              className="text-slate-500 hover:text-rose-500"
              aria-label="Remove package"
              onClick={() => patch({ packages: draft.packages.filter((_, j) => j !== i) })}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block">
              <span className={label}>Package name</span>
              <input className={input} value={pkg.name} onChange={(e) => updatePkg(i, { name: e.target.value })} />
            </label>
            <label className="block">
              <span className={label}>Price (in your currency, e.g. 75.00)</span>
              <input
                className={input}
                inputMode="decimal"
                value={pkg.priceDollars}
                onChange={(e) => updatePkg(i, { priceDollars: e.target.value })}
              />
            </label>
          </div>
          <label className="block">
            <span className={label}>Description</span>
            <textarea
              className={`${input} min-h-[64px]`}
              value={pkg.description}
              onChange={(e) => updatePkg(i, { description: e.target.value })}
            />
          </label>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block">
              <span className={label}>Session length (min)</span>
              <input
                className={input}
                inputMode="numeric"
                value={pkg.sessionLengthMinutes}
                onChange={(e) => updatePkg(i, { sessionLengthMinutes: e.target.value })}
              />
            </label>
            <label className="block">
              <span className={label}>No. of sessions</span>
              <input
                className={input}
                inputMode="numeric"
                value={pkg.sessionCount}
                onChange={(e) => updatePkg(i, { sessionCount: e.target.value })}
              />
            </label>
            <label className="block">
              <span className={label}>Delivery time (days)</span>
              <input
                className={input}
                inputMode="numeric"
                value={pkg.deliveryDays}
                onChange={(e) => updatePkg(i, { deliveryDays: e.target.value })}
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={pkg.emailSupport}
              onChange={(e) => updatePkg(i, { emailSupport: e.target.checked })}
            />
            Includes email support
          </label>
          <details className="text-sm">
            <summary className="cursor-pointer text-plum-700 font-medium">Discount (optional)</summary>
            <div className="grid sm:grid-cols-2 gap-3 mt-3">
              <label className="block">
                <span className={label}>Original &ldquo;was&rdquo; price</span>
                <input
                  className={input}
                  inputMode="decimal"
                  value={pkg.originalPriceDollars}
                  onChange={(e) => updatePkg(i, { originalPriceDollars: e.target.value })}
                />
              </label>
              <label className="block">
                <span className={label}>Discount %</span>
                <input
                  className={input}
                  inputMode="numeric"
                  value={pkg.discountPercent}
                  onChange={(e) => updatePkg(i, { discountPercent: e.target.value })}
                />
              </label>
              <label className="block">
                <span className={label}>Discount ends</span>
                <input
                  className={input}
                  type="date"
                  value={pkg.discountEndsAt}
                  onChange={(e) => updatePkg(i, { discountEndsAt: e.target.value })}
                />
              </label>
              <label className="block">
                <span className={label}>Coupon code</span>
                <input
                  className={input}
                  value={pkg.couponCode}
                  onChange={(e) => updatePkg(i, { couponCode: e.target.value })}
                />
              </label>
            </div>
          </details>
        </div>
      ))}
      {availableTier && draft.packages.length < 3 && (
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-plum-700 hover:text-plum-900"
          onClick={() => patch({ packages: [...draft.packages, emptyPackage(availableTier)] })}
        >
          <Plus className="w-4 h-4" /> Add {availableTier.toLowerCase()} package
        </button>
      )}
    </div>
  )
}

const KIND_ICON = { IMAGE: ImageIcon, VIDEO: Video, PDF: FileText, AUDIO: Music } as const

export interface MediaActions {
  upload: (file: File) => Promise<void>
  remove: (rowId: string) => Promise<void>
  setHero: (rowId: string) => Promise<void>
  uploading: boolean
  error: string | null
}

export function StepMedia({ draft, actions }: { draft: ProductDraft; actions: MediaActions }) {
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        Add images, video, PDFs or audio. Pick one image as the hero shown at the top of the page.
      </p>
      {draft.id ? (
        <>
          <input aria-label="Upload media"
            ref={fileRef}
            type="file"
            className="hidden"
            accept="image/*,video/*,application/pdf,audio/*"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (file) await actions.upload(file)
              if (fileRef.current) fileRef.current.value = ''
            }}
          />
          <button
            type="button"
            disabled={actions.uploading}
            onClick={() => fileRef.current?.click()}
            className="flex items-center justify-center gap-2 w-full rounded-xl border-2 border-dashed border-slate-300 py-8 text-slate-500 hover:border-plum-400 hover:text-plum-600 transition disabled:opacity-50"
          >
            <UploadCloud className="w-5 h-5" />
            {actions.uploading ? 'Uploading…' : 'Upload a file'}
          </button>
          {actions.error && <p className="text-sm text-rose-600">{actions.error}</p>}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {draft.media.map((m) => {
              const Icon = KIND_ICON[m.kind]
              const isHero = draft.heroMediaId === m.id
              return (
                <div key={m.id} className="relative rounded-xl border border-slate-200 overflow-hidden group">
                  {m.kind === 'IMAGE' ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={mediaUrl(m.mediaObjectId)} alt={m.caption ?? ''} className="w-full h-28 object-cover" />
                  ) : (
                    <div className="w-full h-28 flex items-center justify-center bg-slate-50 text-slate-500">
                      <Icon className="w-8 h-8" />
                    </div>
                  )}
                  <div className="absolute top-1 right-1 flex gap-1">
                    {m.kind === 'IMAGE' && (
                      <button
                        type="button"
                        aria-label="Set as hero"
                        onClick={() => actions.setHero(m.id)}
                        className={`rounded-full p-1.5 ${isHero ? 'bg-plum-600 text-white' : 'bg-white/90 text-slate-500 hover:text-plum-600'}`}
                      >
                        <Star className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Remove"
                      onClick={() => actions.remove(m.id)}
                      className="rounded-full p-1.5 bg-white/90 text-slate-500 hover:text-rose-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {isHero && (
                    <span className="absolute bottom-1 left-1 text-[10px] font-bold uppercase bg-plum-600 text-white px-1.5 py-0.5 rounded">
                      Hero
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <p className="text-sm text-slate-500">Save the earlier steps first, then you can add media here.</p>
      )}
    </div>
  )
}

export function StepAvailability({ draft, patch }: { draft: ProductDraft; patch: Patch }) {
  const digital = isDigitalProductType(draft.productType)
  if (digital) {
    return (
      <p className="text-sm text-slate-500">
        This is a digital product, so there&rsquo;s no calendar to set. Move on to publishing.
      </p>
    )
  }
  function toggleDay(d: string) {
    patch({
      workingDays: draft.workingDays.includes(d)
        ? draft.workingDays.filter((x) => x !== d)
        : [...draft.workingDays, d],
    })
  }
  return (
    <div className="space-y-5">
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={draft.bookingRequired}
          onChange={(e) => patch({ bookingRequired: e.target.checked })}
        />
        Booking required (clients pick a time)
      </label>
      <label className="block">
        <span className={label}>Timezone</span>
        <input className={input} placeholder="e.g. Europe/London" value={draft.timezone} onChange={(e) => patch({ timezone: e.target.value })} />
      </label>
      <div>
        <p className={label}>Working days</p>
        <div className="flex flex-wrap gap-2">
          {WEEK_DAYS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => toggleDay(d)}
              className={`rounded-full border px-3 py-1.5 text-sm transition ${
                draft.workingDays.includes(d)
                  ? 'border-plum-500 bg-plum-50 text-plum-800'
                  : 'border-slate-200 text-slate-600 hover:border-slate-300'
              }`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block">
          <span className={label}>Available from</span>
          <input className={input} type="time" value={draft.hoursStart} onChange={(e) => patch({ hoursStart: e.target.value })} />
        </label>
        <label className="block">
          <span className={label}>Available until</span>
          <input className={input} type="time" value={draft.hoursEnd} onChange={(e) => patch({ hoursEnd: e.target.value })} />
        </label>
      </div>
    </div>
  )
}

export function StepSeo({ draft, patch }: { draft: ProductDraft; patch: Patch }) {
  return (
    <div className="space-y-5">
      <div>
        <p className={label}>Extras (optional upsells)</p>
        <p className="text-xs text-slate-500 mb-2">Add-ons a customer can choose at checkout.</p>
        {draft.extras.map((ex: ExtraDraft, i) => (
          <div key={i} className="flex gap-2 mb-2">
            <input aria-label="Extra title"
              className={input}
              placeholder="e.g. Extra 30 minutes"
              value={ex.title}
              onChange={(e) => patch({ extras: draft.extras.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })}
            />
            <input aria-label="Extra price"
              className={`${input} w-32`}
              inputMode="decimal"
              placeholder="Price"
              value={ex.priceDollars}
              onChange={(e) => patch({ extras: draft.extras.map((x, j) => (j === i ? { ...x, priceDollars: e.target.value } : x)) })}
            />
            <button
              type="button"
              aria-label="Remove extra"
              className="shrink-0 rounded-xl border border-slate-200 px-3 text-slate-500 hover:text-rose-500"
              onClick={() => patch({ extras: draft.extras.filter((_, j) => j !== i) })}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-plum-700 hover:text-plum-900"
          onClick={() => patch({ extras: [...draft.extras, { title: '', priceDollars: '' }] })}
        >
          <Plus className="w-4 h-4" /> Add extra
        </button>
      </div>

      <div>
        <p className={label}>FAQ (optional)</p>
        {draft.faqs.map((f: FaqDraft, i) => (
          <div key={i} className="rounded-xl border border-slate-200 p-3 mb-2 space-y-2">
            <div className="flex gap-2">
              <input aria-label="FAQ question"
                className={input}
                placeholder="Question"
                value={f.question}
                onChange={(e) => patch({ faqs: draft.faqs.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)) })}
              />
              <button
                type="button"
                aria-label="Remove FAQ"
                className="shrink-0 rounded-xl border border-slate-200 px-3 text-slate-500 hover:text-rose-500"
                onClick={() => patch({ faqs: draft.faqs.filter((_, j) => j !== i) })}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea aria-label="FAQ answer"
              className={`${input} min-h-[56px]`}
              placeholder="Answer"
              value={f.answer}
              onChange={(e) => patch({ faqs: draft.faqs.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)) })}
            />
          </div>
        ))}
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-plum-700 hover:text-plum-900"
          onClick={() => patch({ faqs: [...draft.faqs, { question: '', answer: '' }] })}
        >
          <Plus className="w-4 h-4" /> Add FAQ
        </button>
      </div>

      <div className="border-t border-slate-100 pt-5 space-y-4">
        <label className="block">
          <span className={label}>SEO meta title</span>
          <input className={input} maxLength={70} value={draft.metaTitle} onChange={(e) => patch({ metaTitle: e.target.value })} />
        </label>
        <label className="block">
          <span className={label}>SEO meta description</span>
          <textarea
            className={`${input} min-h-[64px]`}
            maxLength={200}
            value={draft.metaDescription}
            onChange={(e) => patch({ metaDescription: e.target.value })}
          />
        </label>
      </div>
    </div>
  )
}
