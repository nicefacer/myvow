'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Trash2 } from 'lucide-react'
import {
  editCommunityPost,
  deleteCommunityPost,
  editCommunityComment,
  deleteCommunityComment,
} from '@/app/actions/covenant-community'

/**
 * Wraps a post's or comment's content with an inline Edit/Delete toolbar.
 * `canEdit`/`canDelete` are computed by the caller (owner-only for edit;
 * owner OR a room manager/admin for delete, mirroring the server actions'
 * own authorization) -- this component never decides who may act, it only
 * renders the toolbar when told to and calls the matching action.
 *
 * When neither is true it renders `children` unchanged, so wrapping every
 * post/comment in this component is always safe.
 */
export function PostOwnerMenu({
  id,
  kind,
  initialContent,
  initialTitle = '',
  canEdit,
  canDelete,
  children,
}: {
  id: string
  kind: 'post' | 'comment'
  initialContent: string
  initialTitle?: string
  canEdit: boolean
  canDelete: boolean
  children: React.ReactNode
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [deleted, setDeleted] = useState(false)
  const [content, setContent] = useState(initialContent)
  const [title, setTitle] = useState(initialTitle)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  if (deleted) return <p className="text-sm italic text-mv-ink/65">Deleted.</p>
  if (!canEdit && !canDelete) return <>{children}</>

  function handleSave() {
    setError(null)
    startTransition(async () => {
      try {
        if (kind === 'post') {
          await editCommunityPost(id, { content, title: title.trim() || undefined })
        } else {
          await editCommunityComment(id, content)
        }
        setEditing(false)
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not save changes.')
      }
    })
  }

  function handleDelete() {
    if (typeof window !== 'undefined' && !window.confirm(`Delete this ${kind}? This cannot be undone.`)) return
    setError(null)
    startTransition(async () => {
      try {
        if (kind === 'post') await deleteCommunityPost(id)
        else await deleteCommunityComment(id)
        setDeleted(true)
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not delete.')
      }
    })
  }

  if (editing) {
    return (
      <div className="space-y-2">
        {kind === 'post' && (
          <input aria-label="Post title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title (optional)"
            className="w-full text-sm rounded-lg border border-mv-plum/10 px-3 py-1.5"
          />
        )}
        <textarea aria-label="Post body"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="w-full text-sm rounded-lg border border-mv-plum/10 px-3 py-2"
          rows={3}
        />
        {error && <p className="text-xs text-red-600">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={pending || !content.trim()}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-mv-plum text-mv-mist disabled:opacity-50"
          >
            {pending ? 'Saving...' : 'Save'}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false)
              setContent(initialContent)
              setTitle(initialTitle)
              setError(null)
            }}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg text-mv-ink/65 hover:text-mv-ink"
          >
            Cancel
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      {children}
      <div className="flex items-center gap-3 mt-1.5">
        {canEdit && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="flex items-center gap-1 text-[11px] font-semibold text-mv-ink/65 hover:text-mv-plum transition-colors"
          >
            <Pencil className="w-3 h-3" /> Edit
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            onClick={handleDelete}
            disabled={pending}
            className="flex items-center gap-1 text-[11px] font-semibold text-mv-ink/65 hover:text-red-600 transition-colors disabled:opacity-50"
          >
            <Trash2 className="w-3 h-3" /> Delete
          </button>
        )}
      </div>
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  )
}
