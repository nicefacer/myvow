'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { DELIVERY_MODES, EVENT_TYPES, parsePriceToCents, MIN_PAID_PRICE_CENTS } from '@/lib/listings/input'

export type ListingKind = 'EVENT' | 'PROGRAM'

/** What the form edits. Dates are the browser's datetime-local strings. */
export interface ListingFormValues {
  title: string
  description: string
  category: string
  imageUrl: string
  isFree: boolean
  price: string
  // Event
  eventType: (typeof EVENT_TYPES)[number]
  startDate: string
  endDate: string
  location: string
  capacity: string
  // Program
  deliveryMode: '' | (typeof DELIVERY_MODES)[number]
  scheduleText: string
  website: string
  contactInfo: string
}

export const EMPTY_LISTING: ListingFormValues = {
  title: '',
  description: '',
  category: '',
  imageUrl: '',
  isFree: true,
  price: '',
  eventType: 'WORKSHOP',
  startDate: '',
  endDate: '',
  location: '',
  capacity: '',
  deliveryMode: '',
  scheduleText: '',
  website: '',
  contactInfo: '',
}

const label = (s: string) =>
  s
    .split('_')
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ')

/** datetime-local -> ISO, keeping the browser's own zone. Empty stays empty. */
function toIso(local: string): string | undefined {
  if (!local) return undefined
  const d = new Date(local)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

export function buildListingPayload(kind: ListingKind, v: ListingFormValues): Record<string, unknown> {
  const base = {
    entityType: kind,
    title: v.title.trim(),
    description: v.description.trim(),
    category: v.category.trim() || undefined,
    imageUrl: v.imageUrl.trim() || undefined,
    isFree: v.isFree,
    price: v.isFree ? undefined : v.price.trim(),
    currency: 'USD',
  }
  if (kind === 'EVENT') {
    return {
      ...base,
      eventType: v.eventType,
      startDate: toIso(v.startDate),
      endDate: toIso(v.endDate),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      location: v.location.trim() || undefined,
      capacity: v.capacity.trim() ? Number(v.capacity) : undefined,
    }
  }
  return {
    ...base,
    deliveryMode: v.deliveryMode || undefined,
    location: v.location.trim() || undefined,
    scheduleText: v.scheduleText.trim() || undefined,
    startDate: toIso(v.startDate),
    endDate: toIso(v.endDate),
    website: v.website.trim() || undefined,
    contactInfo: v.contactInfo.trim() || undefined,
  }
}

/**
 * Create or edit a program/event listing (Slice 25c). Free vs paid is the
 * participant's price; the form explains what that means for the listing
 * itself: free listings are free to post, paid ones pay the listing fee after
 * approval.
 */
export function ListingForm({
  kind,
  initial = EMPTY_LISTING,
  promotionId,
  onSaved,
  onCancel,
}: {
  kind: ListingKind
  initial?: ListingFormValues
  /** Set when editing an existing request (PATCH); otherwise a new submission. */
  promotionId?: string
  onSaved: () => void
  onCancel?: () => void
}) {
  const [v, setV] = useState<ListingFormValues>(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof ListingFormValues>(key: K, value: ListingFormValues[K]) => setV((p) => ({ ...p, [key]: value }))
  const noun = kind === 'EVENT' ? 'event' : 'program'

  const priceCents = v.isFree ? 0 : parsePriceToCents(v.price)
  const priceProblem =
    !v.isFree && (priceCents === null || priceCents < MIN_PAID_PRICE_CENTS)
      ? 'Enter a price of at least 1.00, for example 49.99.'
      : null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (priceProblem) {
      setError(priceProblem)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(promotionId ? `/api/promotions/${promotionId}` : '/api/promotions', {
        method: promotionId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildListingPayload(kind, v)),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? `Could not save your ${noun}.`)
        return
      }
      onSaved()
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" aria-label={promotionId ? `Edit ${noun}` : `New ${noun}`}>
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="listing-title">Title</Label>
        <Input id="listing-title" value={v.title} onChange={(e) => set('title', e.target.value)} required minLength={3} maxLength={200} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="listing-description">Description</Label>
        <Textarea
          id="listing-description"
          value={v.description}
          onChange={(e) => set('description', e.target.value)}
          required
          minLength={10}
          maxLength={5000}
          rows={6}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="listing-category">Category (optional)</Label>
          <Input id="listing-category" value={v.category} onChange={(e) => set('category', e.target.value)} maxLength={80} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="listing-image">Image address (optional)</Label>
          <Input
            id="listing-image"
            type="url"
            value={v.imageUrl}
            onChange={(e) => set('imageUrl', e.target.value)}
            placeholder="https://"
          />
        </div>
      </div>

      {kind === 'EVENT' ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="listing-event-type">Event type</Label>
              <select
                id="listing-event-type"
                value={v.eventType}
                onChange={(e) => set('eventType', e.target.value as ListingFormValues['eventType'])}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
              >
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {label(t)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="listing-capacity">Capacity (optional)</Label>
              <Input id="listing-capacity" type="number" min={1} value={v.capacity} onChange={(e) => set('capacity', e.target.value)} />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="listing-start">Starts</Label>
              <Input id="listing-start" type="datetime-local" value={v.startDate} onChange={(e) => set('startDate', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="listing-end">Ends</Label>
              <Input id="listing-end" type="datetime-local" value={v.endDate} onChange={(e) => set('endDate', e.target.value)} required />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="listing-location">Location</Label>
            <Input id="listing-location" value={v.location} onChange={(e) => set('location', e.target.value)} placeholder="Venue, city, or Online" />
          </div>
        </>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="listing-mode">How it runs</Label>
              <select
                id="listing-mode"
                value={v.deliveryMode}
                onChange={(e) => set('deliveryMode', e.target.value as ListingFormValues['deliveryMode'])}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="">Not specified</option>
                {DELIVERY_MODES.map((m) => (
                  <option key={m} value={m}>
                    {label(m)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="listing-schedule">Schedule (optional)</Label>
              <Input
                id="listing-schedule"
                value={v.scheduleText}
                onChange={(e) => set('scheduleText', e.target.value)}
                placeholder="8 weeks, Tuesday evenings"
                maxLength={200}
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="listing-start">Starts (optional)</Label>
              <Input id="listing-start" type="datetime-local" value={v.startDate} onChange={(e) => set('startDate', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="listing-end">Ends (optional)</Label>
              <Input id="listing-end" type="datetime-local" value={v.endDate} onChange={(e) => set('endDate', e.target.value)} />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="listing-location">Location (optional)</Label>
              <Input id="listing-location" value={v.location} onChange={(e) => set('location', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="listing-website">Website (optional)</Label>
              <Input id="listing-website" type="url" value={v.website} onChange={(e) => set('website', e.target.value)} placeholder="https://" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="listing-contact">How to join or contact you (optional)</Label>
            <Input id="listing-contact" value={v.contactInfo} onChange={(e) => set('contactInfo', e.target.value)} maxLength={300} />
          </div>
        </>
      )}

      <fieldset className="space-y-3 rounded-2xl border border-slate-200 p-4">
        <legend className="px-1 text-sm font-semibold text-slate-900">Price for participants</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="listing-pricing" checked={v.isFree} onChange={() => set('isFree', true)} className="accent-mv-plum" />
            Free
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="listing-pricing" checked={!v.isFree} onChange={() => set('isFree', false)} className="accent-mv-plum" />
            Paid
          </label>
        </div>
        {!v.isFree && (
          <div className="max-w-xs space-y-1.5">
            <Label htmlFor="listing-price">Price (USD)</Label>
            <Input id="listing-price" inputMode="decimal" value={v.price} onChange={(e) => set('price', e.target.value)} placeholder="49.99" />
          </div>
        )}
        <p className="text-xs text-slate-500">
          {v.isFree
            ? `Posting a free ${noun} is free. An admin reviews it, and it is listed as soon as it is approved.`
            : `Posting a paid ${noun} has a listing fee. An admin reviews it first; once approved you pay the listing fee and it goes live.`}
          {kind === 'EVENT' && !v.isFree
            ? ' Ticket sales for paid events are not yet handled on MyVow: attendees will contact you to attend.'
            : ''}
        </p>
      </fieldset>

      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : promotionId ? 'Save and resubmit' : 'Submit for review'}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}
