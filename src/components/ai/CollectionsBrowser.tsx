'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  BookMarked,
  ChevronLeft,
  Library,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  SAVED_KINDS,
  savedKindLabel,
} from '@/lib/chatrestore/workspace'

/**
 * The library.
 *
 * Two views in one component, because they are one task: the shelf of
 * collections, and the inside of the one you opened. Splitting them into two
 * routes would mean a round trip to come back out of a collection, and the
 * thing a member does here most is look in several.
 *
 * Bodies are only fetched when a collection is opened -- the shelf endpoint
 * returns names and counts and decrypts nothing -- so browsing the library
 * does not pull every saved passage into memory.
 *
 * Plain ASCII only, like the rest of this repository.
 */

interface CollectionSummary {
  id: string
  name: string
  description: string | null
  itemCount: number
  createdAt: string
  updatedAt: string
}

interface SavedItem {
  id: string
  kind: string
  title: string
  body: string
  sourceConversationId: string | null
  createdAt: string
}

interface OpenCollection extends Omit<CollectionSummary, 'itemCount'> {
  items: SavedItem[]
}

const KIND_STYLE: Record<string, string> = {
  SCRIPTURE: 'bg-amber-500/15 text-amber-300',
  PRAYER: 'bg-violet-500/15 text-violet-300',
  GUIDANCE: 'bg-sky-500/15 text-sky-300',
  ASSIGNMENT: 'bg-emerald-500/15 text-emerald-300',
  NOTE: 'bg-white/10 text-[#b4b4b4]',
}

export function CollectionsBrowser({ initial }: { initial: CollectionSummary[] }) {
  const [collections, setCollections] = useState(initial)
  const [open, setOpen] = useState<OpenCollection | null>(null)
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)

  const [adding, setAdding] = useState(false)
  const [itemTitle, setItemTitle] = useState('')
  const [itemBody, setItemBody] = useState('')
  const [itemKind, setItemKind] = useState<string>('NOTE')

  const openCollection = useCallback(async (id: string) => {
    setError(null)
    setLoadingId(id)
    try {
      const res = await fetch(`/api/chatrestore/collections/${id}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'We could not open that collection.')
        return
      }
      setOpen(data.collection)
    } catch {
      setError('We could not reach the server.')
    } finally {
      setLoadingId(null)
    }
  }, [])

  const createCollection = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const res = await fetch('/api/chatrestore/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: description || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'We could not create that collection.')
        return
      }
      setCollections((prev) => [data.collection, ...prev])
      setName('')
      setDescription('')
      setCreating(false)
    } catch {
      setError('We could not reach the server.')
    } finally {
      setBusy(false)
    }
  }

  const deleteCollection = async (id: string) => {
    setError(null)
    const res = await fetch(`/api/chatrestore/collections/${id}`, { method: 'DELETE' })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      setError(data.error ?? 'We could not delete that collection.')
      return
    }
    setCollections((prev) => prev.filter((c) => c.id !== id))
    setOpen((current) => (current?.id === id ? null : current))
  }

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!open) return
    setError(null)
    setBusy(true)
    try {
      const res = await fetch(`/api/chatrestore/collections/${open.id}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: itemTitle, body: itemBody, kind: itemKind }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'We could not save that.')
        return
      }
      setOpen({ ...open, items: [data.item, ...open.items] })
      setCollections((prev) =>
        prev.map((c) => (c.id === open.id ? { ...c, itemCount: c.itemCount + 1 } : c))
      )
      setItemTitle('')
      setItemBody('')
      setAdding(false)
    } catch {
      setError('We could not reach the server.')
    } finally {
      setBusy(false)
    }
  }

  const deleteItem = async (itemId: string) => {
    if (!open) return
    setError(null)
    const res = await fetch(`/api/chatrestore/collections/${open.id}/items/${itemId}`, {
      method: 'DELETE',
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      setError(data.error ?? 'We could not remove that.')
      return
    }
    setOpen({ ...open, items: open.items.filter((i) => i.id !== itemId) })
    setCollections((prev) =>
      prev.map((c) => (c.id === open.id ? { ...c, itemCount: Math.max(0, c.itemCount - 1) } : c))
    )
  }

  // Escape closes whichever layer is on top, so the keyboard gets out of here
  // the same way it gets out of the chat's menus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (adding) setAdding(false)
      else if (creating) setCreating(false)
      else if (open) setOpen(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [adding, creating, open])

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {open ? (
        /* ------------------------------------------------ Inside one shelf */
        <div className="space-y-5">
          <div className="flex items-start gap-3">
            <button
              onClick={() => setOpen(null)}
              className="mt-0.5 rounded-lg p-1.5 text-[#b4b4b4] hover:bg-[#2f2f2f]"
              aria-label="Back to collections"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-lg font-semibold text-white">{open.name}</h2>
              {open.description && (
                <p className="mt-1 text-sm text-[#b4b4b4]">{open.description}</p>
              )}
            </div>
            <button
              onClick={() => setAdding(true)}
              className="shrink-0 rounded-lg bg-white px-3 py-2 text-sm font-medium text-[#171717] hover:bg-white/90"
            >
              <Plus className="mr-1 inline h-4 w-4" />
              Save something
            </button>
          </div>

          {adding && (
            <form
              onSubmit={addItem}
              className="space-y-3 rounded-2xl border border-white/10 bg-[#1f1f1f] p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-white">New item</h3>
                <button
                  type="button"
                  onClick={() => setAdding(false)}
                  className="rounded p-1 text-[#8f8f8f] hover:bg-[#2f2f2f]"
                  aria-label="Cancel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                <label htmlFor="item-kind" className="mb-1 block text-xs text-[#8f8f8f]">
                  What is it
                </label>
                <select
                  id="item-kind"
                  value={itemKind}
                  onChange={(e) => setItemKind(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#2f2f2f] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-mv-rose"
                >
                  {SAVED_KINDS.map((k) => (
                    <option key={k.value} value={k.value}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="item-title" className="mb-1 block text-xs text-[#8f8f8f]">
                  Title
                </label>
                <input
                  id="item-title"
                  value={itemTitle}
                  onChange={(e) => setItemTitle(e.target.value)}
                  maxLength={MAX_NAME_LENGTH}
                  required
                  placeholder="Proverbs 24:3"
                  className="w-full rounded-lg border border-white/10 bg-[#2f2f2f] px-3 py-2 text-sm text-white placeholder:text-[#8f8f8f] focus:outline-none focus:ring-1 focus:ring-mv-rose"
                />
              </div>

              <div>
                <label htmlFor="item-body" className="mb-1 block text-xs text-[#8f8f8f]">
                  The thing you want to keep
                </label>
                <textarea
                  id="item-body"
                  value={itemBody}
                  onChange={(e) => setItemBody(e.target.value)}
                  rows={5}
                  required
                  className="w-full resize-y rounded-lg border border-white/10 bg-[#2f2f2f] px-3 py-2 text-sm text-white placeholder:text-[#8f8f8f] focus:outline-none focus:ring-1 focus:ring-mv-rose"
                />
                <p className="mt-1.5 text-xs text-[#8f8f8f]">
                  Encrypted before it is stored, the same way your conversations are.
                </p>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-white py-2.5 text-sm font-medium text-[#171717] hover:bg-white/90 disabled:opacity-60"
              >
                {busy ? <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> : null}
                Save to {open.name}
              </button>
            </form>
          )}

          {open.items.length === 0 ? (
            <EmptyState
              icon={BookMarked}
              title="Nothing kept here yet"
              body="When the model gives you a passage, a prayer or an assignment worth keeping, save it here. It stays even if you close or delete the conversation it came from."
            />
          ) : (
            <ul className="space-y-3">
              {open.items.map((item) => (
                <li
                  key={item.id}
                  className="group rounded-2xl border border-white/10 bg-[#1f1f1f] p-4"
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
                        KIND_STYLE[item.kind] ?? KIND_STYLE.NOTE
                      }`}
                    >
                      {savedKindLabel(item.kind)}
                    </span>
                    <h3 className="min-w-0 flex-1 text-sm font-medium text-white">{item.title}</h3>
                    <button
                      onClick={() => deleteItem(item.id)}
                      aria-label={`Remove ${item.title}`}
                      className="shrink-0 rounded p-1 text-[#8f8f8f] opacity-0 transition hover:bg-[#2f2f2f] hover:text-red-400 focus:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  {item.body ? (
                    <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-[#b4b4b4]">
                      {item.body}
                    </p>
                  ) : (
                    <p className="mt-2.5 text-sm italic text-[#8f8f8f]">
                      This item could not be unsealed on this server.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        /* ------------------------------------------------------- The shelf */
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <p className="text-sm text-[#8f8f8f]">
              {collections.length === 0
                ? 'No collections yet'
                : `${collections.length} collection${collections.length === 1 ? '' : 's'}`}
            </p>
            <button
              onClick={() => setCreating(true)}
              className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-[#171717] hover:bg-white/90"
            >
              <Plus className="mr-1 inline h-4 w-4" />
              New collection
            </button>
          </div>

          {creating && (
            <form
              onSubmit={createCollection}
              className="space-y-3 rounded-2xl border border-white/10 bg-[#1f1f1f] p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-white">New collection</h3>
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="rounded p-1 text-[#8f8f8f] hover:bg-[#2f2f2f]"
                  aria-label="Cancel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div>
                <label htmlFor="collection-name" className="mb-1 block text-xs text-[#8f8f8f]">
                  Name
                </label>
                <input
                  id="collection-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={MAX_NAME_LENGTH}
                  required
                  placeholder="Verses for the hard days"
                  className="w-full rounded-lg border border-white/10 bg-[#2f2f2f] px-3 py-2 text-sm text-white placeholder:text-[#8f8f8f] focus:outline-none focus:ring-1 focus:ring-mv-rose"
                />
              </div>
              <div>
                <label
                  htmlFor="collection-description"
                  className="mb-1 block text-xs text-[#8f8f8f]"
                >
                  What it is for (optional)
                </label>
                <input
                  id="collection-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={MAX_DESCRIPTION_LENGTH}
                  className="w-full rounded-lg border border-white/10 bg-[#2f2f2f] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-mv-rose"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-white py-2.5 text-sm font-medium text-[#171717] hover:bg-white/90 disabled:opacity-60"
              >
                {busy ? <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> : null}
                Create collection
              </button>
            </form>
          )}

          {collections.length === 0 && !creating ? (
            <EmptyState
              icon={Library}
              title="Your library is empty"
              body="A conversation can be closed, locked or deleted, and anything useful in it goes too. A collection is the copy that stays: the passage that helped, the prayer, the assignment you were given."
            />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {collections.map((collection) => (
                <li key={collection.id} className="group relative">
                  <button
                    onClick={() => openCollection(collection.id)}
                    className="h-full w-full rounded-2xl border border-white/10 bg-[#1f1f1f] p-4 text-left transition hover:border-white/20 hover:bg-[#242424]"
                  >
                    <div className="flex items-start gap-2.5">
                      <Library className="mt-0.5 h-4 w-4 shrink-0 text-mv-rose" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate pr-7 text-sm font-medium text-white">
                          {collection.name}
                        </span>
                        <span className="mt-1 block text-xs text-[#8f8f8f]">
                          {collection.itemCount} item{collection.itemCount === 1 ? '' : 's'}
                        </span>
                      </span>
                      {loadingId === collection.id && (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#8f8f8f]" />
                      )}
                    </div>
                    {collection.description && (
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#b4b4b4]">
                        {collection.description}
                      </p>
                    )}
                  </button>
                  <button
                    onClick={() => deleteCollection(collection.id)}
                    aria-label={`Delete ${collection.name}`}
                    className="absolute right-2 top-2 rounded p-1.5 text-[#8f8f8f] opacity-0 transition hover:bg-[#2f2f2f] hover:text-red-400 focus:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/** The one empty state, so every surface says nothing-here the same way. */
export function EmptyState({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof Library
  title: string
  body: string
}) {
  return (
    <div className="rounded-2xl border border-dashed border-white/10 px-6 py-12 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5">
        <Icon className="h-6 w-6 text-mv-rose-ink" />
      </div>
      <h3 className="mb-2 text-sm font-medium text-white">{title}</h3>
      <p className="mx-auto max-w-md text-sm leading-relaxed text-[#8f8f8f]">{body}</p>
    </div>
  )
}
