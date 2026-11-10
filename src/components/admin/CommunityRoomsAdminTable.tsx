'use client'

import { useEffect, useState, useCallback } from 'react'
import { Loader2, Plus, ArrowUp, ArrowDown, EyeOff, Eye, UserPlus, Pencil } from 'lucide-react'
import { TableScroll } from '@/components/ui/table-scroll'

type Room = {
  id: string
  name: string
  description: string
  activeStatus: boolean
  position: number
  managerId: string | null
  manager: { id: string; firstName: string | null; lastName: string | null; email: string } | null
  _count: { posts: number }
}

function managerLabel(manager: Room['manager']) {
  if (!manager) return 'Unassigned'
  const name = [manager.firstName, manager.lastName].filter(Boolean).join(' ')
  return name || manager.email
}

/**
 * Admin console for the community forum's rooms (Slice 13 / Task 11).
 * Consumes the T5 admin room API only -- create, rename, reorder,
 * activate/deactivate (hide), and assign-manager all round-trip through
 * GET/POST /api/admin/community-rooms and PATCH /api/admin/community-rooms/[roomId].
 */
export function CommunityRoomsAdminTable() {
  const [rooms, setRooms] = useState<Room[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [assigningId, setAssigningId] = useState<string | null>(null)
  const [managerIdValue, setManagerIdValue] = useState('')
  const [newName, setNewName] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/community-rooms')
    const data = await res.json()
    setRooms(data.rooms ?? [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function patchRoom(roomId: string, patch: Record<string, unknown>) {
    setBusyId(roomId)
    setError(null)
    try {
      const res = await fetch(`/api/admin/community-rooms/${roomId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error ?? 'Update failed')
        return
      }
      await load()
    } finally {
      setBusyId(null)
    }
  }

  async function createRoom() {
    if (!newName.trim() || !newDescription.trim()) return
    setCreating(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/community-rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim(), description: newDescription.trim() }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error ?? 'Create failed')
        return
      }
      setNewName('')
      setNewDescription('')
      await load()
    } finally {
      setCreating(false)
    }
  }

  function startRename(room: Room) {
    setRenamingId(room.id)
    setRenameValue(room.name)
  }

  async function submitRename(roomId: string) {
    const name = renameValue.trim()
    setRenamingId(null)
    if (!name) return
    await patchRoom(roomId, { name })
  }

  function startAssign(room: Room) {
    setAssigningId(room.id)
    setManagerIdValue(room.managerId ?? '')
  }

  async function submitAssign(roomId: string) {
    const managerId = managerIdValue.trim()
    setAssigningId(null)
    await patchRoom(roomId, { managerId: managerId || null })
  }

  async function move(room: Room, direction: -1 | 1) {
    if (!rooms) return
    const sorted = [...rooms].sort((a, b) => a.position - b.position)
    const idx = sorted.findIndex((r) => r.id === room.id)
    const swapWith = sorted[idx + direction]
    if (!swapWith) return
    await Promise.all([
      patchRoom(room.id, { position: swapWith.position }),
      patchRoom(swapWith.id, { position: room.position }),
    ])
  }

  if (rooms === null) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="w-6 h-6 animate-spin text-plum-400" />
      </div>
    )
  }

  const sorted = [...rooms].sort((a, b) => a.position - b.position)

  return (
    <div className="space-y-6">
      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <h2 className="text-sm font-semibold text-slate-700">Create a room</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            aria-label="New room name"
            placeholder="Room name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            aria-label="New room description"
            placeholder="Description"
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={createRoom}
          disabled={creating || !newName.trim() || !newDescription.trim()}
          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-plum-50 text-mv-plum hover:bg-plum-100 disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" /> Create room
        </button>
      </div>

      {sorted.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No rooms yet.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <TableScroll label="Table"><table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Manager</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Posts</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sorted.map((room, idx) => {
                const busy = busyId === room.id
                return (
                  <tr key={room.id}>
                    <td className="px-4 py-3 align-top">
                      {renamingId === room.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            aria-label={`Rename ${room.name}`}
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => submitRename(room.id)}
                            className="text-xs font-semibold text-mv-plum hover:underline"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <span className="font-semibold text-mv-plum">{room.name}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-slate-700">
                      {assigningId === room.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            aria-label={`Manager user id for ${room.name}`}
                            placeholder="User ID"
                            value={managerIdValue}
                            onChange={(e) => setManagerIdValue(e.target.value)}
                            className="rounded-lg border border-slate-300 px-2 py-1 text-sm w-32"
                          />
                          <button
                            type="button"
                            onClick={() => submitAssign(room.id)}
                            className="text-xs font-semibold text-mv-plum hover:underline"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        managerLabel(room.manager)
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span className={room.activeStatus ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                        {room.activeStatus ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top text-slate-700">{room._count.posts}</td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          title="Rename"
                          onClick={() => startRename(room)}
                          disabled={busy}
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                        >
                          <Pencil className="w-3.5 h-3.5" /> Rename
                        </button>
                        <button
                          type="button"
                          title="Assign manager"
                          onClick={() => startAssign(room)}
                          disabled={busy}
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                        >
                          <UserPlus className="w-3.5 h-3.5" /> Assign manager
                        </button>
                        <button
                          type="button"
                          title="Move up"
                          onClick={() => move(room, -1)}
                          disabled={busy || idx === 0}
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Move down"
                          onClick={() => move(room, 1)}
                          disabled={busy || idx === sorted.length - 1}
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {room.activeStatus ? (
                          <button
                            type="button"
                            title="Deactivate and hide"
                            onClick={() => patchRoom(room.id, { activeStatus: false })}
                            disabled={busy}
                            className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                          >
                            <EyeOff className="w-3.5 h-3.5" /> Hide
                          </button>
                        ) : (
                          <button
                            type="button"
                            title="Activate"
                            onClick={() => patchRoom(room.id, { activeStatus: true })}
                            disabled={busy}
                            className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            <Eye className="w-3.5 h-3.5" /> Activate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table></TableScroll>
        </div>
      )}
    </div>
  )
}
