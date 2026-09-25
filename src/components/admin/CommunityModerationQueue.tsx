'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, ShieldAlert, CheckCircle, XCircle } from 'lucide-react'
import { formatDate } from '@/lib/utils'

type QueueItem = {
  type: 'village_post' | 'village_comment' | 'group_post'
  id: string
  content: string
  author: string
  context: string
  moderationFlag: string | null
  createdAt: string
}

export function CommunityModerationQueue() {
  const [items, setItems] = useState<QueueItem[] | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/community-moderation')
    const data = await res.json()
    setItems(data.items ?? [])
  }, [])

  useEffect(() => { load() }, [load])

  async function decide(item: QueueItem, decision: 'APPROVE' | 'REJECT') {
    const key = `${item.type}:${item.id}`
    setBusyKey(key)
    try {
      await fetch(`/api/admin/community-moderation/${item.type}/${item.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      })
      setItems((prev) => (prev ?? []).filter((i) => !(i.type === item.type && i.id === item.id)))
    } finally {
      setBusyKey(null)
    }
  }

  if (items === null) {
    return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-plum-400" /></div>
  }
  if (items.length === 0) {
    return <p className="text-sm text-slate-500">Nothing pending review.</p>
  }

  return (
    <div className="grid gap-3">
      {items.map((item) => {
        const key = `${item.type}:${item.id}`
        return (
          <div key={key} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{item.context} · {item.author} · {formatDate(item.createdAt)}</span>
            </div>
            {item.moderationFlag && (
              <p className="flex items-start gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
                {item.moderationFlag}
              </p>
            )}
            <p className="text-sm text-slate-700 whitespace-pre-wrap">{item.content}</p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => decide(item, 'APPROVE')}
                disabled={busyKey === key}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <CheckCircle className="w-3.5 h-3.5" /> Approve
              </button>
              <button
                type="button"
                onClick={() => decide(item, 'REJECT')}
                disabled={busyKey === key}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
