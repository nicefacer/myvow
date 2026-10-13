'use client'

/**
 * The coach's listing tool: see what is on the public directory, create her
 * own, and watch it through review.
 *
 * Replaces the AICreator stub that stood here. That stub simulated a model
 * with setTimeout and then toasted "has been sent to admin for approval" when
 * nothing had been sent anywhere -- which is not an unfinished feature but a
 * false statement to the coach, and the reason these pages were the priority.
 *
 * One component for programs and events. The two differ only in their form
 * fields and their public page, and keeping them together is what stops the
 * review-status vocabulary drifting apart between them.
 */

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react'

const API = '/api/coach/listings'

export type Kind = 'PROGRAM' | 'EVENT'

export interface ListingRow {
  id: string
  kind: Kind
  title: string
  slug: string
  description: string
  category: string | null
  status: string
  isFree: boolean
  priceLabel: string | null
  promotionStatus: string | null
  promotionRequestId: string | null
  adminNote: string | null
  moderationFlag: string | null
  feeDue: boolean
  boostedUntil: string | null
  createdAt: string
  publicHref: string | null
  startDate: string | null
}

export interface FeeTier {
  tier: string
  amount: number
  boostDays: number
  label: string
}

export interface DirectoryItem {
  title: string
  description: string
  href: string
  meta?: string | null
}

const EVENT_TYPES = [
  'WORKSHOP',
  'SEMINAR',
  'CONFERENCE',
  'RETREAT',
  'WEBINAR',
  'COMMUNITY_EVENT',
] as const

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-plum-500'

/**
 * How a listing's state reads to the coach.
 *
 * The underlying state is two fields -- the entity's own status and the review
 * request's -- and showing both raw would make the coach reconcile them. This
 * reduces the pair to the one sentence she needs.
 */
function stateOf(row: ListingRow): { label: string; tone: string; detail: string } {
  if (row.publicHref && row.status === 'PUBLISHED') {
    return { label: 'Live', tone: 'bg-emerald-50 text-emerald-700', detail: 'On the public page.' }
  }
  switch (row.promotionStatus) {
    case 'PENDING':
      return {
        label: 'In review',
        tone: 'bg-amber-50 text-amber-700',
        detail: 'An admin is looking at it. Nothing to pay yet.',
      }
    case 'CHANGES_REQUESTED':
      return {
        label: 'Changes asked',
        tone: 'bg-orange-50 text-orange-700',
        detail: row.adminNote ?? 'A reviewer asked for edits.',
      }
    case 'REJECTED':
      return {
        label: 'Not accepted',
        tone: 'bg-red-50 text-red-700',
        detail: row.adminNote ?? 'This was not accepted for the directory. Nothing was charged.',
      }
    case 'APPROVED':
      return row.feeDue
        ? {
            label: 'Approved, fee due',
            tone: 'bg-plum-100 text-plum-800',
            detail: 'Approved. Choose a listing option below to publish it.',
          }
        : {
            label: 'Approved',
            tone: 'bg-emerald-50 text-emerald-700',
            detail: 'Approved and publishing.',
          }
    case 'PAID':
    case 'LIVE':
      return { label: 'Live', tone: 'bg-emerald-50 text-emerald-700', detail: 'Published.' }
    default:
      return {
        label: row.status,
        tone: 'bg-slate-100 text-slate-600',
        detail: 'Not submitted for review yet.',
      }
  }
}

export function ListingManager({
  kind,
  feeTiers,
  directory,
  directoryHref,
  directoryLabel,
}: {
  kind: Kind
  feeTiers: FeeTier[]
  /** What is already on the public page, so the coach can see the bar. */
  directory: DirectoryItem[]
  directoryHref: string
  directoryLabel: string
}) {
  const noun = kind === 'EVENT' ? 'event' : 'program'
  const [rows, setRows] = useState<ListingRow[]>([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [payingFor, setPayingFor] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}?kind=${kind}`)
      if (!res.ok) throw new Error('Could not load your listings.')
      const data = await res.json()
      setRows(data.listings ?? [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your listings.')
    } finally {
      setLoading(false)
    }
  }, [kind])

  useEffect(() => {
    void load()
  }, [load])

  async function submit(form: HTMLFormElement) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const data = new FormData(form)
      const isFree = data.get('pricing') === 'free'
      const body =
        kind === 'PROGRAM'
          ? {
              kind,
              title: String(data.get('title') ?? ''),
              description: String(data.get('description') ?? ''),
              category: String(data.get('category') ?? '') || null,
              contactInfo: String(data.get('contactInfo') ?? '') || null,
              website: String(data.get('website') ?? '') || null,
              isFree,
              // Major units in the form, minor units on the wire. Rounded
              // here so a typed "19.999" cannot become a fractional cent.
              priceCents: isFree
                ? 0
                : Math.round(Number(data.get('price') ?? 0) * 100),
              currency: 'USD',
            }
          : {
              kind,
              title: String(data.get('title') ?? ''),
              description: String(data.get('description') ?? ''),
              category: String(data.get('category') ?? ''),
              eventType: String(data.get('eventType') ?? 'WORKSHOP'),
              startDate: String(data.get('startDate') ?? ''),
              endDate: String(data.get('endDate') ?? ''),
              location: String(data.get('location') ?? '') || null,
              capacity: data.get('capacity') ? Number(data.get('capacity')) : null,
              isFree,
              ticketTiers: isFree ? null : String(data.get('ticketTiers') ?? '') || null,
            }

      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(result?.error ?? 'Could not submit.')

      setNotice(
        isFree
          ? `Your ${noun} is with the reviewers. It is free, so there is nothing to pay -- it goes live as soon as it is approved.`
          : `Your ${noun} is with the reviewers. Nothing is charged yet: if it is approved you choose a listing option then.`
      )
      setOpen(false)
      form.reset()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit.')
    } finally {
      setBusy(false)
    }
  }

  async function payFee(row: ListingRow, tier: string) {
    if (!row.promotionRequestId) return
    setPayingFor(row.id)
    setError(null)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'promotion',
          promotionRequestId: row.promotionRequestId,
          feeTier: tier,
        }),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok || !result?.url) throw new Error(result?.error ?? 'Could not start checkout.')
      window.location.href = result.url
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start checkout.')
      setPayingFor(null)
    }
  }

  return (
    <div className="space-y-8">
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

      {/* The coach's own listings ------------------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-lg text-mv-plum">My {noun}s</h2>
            <p className="mt-1 text-sm text-slate-500">
              Submitting is free for a free {noun} and paid for a paid one. Nothing is charged
              until a reviewer has approved it.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen((v) => !v)
              setNotice(null)
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-plum-700"
          >
            {open ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {open ? 'Close' : `New ${noun}`}
          </button>
        </div>

        {open && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit(e.currentTarget)
            }}
            className="mb-6 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5"
          >
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Title</span>
              <input name="title" required maxLength={160} className={FIELD} />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Description</span>
              <textarea name="description" required rows={5} maxLength={5000} className={FIELD} />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600">
                  Category{kind === 'EVENT' ? '' : ' (optional)'}
                </span>
                <input
                  name="category"
                  required={kind === 'EVENT'}
                  maxLength={120}
                  className={FIELD}
                />
              </label>

              {kind === 'EVENT' ? (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600">Kind of event</span>
                  <select name="eventType" className={FIELD} defaultValue="WORKSHOP">
                    {EVENT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type.charAt(0) + type.slice(1).toLowerCase().replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-600">
                    How to reach you (optional)
                  </span>
                  <input name="contactInfo" maxLength={300} className={FIELD} />
                </label>
              )}
            </div>

            {kind === 'EVENT' ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-600">Starts</span>
                    <input type="datetime-local" name="startDate" required className={FIELD} />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-600">Ends</span>
                    <input type="datetime-local" name="endDate" required className={FIELD} />
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-600">
                      Where (optional, or a link for online)
                    </span>
                    <input name="location" maxLength={300} className={FIELD} />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-600">
                      How many people (optional)
                    </span>
                    <input type="number" name="capacity" min={1} className={FIELD} />
                  </label>
                </div>
              </>
            ) : (
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600">Website (optional)</span>
                <input type="url" name="website" maxLength={500} className={FIELD} />
              </label>
            )}

            <fieldset className="rounded-xl border border-slate-200 bg-white p-4">
              <legend className="px-1 text-xs font-semibold text-slate-600">
                Is this {noun} free or paid?
              </legend>
              <label className="flex items-start gap-2 py-1.5">
                <input type="radio" name="pricing" value="free" defaultChecked className="mt-1" />
                <span className="text-sm text-slate-700">
                  <strong>Free</strong> &mdash; free to list. It goes live as soon as it is
                  approved.
                </span>
              </label>
              <label className="flex items-start gap-2 py-1.5">
                <input type="radio" name="pricing" value="paid" className="mt-1" />
                <span className="text-sm text-slate-700">
                  <strong>Paid</strong> &mdash; a listing fee applies, and you only pay it if it
                  is approved.
                </span>
              </label>

              {kind === 'PROGRAM' ? (
                <label className="mt-3 block space-y-1">
                  <span className="text-xs font-semibold text-slate-600">
                    Price, if it is paid
                  </span>
                  <input
                    type="number"
                    name="price"
                    min={0}
                    step="0.01"
                    placeholder="0.00"
                    className={`${FIELD} max-w-[12rem]`}
                  />
                </label>
              ) : (
                <label className="mt-3 block space-y-1">
                  <span className="text-xs font-semibold text-slate-600">
                    Ticket tiers, if it is paid
                  </span>
                  <input
                    name="ticketTiers"
                    maxLength={2000}
                    placeholder="General 25, Couple 40"
                    className={FIELD}
                  />
                </label>
              )}
            </fieldset>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />}
              Submit for review
            </button>
          </form>
        )}

        {loading ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading
          </p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            You have not created a {noun} yet.
          </p>
        ) : (
          <ul className="space-y-3">
            {rows.map((row) => {
              const state = stateOf(row)
              return (
                <li key={row.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{row.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {row.isFree ? 'Free' : (row.priceLabel ?? 'Paid')}
                        {row.category ? ` · ${row.category}` : ''}
                        {row.startDate
                          ? ` · ${new Date(row.startDate).toLocaleDateString()}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${state.tone}`}>
                        {state.label}
                      </span>
                      {row.publicHref && (
                        <Link
                          href={row.publicHref}
                          className="inline-flex items-center gap-1 text-xs font-medium text-plum-700 hover:text-plum-900"
                        >
                          View <ExternalLink className="h-3 w-3" />
                        </Link>
                      )}
                    </div>
                  </div>

                  <p className="mt-2 text-xs text-slate-500">{state.detail}</p>

                  {row.moderationFlag && (
                    <p className="mt-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {row.moderationFlag}
                    </p>
                  )}

                  {row.feeDue && (
                    <div className="mt-3 rounded-lg border border-plum-200 bg-plum-50 p-3">
                      <p className="mb-2 text-xs font-semibold text-plum-900">
                        Choose how to list it
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {feeTiers.map((tier) => (
                          <button
                            key={tier.tier}
                            type="button"
                            disabled={payingFor === row.id}
                            onClick={() => void payFee(row, tier.tier)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-plum-300 bg-white px-3 py-1.5 text-xs font-medium text-plum-800 hover:bg-plum-100 disabled:opacity-60"
                          >
                            {payingFor === row.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : null}
                            {tier.label} &mdash; ${tier.amount}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* What is already on the public page --------------------------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-lg text-mv-plum">
              What is on {directoryLabel} now
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              The {noun}s members see today. Yours appears here once it is approved.
            </p>
          </div>
          <Link
            href={directoryHref}
            className="inline-flex items-center gap-1 text-sm font-medium text-plum-700 hover:text-plum-900"
          >
            Open {directoryLabel} <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>

        {directory.length === 0 ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
            <Clock className="h-4 w-4" /> Nothing is listed yet. Yours could be the first.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {directory.map((item) => (
              <li key={item.href + item.title} className="py-3.5">
                <Link href={item.href} className="font-medium text-slate-900 hover:text-mv-plum">
                  {item.title}
                </Link>
                {item.meta && <p className="mt-0.5 text-xs text-slate-500">{item.meta}</p>}
                <p className="mt-1 line-clamp-2 text-sm text-slate-500">{item.description}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
