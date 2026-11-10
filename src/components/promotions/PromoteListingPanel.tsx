'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { formatDate } from '@/lib/utils'
import { BoostOptions } from '@/components/promotions/BoostOptions'

type Promotion = {
  id: string
  entityType: 'EVENT' | 'PROGRAM' | 'PRODUCT' | 'BLOG_POST'
  status: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED' | 'PAID' | 'LIVE'
  adminNote: string | null
  moderationFlag: string | null
  createdAt: string
  details: { title?: string }
}


function statusVariant(status: Promotion['status']) {
  if (status === 'LIVE' || status === 'PAID') return 'success' as const
  if (status === 'APPROVED') return 'secondary' as const
  if (status === 'REJECTED') return 'destructive' as const
  if (status === 'CHANGES_REQUESTED') return 'warning' as const
  return 'outline' as const
}

/**
 * "Promote my event/program" -- the inquiry form plus the submitter's own
 * requests and their pay-to-go-live action, shared by the Events and
 * Programs hubs (and by all three role dashboards through them). One
 * PromotionRequest spine serves both entity types (see PromotionRequest in
 * schema.prisma); MyVow only promotes marriage/Christian/business listings,
 * enforced up front here and flagged by the moderation agent for the admin.
 */
export function PromoteListingPanel({ entityType }: { entityType: 'EVENT' | 'PROGRAM' }) {
  const [mine, setMine] = useState<Promotion[]>([])
  const [loading, setLoading] = useState(true)
  const [payingId, setPayingId] = useState<string | null>(null)
  const [payingPlacement, setPayingPlacement] = useState<string | null>(null)
  const [payError, setPayError] = useState<{ id: string; message: string } | null>(null)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [location, setLocation] = useState('')
  const [website, setWebsite] = useState('')
  const [contactInfo, setContactInfo] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/promotions?mine=1')
      const data = await res.json()
      setMine((data.promotions ?? []).filter((p: Promotion) => p.entityType === entityType))
    } finally {
      setLoading(false)
    }
  }, [entityType])

  useEffect(() => { load() }, [load])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const res = await fetch('/api/promotions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType,
          title,
          description,
          category: category || undefined,
          ...(entityType === 'EVENT'
            ? { startDate: startDate || undefined, endDate: endDate || undefined, location: location || undefined }
            : { website: website || undefined, contactInfo: contactInfo || undefined }),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'Could not submit your listing.')
        return
      }
      setSubmitted(true)
      setTitle(''); setDescription(''); setCategory('')
      setStartDate(''); setEndDate(''); setLocation('')
      setWebsite(''); setContactInfo('')
      load()
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  // Spec 6.4: pay for an admin-priced placement. A refusal is shown, not
  // swallowed -- a button that silently does nothing is worse than an error.
  async function pay(promotionId: string, placement: string) {
    setPayingId(promotionId)
    setPayingPlacement(placement)
    setPayError(null)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'promotion', promotionRequestId: promotionId, placement }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.url) {
        window.location.href = data.url
        return
      }
      setPayError({ id: promotionId, message: data.error ?? 'Checkout could not start. Please try again.' })
    } catch {
      setPayError({ id: promotionId, message: 'Checkout could not start. Please check your connection.' })
    } finally {
      setPayingId(null)
      setPayingPlacement(null)
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="p-6">
          <h3 className="font-semibold text-slate-900 mb-1">
            Promote {entityType === 'EVENT' ? 'your event' : 'your program'}
          </h3>
          <p className="text-sm text-slate-500 mb-4">
            MyVow&rsquo;s directory only promotes marriage/family, Christian ministry, or small-business
            listings relevant to our community. An admin reviews every submission before it goes live.
          </p>
          {submitted ? (
            <div className="text-center py-6">
              <p className="font-medium text-slate-900">Submitted for review.</p>
              <p className="text-sm text-slate-500 mt-1">
                We&rsquo;ll notify you once an admin approves it -- you&rsquo;ll then choose a fee tier and pay to go live.
              </p>
              <Button variant="outline" className="mt-4" onClick={() => setSubmitted(false)}>
                Submit another
              </Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {error && (
                <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="promo-title">Title</Label>
                <Input id="promo-title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="promo-description">Description</Label>
                <Textarea id="promo-description" value={description} onChange={(e) => setDescription(e.target.value)} required minLength={10} rows={5} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="promo-category">Category (optional)</Label>
                <Input id="promo-category" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={80} />
              </div>
              {entityType === 'EVENT' ? (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="promo-start">Start date</Label>
                      <Input id="promo-start" type="datetime-local" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="promo-end">End date</Label>
                      <Input id="promo-end" type="datetime-local" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="promo-location">Location</Label>
                    <Input id="promo-location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Venue or virtual link" />
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="promo-website">Website (optional)</Label>
                    <Input id="promo-website" type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="promo-contact">Contact info (optional)</Label>
                    <Input id="promo-contact" value={contactInfo} onChange={(e) => setContactInfo(e.target.value)} maxLength={300} />
                  </div>
                </>
              )}
              <Button type="submit" disabled={submitting || !title.trim() || description.trim().length < 10}>
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit for review'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <div>
        <h3 className="font-semibold text-slate-900 mb-3">My submissions</h3>
        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
          </div>
        ) : mine.length === 0 ? (
          <p className="text-sm text-slate-500">No submissions yet.</p>
        ) : (
          <div className="grid gap-3">
            {mine.map((p) => (
              <Card key={p.id}>
                <CardContent className="p-5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-medium text-slate-900">{p.details?.title ?? 'Untitled'}</p>
                    <Badge variant={statusVariant(p.status)}>{p.status.replace('_', ' ')}</Badge>
                  </div>
                  {p.moderationFlag && (
                    <p className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      <ShieldAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      {p.moderationFlag}
                    </p>
                  )}
                  {p.adminNote && (
                    <p className="text-xs text-slate-600">Admin note: {p.adminNote}</p>
                  )}
                  <p className="text-xs text-slate-500">{formatDate(p.createdAt)}</p>
                  {p.status === 'APPROVED' && (
                    <div className="space-y-1 pt-1">
                      <BoostOptions
                        entityType={entityType}
                        busyPlacement={payingId === p.id ? payingPlacement : null}
                        disabled={payingId !== null && payingId !== p.id}
                        onPick={(placement) => pay(p.id, placement)}
                      />
                      {payError?.id === p.id && (
                        <p role="alert" className="text-sm text-red-700">{payError.message}</p>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
