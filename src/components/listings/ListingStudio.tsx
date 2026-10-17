'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, Loader2, Pencil, Plus, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { formatCents } from '@/lib/listings/input'
import {
  EMPTY_LISTING,
  ListingForm,
  type ListingFormValues,
  type ListingKind,
} from '@/components/listings/ListingForm'

interface MyListingRow {
  id: string
  entityType: ListingKind
  status: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED' | 'PAID' | 'LIVE'
  adminNote: string | null
  moderationFlag: string | null
  createdAt: string
  listingFeeCents: number | null
  listingFeeCurrency: string | null
  entity: Record<string, any> | null
}

const STATUS_LABEL: Record<MyListingRow['status'], string> = {
  PENDING: 'Waiting for review',
  APPROVED: 'Approved - listing fee due',
  CHANGES_REQUESTED: 'Changes requested',
  REJECTED: 'Not approved',
  PAID: 'Paid',
  LIVE: 'Live',
}

function statusVariant(status: MyListingRow['status']) {
  if (status === 'LIVE' || status === 'PAID') return 'success' as const
  if (status === 'APPROVED' || status === 'CHANGES_REQUESTED') return 'warning' as const
  if (status === 'REJECTED') return 'destructive' as const
  return 'outline' as const
}

/** yyyy-MM-ddTHH:mm in the browser's zone, for datetime-local inputs. */
function toLocalInput(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function eventPriceCents(entity: Record<string, any>): number {
  try {
    const tiers = JSON.parse(entity.ticketTiers ?? '[]')
    const price = Number(tiers?.[0]?.price ?? 0)
    return Math.round(price * 100)
  } catch {
    return 0
  }
}

export function formValuesFor(row: MyListingRow): ListingFormValues {
  const e = row.entity ?? {}
  const priceCents = row.entityType === 'EVENT' ? eventPriceCents(e) : Number(e.priceCents ?? 0)
  return {
    ...EMPTY_LISTING,
    title: e.title ?? '',
    description: e.description ?? '',
    category: e.category ?? '',
    imageUrl: (row.entityType === 'EVENT' ? e.featuredImage : e.imageUrl) ?? '',
    isFree: Boolean(e.isFree),
    price: e.isFree ? '' : (priceCents / 100).toFixed(2),
    eventType: e.eventType ?? 'WORKSHOP',
    startDate: toLocalInput(e.startDate),
    endDate: toLocalInput(e.endDate),
    location: e.location ?? '',
    capacity: e.capacity ? String(e.capacity) : '',
    deliveryMode: e.deliveryMode ?? '',
    scheduleText: e.scheduleText ?? '',
    website: e.website ?? '',
    contactInfo: e.contactInfo ?? '',
  }
}

function priceLine(row: MyListingRow): string {
  const e = row.entity
  if (!e) return ''
  if (e.isFree) return 'Free'
  const cents = row.entityType === 'EVENT' ? eventPriceCents(e) : Number(e.priceCents ?? 0)
  return formatCents(cents, e.currency ?? 'USD')
}

/**
 * Create, view, edit and post program or event listings (Slice 25c). Shared by
 * the coach dashboard and every member dashboard's Programs/Events hub, so a
 * listing behaves the same wherever it is made.
 */
export function ListingStudio({ kind, title }: { kind: ListingKind; title?: string }) {
  const noun = kind === 'EVENT' ? 'event' : 'program'
  const [rows, setRows] = useState<MyListingRow[]>([])
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<{ type: 'list' } | { type: 'new' } | { type: 'edit'; row: MyListingRow }>({ type: 'list' })
  const [payingId, setPayingId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/promotions?mine=1&type=${kind}`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      setRows(Array.isArray(data.listings) ? data.listings : [])
    } catch {
      setError(`Could not load your ${noun}s.`)
    } finally {
      setLoading(false)
    }
  }, [kind, noun])

  useEffect(() => {
    void load()
  }, [load])

  async function payListingFee(id: string) {
    setPayingId(id)
    setError(null)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'listing', promotionRequestId: id }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.url) {
        window.location.href = data.url
        return
      }
      setError(data.error ?? 'Could not start the payment.')
    } catch {
      setError('Could not start the payment.')
    } finally {
      setPayingId(null)
    }
  }

  function saved(text: string) {
    setMode({ type: 'list' })
    setMessage(text)
    void load()
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{title ?? `My ${noun}s`}</h2>
          <p className="text-sm text-slate-500">
            Free {noun}s are free to post. Paid {noun}s pay a listing fee once approved. Every {noun} is reviewed before it
            appears on MyVow.
          </p>
        </div>
        {mode.type === 'list' && (
          <Button onClick={() => { setMessage(null); setMode({ type: 'new' }) }}>
            <Plus className="mr-1 h-4 w-4" /> Create {noun}
          </Button>
        )}
      </div>

      {message && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</p>}
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {mode.type === 'new' && (
        <Card>
          <CardContent className="p-6">
            <ListingForm
              kind={kind}
              onSaved={() => saved(`Your ${noun} was submitted for review. We will notify you when it is decided.`)}
              onCancel={() => setMode({ type: 'list' })}
            />
          </CardContent>
        </Card>
      )}

      {mode.type === 'edit' && (
        <Card>
          <CardContent className="p-6">
            <ListingForm
              kind={kind}
              promotionId={mode.row.id}
              initial={formValuesFor(mode.row)}
              onSaved={() => saved(`Your changes were saved and the ${noun} was resubmitted for review.`)}
              onCancel={() => setMode({ type: 'list' })}
            />
          </CardContent>
        </Card>
      )}

      {mode.type === 'list' &&
        (loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-plum-400" />
          </div>
        ) : rows.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-200 bg-white py-10 text-center text-sm text-slate-500">
            You have not posted any {noun}s yet.
          </p>
        ) : (
          <div className="grid gap-3">
            {rows.map((row) => {
              const e = row.entity ?? {}
              const editable = row.status === 'PENDING' || row.status === 'CHANGES_REQUESTED'
              const liveHref =
                row.status === 'LIVE' ? (row.entityType === 'EVENT' ? `/events/${e.slug}` : `/programs#${e.slug}`) : null
              return (
                <Card key={row.id}>
                  <CardContent className="space-y-2 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="font-medium text-slate-900">{e.title ?? 'Untitled'}</p>
                      <Badge variant={statusVariant(row.status)}>{STATUS_LABEL[row.status] ?? row.status}</Badge>
                    </div>
                    <p className="text-sm text-slate-500">
                      {priceLine(row)}
                      {e.startDate ? ` · ${new Date(e.startDate).toLocaleString()}` : ''}
                      {e.location ? ` · ${e.location}` : ''}
                    </p>
                    {row.moderationFlag && (
                      <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {row.moderationFlag}
                      </p>
                    )}
                    {row.adminNote && <p className="text-sm text-slate-700">Admin note: {row.adminNote}</p>}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {editable && (
                        <Button size="sm" variant="outline" onClick={() => { setMessage(null); setMode({ type: 'edit', row }) }}>
                          <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                        </Button>
                      )}
                      {row.status === 'APPROVED' && (
                        <Button size="sm" onClick={() => payListingFee(row.id)} disabled={payingId === row.id}>
                          {payingId === row.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Pay listing fee and go live'}
                        </Button>
                      )}
                      {liveHref && (
                        <Link
                          href={liveHref}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-plum-700 hover:text-plum-900"
                        >
                          View on MyVow <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        ))}
    </div>
  )
}
