'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'

export function BroadcastForm() {
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [link, setLink] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<number | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, message, link: link.trim() || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'Broadcast failed')
        return
      }
      setResult(data.recipientCount)
      setTitle('')
      setMessage('')
      setLink('')
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-4 rounded-lg border bg-white p-5">
      <div>
        <label htmlFor="bc-title" className="block text-sm font-medium mb-1">Title</label>
        <input
          id="bc-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={120}
          required
          className="w-full rounded border px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label htmlFor="bc-message" className="block text-sm font-medium mb-1">Message</label>
        <textarea
          id="bc-message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={1000}
          rows={5}
          required
          className="w-full rounded border px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label htmlFor="bc-link" className="block text-sm font-medium mb-1">Link (optional)</label>
        <input
          id="bc-link"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          maxLength={500}
          placeholder="/dashboard or https://..."
          className="w-full rounded border px-3 py-2 text-sm"
        />
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {result !== null && (
        <p role="status" className="text-sm text-green-700">
          Sent to {result} {result === 1 ? 'member' : 'members'}.
        </p>
      )}
      <button
        type="submit"
        disabled={sending || !title.trim() || !message.trim()}
        className="inline-flex items-center gap-2 rounded bg-mv-plum px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {sending && <Loader2 className="h-4 w-4 animate-spin" />}
        {sending ? 'Sending...' : 'Send broadcast'}
      </button>
    </form>
  )
}
