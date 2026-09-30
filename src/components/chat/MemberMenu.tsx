'use client'

/**
 * Slice 15b: per-member 3-dot menu for a group. Message opens (get-or-create)
 * a 1:1 conversation, Block blocks the user, Remove (owner only) removes the
 * member from the group and its chat.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useState } from 'react'
import { MoreVertical } from 'lucide-react'

export type GroupMember = { userId: string; name: string; role: 'OWNER' | 'MEMBER'; isMe: boolean }

export function MemberMenu({
  groupId,
  member,
  canRemove,
  onMessage,
  onBlocked,
  onRemoved,
}: {
  groupId: string
  member: GroupMember
  /** True when the viewer owns the group. */
  canRemove: boolean
  onMessage: (conversationId: string, member: GroupMember) => void
  onBlocked?: (member: GroupMember) => void
  onRemoved?: (member: GroupMember) => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (member.isMe) return null

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      setOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  async function message() {
    const res = await fetch('/api/conversations/direct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: member.userId }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.conversationId) throw new Error(data?.error || 'Could not open that conversation.')
    onMessage(data.conversationId as string, member)
  }

  async function block() {
    const res = await fetch('/api/social/block', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: member.userId }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error(data?.error || 'Could not block that member.')
    }
    onBlocked?.(member)
  }

  async function remove() {
    const res = await fetch(`/api/groups/${groupId}/members/${member.userId}`, { method: 'DELETE' })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error(data?.error || 'Could not remove that member.')
    }
    onRemoved?.(member)
  }

  const itemClass = 'block w-full text-left px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50'

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`Actions for ${member.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
      >
        <MoreVertical className="w-4 h-4" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 min-w-[9rem] rounded-md border border-slate-200 bg-white py-1 shadow-md">
          <button type="button" role="menuitem" disabled={busy} className={itemClass} onClick={() => void run(message)}>
            Message
          </button>
          <button type="button" role="menuitem" disabled={busy} className={itemClass} onClick={() => void run(block)}>
            Block
          </button>
          {canRemove && (
            <button type="button" role="menuitem" disabled={busy} className={`${itemClass} text-red-600`} onClick={() => void run(remove)}>
              Remove
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="absolute right-0 top-full mt-1 text-xs text-red-600 whitespace-nowrap">{error}</p>}
    </div>
  )
}
