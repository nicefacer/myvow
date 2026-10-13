'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/**
 * The buttons that move a coach-product order (Slice 22c): the coach's Start
 * and Mark delivered, the buyer's Accept and Send back. The server decides
 * whether a move is legal; this only offers the ones that could be, and shows
 * the server's refusal in a role="alert" region rather than swallowing it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export type OrderAction = 'start' | 'deliver' | 'accept' | 'send_back'

const LABEL: Record<OrderAction, string> = {
  start: 'Start work',
  deliver: 'Mark delivered',
  accept: 'Accept delivery',
  send_back: 'Send back for changes',
}

export function OrderActions({ orderId, actions }: { orderId: string; actions: OrderAction[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState<OrderAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  if (actions.length === 0) return null

  async function act(action: OrderAction) {
    if (busy) return
    setBusy(action)
    setError(null)
    try {
      const res = await fetch(`/api/coach/product-orders/${encodeURIComponent(orderId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ?? 'That did not go through. Please try again.')
        return
      }
      startTransition(() => router.refresh())
    } catch {
      setError('That did not go through. Please check your connection and try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        {actions.map((action, i) => (
          <button
            key={action}
            type="button"
            onClick={() => act(action)}
            disabled={busy !== null}
            className={
              i === 0
                ? 'rounded-lg bg-mv-plum px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50'
                : 'rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 disabled:opacity-50'
            }
          >
            {busy === action ? 'Saving' : LABEL[action]}
          </button>
        ))}
      </div>
      <div role="alert" className="text-sm text-red-700 empty:hidden">
        {error}
      </div>
    </div>
  )
}
