'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatCents, parsePriceToCents } from '@/lib/listings/input'

type Kind = 'EVENT' | 'PROGRAM'
interface FeeRow {
  entityType: Kind
  priceCents: number
  currency: string
  isActive: boolean
}

/**
 * Admin: what it costs to list a PAID event or program (Slice 25c). Free
 * listings never pay. Until a type has an active fee, approved paid listings
 * of that type wait and the member is told payments are not available yet.
 */
export function ListingFeeSettings() {
  const [rows, setRows] = useState<Record<Kind, { price: string; isActive: boolean; saved?: FeeRow }>>({
    EVENT: { price: '', isActive: false },
    PROGRAM: { price: '', isActive: false },
  })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<Kind | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      try {
        const res = await fetch('/api/admin/listing-fees', { cache: 'no-store' })
        const data = await res.json().catch(() => ({}))
        const next = { ...rows }
        for (const fee of (data.fees ?? []) as FeeRow[]) {
          if (fee.entityType === 'EVENT' || fee.entityType === 'PROGRAM') {
            next[fee.entityType] = { price: (fee.priceCents / 100).toFixed(2), isActive: fee.isActive, saved: fee }
          }
        }
        setRows(next)
      } catch {
        setError('Could not load the listing fees.')
      } finally {
        setLoading(false)
      }
    })()
    // Load once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function save(kind: Kind) {
    setError(null)
    setMessage(null)
    const cents = parsePriceToCents(rows[kind].price || '0')
    if (cents === null) {
      setError('Enter the fee as a number, for example 25.00.')
      return
    }
    setBusy(kind)
    try {
      const res = await fetch('/api/admin/listing-fees', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType: kind, priceCents: cents, currency: 'USD', isActive: rows[kind].isActive }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'Could not save.')
        return
      }
      setRows((r) => ({ ...r, [kind]: { ...r[kind], saved: data.fee } }))
      setMessage(`${kind === 'EVENT' ? 'Event' : 'Program'} listing fee saved.`)
    } finally {
      setBusy(null)
    }
  }

  if (loading) return <Loader2 className="h-5 w-5 animate-spin text-plum-400" />

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p className="text-sm text-emerald-700">{message}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {(['EVENT', 'PROGRAM'] as const).map((kind) => (
          <div key={kind} className="space-y-3 rounded-xl border border-slate-200 p-4">
            <p className="font-medium text-slate-900">Paid {kind === 'EVENT' ? 'event' : 'program'} listing</p>
            <p className="text-xs text-slate-500">
              Currently:{' '}
              {rows[kind].saved?.isActive ? formatCents(rows[kind].saved!.priceCents, rows[kind].saved!.currency) : 'not available'}
            </p>
            <div className="space-y-1.5">
              <Label htmlFor={`fee-${kind}`}>Fee (USD)</Label>
              <Input aria-label="Listing fee amount"
                id={`fee-${kind}`}
                inputMode="decimal"
                value={rows[kind].price}
                onChange={(e) => setRows((r) => ({ ...r, [kind]: { ...r[kind], price: e.target.value } }))}
                placeholder="25.00"
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={rows[kind].isActive}
                onChange={(e) => setRows((r) => ({ ...r, [kind]: { ...r[kind], isActive: e.target.checked } }))}
                className="accent-mv-plum"
              />
              Accept payments for paid {kind === 'EVENT' ? 'event' : 'program'} listings
            </label>
            <Button size="sm" onClick={() => save(kind)} disabled={busy === kind}>
              {busy === kind ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
