'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * The boost placements an admin has priced for one content type (spec 6.4),
 * as buttons. Replaces the hardcoded "$25 Standard / $75 Featured" pair:
 * every price shown is a live BoostPricing row, so the button and the
 * checkout can never disagree. With nothing priced it says so, rather than
 * offering a button checkout would refuse.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

type Option = { placement: string; label: string; priceCents: number; durationDays: number }

function money(cents: number): string {
  return new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' }).format(cents / 100)
}

export function BoostOptions({
  entityType,
  busyPlacement,
  disabled,
  onPick,
}: {
  entityType: 'EVENT' | 'PROGRAM' | 'GROUP' | 'COACH_PROFILE'
  /** The placement whose checkout is starting, to show a spinner on it. */
  busyPlacement: string | null
  disabled?: boolean
  onPick: (placement: string) => void
}) {
  const [options, setOptions] = useState<Option[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(`/api/boost/pricing?entityType=${entityType}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (cancelled) return
        if (!res.ok) {
          setError(data?.error ?? 'Boost prices could not be loaded.')
          setOptions([])
          return
        }
        setOptions(Array.isArray(data?.options) ? data.options : [])
      })
      .catch(() => {
        if (!cancelled) {
          setError('Boost prices could not be loaded.')
          setOptions([])
        }
      })
    return () => {
      cancelled = true
    }
  }, [entityType])

  if (options === null) return <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label="Loading boost prices" />
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>
  if (options.length === 0) return <p className="text-sm text-slate-500">Boosting is not offered for this yet.</p>

  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <Button
          key={o.placement}
          size="sm"
          variant="outline"
          disabled={disabled || busyPlacement !== null}
          onClick={() => onPick(o.placement)}
        >
          {busyPlacement === o.placement ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            `${o.label} -- ${money(o.priceCents)} for ${o.durationDays} day${o.durationDays === 1 ? '' : 's'}`
          )}
        </Button>
      ))}
    </div>
  )
}
