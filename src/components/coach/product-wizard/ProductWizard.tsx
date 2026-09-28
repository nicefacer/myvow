'use client'

/**
 * The 8-step "My Services" product wizard.
 *
 * One working ProductDraft in state. Each step persists its own slice on
 * "Continue" (a draft is created after the first step, so nothing is lost), and
 * media is saved as it is uploaded. The final step publishes.
 */

import { useCallback, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Check, Loader2 } from 'lucide-react'
import type { ProductDraft } from './types'
import * as api from './api'
import { WizardApiError } from './api'
import {
  StepType,
  StepBasic,
  StepDescription,
  StepBenefits,
  StepPackages,
  StepMedia,
  StepAvailability,
  StepSeo,
  type MediaActions,
} from './wizard-steps'

const STEPS = [
  'Type',
  'Basics',
  'Description',
  'Benefits',
  'Packages',
  'Media',
  'Availability',
  'Publish',
] as const

/** Dollars string -> integer cents, or null when blank/invalid. */
function toCents(dollars: string): number | null {
  const n = Number.parseFloat(dollars)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 100)
}
function toInt(v: string): number | null {
  const n = Number.parseInt(v, 10)
  return Number.isInteger(n) && n >= 0 ? n : null
}

export function emptyDraft(): ProductDraft {
  return {
    id: null,
    productType: 'ONE_ON_ONE',
    title: '',
    tagline: '',
    category: '',
    subcategory: '',
    language: '',
    deliveryMethods: [],
    description: '',
    benefits: [],
    packages: [],
    extras: [],
    faqs: [],
    media: [],
    heroMediaId: null,
    bookingRequired: false,
    timezone: '',
    workingDays: [],
    hoursStart: '',
    hoursEnd: '',
    metaTitle: '',
    metaDescription: '',
    visibility: 'DRAFT',
  }
}

export default function ProductWizard({ initial }: { initial: ProductDraft }) {
  const router = useRouter()
  const [draft, setDraft] = useState<ProductDraft>(initial)
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [mediaError, setMediaError] = useState<string | null>(null)

  const patch = useCallback((partial: Partial<ProductDraft>) => {
    setDraft((d) => ({ ...d, ...partial }))
  }, [])

  /** Persist the current step. Returns the (possibly newly created) product id. */
  async function persistStep(current: number, d: ProductDraft): Promise<string> {
    let id = d.id
    if (current === 0) {
      if (!d.title.trim()) throw new WizardApiError(400, 'Give the product a title.')
      if (!id) {
        const { product } = await api.createProduct(d.productType, d.title.trim())
        id = product.id
        setDraft((prev) => ({ ...prev, id }))
        // Move the URL to the edit route so a refresh keeps the draft.
        router.replace(`/coach/provider-dashboard/pricing/${id}/edit`)
      } else {
        await api.patchProduct(id, { productType: d.productType, title: d.title.trim() })
      }
      return id
    }
    if (!id) throw new WizardApiError(400, 'Save the first step before continuing.')
    switch (current) {
      case 1:
        await api.patchProduct(id, {
          tagline: d.tagline || null,
          category: d.category || null,
          subcategory: d.subcategory || null,
          language: d.language || null,
          deliveryMethods: d.deliveryMethods,
        })
        break
      case 2:
        await api.patchProduct(id, { description: d.description })
        break
      case 3:
        await api.putBenefits(id, d.benefits.map((b) => b.trim()).filter(Boolean))
        break
      case 4: {
        const packages = d.packages.map((p) => {
          const priceCents = toCents(p.priceDollars)
          if (priceCents === null) throw new WizardApiError(400, `Enter a price for the ${p.tier.toLowerCase()} package.`)
          return {
            tier: p.tier,
            name: p.name.trim() || p.tier,
            description: p.description || null,
            priceCents,
            sessionLengthMinutes: toInt(p.sessionLengthMinutes),
            sessionCount: toInt(p.sessionCount),
            deliveryDays: toInt(p.deliveryDays),
            emailSupport: p.emailSupport,
            resources: p.resources,
            originalPriceCents: toCents(p.originalPriceDollars),
            discountPercent: toInt(p.discountPercent),
            discountEndsAt: p.discountEndsAt ? new Date(p.discountEndsAt).toISOString() : null,
            couponCode: p.couponCode || null,
          }
        })
        if (packages.length > 0) await api.putPackages(id, packages)
        break
      }
      case 6:
        await api.patchProduct(id, {
          bookingRequired: d.bookingRequired,
          timezone: d.timezone || null,
          workingDays: d.workingDays,
          hoursStart: d.hoursStart || null,
          hoursEnd: d.hoursEnd || null,
        })
        break
      case 7:
        await api.putExtras(
          id,
          d.extras
            .filter((e) => e.title.trim())
            .map((e) => ({ title: e.title.trim(), priceCents: toCents(e.priceDollars) ?? 0 }))
        )
        await api.putFaqs(
          id,
          d.faqs.filter((f) => f.question.trim() && f.answer.trim())
        )
        await api.patchProduct(id, {
          metaTitle: d.metaTitle || null,
          metaDescription: d.metaDescription || null,
        })
        break
    }
    return id
  }

  async function next() {
    setError(null)
    setBusy(true)
    try {
      await persistStep(step, draft)
      setStep((s) => Math.min(s + 1, STEPS.length - 1))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function back() {
    setError(null)
    setStep((s) => Math.max(s - 1, 0))
  }

  async function publish() {
    setError(null)
    setBusy(true)
    try {
      await persistStep(7, draft)
      const { product } = await api.publishProduct(draft.id!, 'PUBLISHED')
      patch({ visibility: product.visibility as ProductDraft['visibility'] })
      router.push('/coach/provider-dashboard/pricing')
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not publish. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const mediaActions: MediaActions = useMemo(
    () => ({
      uploading,
      error: mediaError,
      upload: async (file: File) => {
        if (!draft.id) return
        setMediaError(null)
        setUploading(true)
        try {
          const mediaObjectId = await api.uploadProductMedia(file, draft.id, api.purposeForFile(file))
          const makeHero = file.type.startsWith('image/') && !draft.heroMediaId
          const { media } = await api.attachMedia(draft.id, mediaObjectId, makeHero)
          const kind = file.type.startsWith('image/')
            ? 'IMAGE'
            : file.type.startsWith('video/')
              ? 'VIDEO'
              : file.type.startsWith('audio/')
                ? 'AUDIO'
                : 'PDF'
          setDraft((d) => ({
            ...d,
            media: [...d.media, { id: media.id, mediaObjectId, kind, caption: null, sortOrder: d.media.length }],
            heroMediaId: makeHero ? media.id : d.heroMediaId,
          }))
        } catch (e) {
          setMediaError(e instanceof Error ? e.message : 'Upload failed.')
        } finally {
          setUploading(false)
        }
      },
      remove: async (rowId: string) => {
        if (!draft.id) return
        await api.removeMedia(draft.id, rowId)
        setDraft((d) => ({
          ...d,
          media: d.media.filter((m) => m.id !== rowId),
          heroMediaId: d.heroMediaId === rowId ? null : d.heroMediaId,
        }))
      },
      setHero: async (rowId: string) => {
        if (!draft.id) return
        await api.setHeroMedia(draft.id, rowId)
        setDraft((d) => ({ ...d, heroMediaId: rowId }))
      },
    }),
    [draft.id, draft.heroMediaId, uploading, mediaError]
  )

  return (
    <div className="max-w-3xl">
      {/* Progress */}
      <ol className="flex flex-wrap gap-1.5 mb-6">
        {STEPS.map((name, i) => (
          <li key={name} className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={i > step && !draft.id}
              onClick={() => i <= step && setStep(i)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                i === step
                  ? 'bg-plum-600 text-white'
                  : i < step
                    ? 'bg-plum-100 text-plum-800'
                    : 'bg-slate-100 text-slate-400'
              }`}
            >
              {i < step ? <Check className="w-3 h-3" /> : <span>{i + 1}</span>}
              {name}
            </button>
          </li>
        ))}
      </ol>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="font-serif text-xl text-plum-900 mb-4">{STEPS[step]}</h2>

        {step === 0 && <StepType draft={draft} patch={patch} />}
        {step === 1 && <StepBasic draft={draft} patch={patch} />}
        {step === 2 && <StepDescription draft={draft} patch={patch} />}
        {step === 3 && <StepBenefits draft={draft} patch={patch} />}
        {step === 4 && <StepPackages draft={draft} patch={patch} />}
        {step === 5 && <StepMedia draft={draft} actions={mediaActions} />}
        {step === 6 && <StepAvailability draft={draft} patch={patch} />}
        {step === 7 && <StepSeo draft={draft} patch={patch} />}

        {error && <p className="mt-4 text-sm text-rose-600">{error}</p>}
      </div>

      <div className="flex items-center justify-between mt-5">
        <button
          type="button"
          onClick={back}
          disabled={step === 0 || busy}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>

        {step < STEPS.length - 1 ? (
          <button
            type="button"
            onClick={next}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Continue <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={publish}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Publish
          </button>
        )}
      </div>
    </div>
  )
}
