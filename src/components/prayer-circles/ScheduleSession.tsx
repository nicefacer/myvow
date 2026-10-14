'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/** Leader-only: schedule a live prayer session (date + time, local zone). */
export function ScheduleSession({ circleId, onScheduled }: { circleId: string; onScheduled: () => void }) {
  const [when, setWhen] = useState('')
  const [recordRequested, setRecordRequested] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const date = new Date(when)
    if (!when || Number.isNaN(date.getTime())) {
      setError('Pick a date and time.')
      return
    }
    if (date.getTime() < Date.now()) {
      setError('Pick a time in the future.')
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`/api/prayer-circles/${circleId}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduledAt: date.toISOString(), recordRequested }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data?.error ?? 'Could not schedule the session.')
        return
      }
      setWhen('')
      onScheduled()
    } catch {
      setError('Could not schedule the session.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label htmlFor="session-when" className="text-sm font-medium text-slate-700">
        Schedule a live session
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="session-when"
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          className="w-auto"
        />
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Schedule'}
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <input
          id="record-session"
          type="checkbox"
          checked={recordRequested}
          onChange={(e) => setRecordRequested(e.target.checked)}
          className="h-4 w-4 rounded border-input"
        />
        <label htmlFor="record-session" className="text-sm text-slate-700">
          Record this session
        </label>
      </div>
      <p className="text-xs text-slate-500">Members can watch the recording for 7 days.</p>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </form>
  )
}
