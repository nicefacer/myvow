'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { toast } from '@/components/ui/use-toast'

/** Refund a course purchase in full after an explicit confirmation. */
export function RefundButton({ saleId, transferred }: { saleId: string; transferred: boolean }) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  async function refund() {
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/course-sales/${saleId}/refund`, { method: 'POST', credentials: 'same-origin' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((body as { error?: string }).error ?? 'Refund failed')
      toast({ title: 'Refunded' })
      router.refresh()
    } catch (err) {
      toast({ title: 'Could not refund', description: (err as Error).message, variant: 'destructive' })
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="text-sm font-medium text-red-700 hover:underline">
        Refund
      </button>
    )
  }
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className="text-slate-600">{transferred ? 'Refund and reverse the coach payout?' : 'Refund in full?'}</span>
      <button type="button" disabled={busy} onClick={() => void refund()} className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-1 font-semibold text-white disabled:opacity-50">
        {busy && <Loader2 className="w-3 h-3 animate-spin" />} Yes
      </button>
      <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="text-slate-600">
        No
      </button>
    </span>
  )
}
