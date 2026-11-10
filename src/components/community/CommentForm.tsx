'use client'

import { useState } from 'react'
import { Lock } from 'lucide-react'
import { createCovenantCommunityComment } from '@/app/actions/covenant-community'

export function CommentForm({ postId }: { postId: string }) {
  const [content, setContent] = useState('')
  const [isAnonymous, setIsAnonymous] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit() {
    if (!content.trim()) return
    setSubmitting(true)
    try {
      await createCovenantCommunityComment(content, postId, isAnonymous)
      setContent('')
    } catch (error) {
      console.error(error)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="pt-2 border-t border-mv-plum/5 mt-4 flex items-center gap-2">
      <input aria-label="Reply"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        disabled={submitting}
        placeholder="Write a reply…"
        className="flex-1 text-sm rounded-lg border border-mv-plum/10 px-3 py-2 bg-white disabled:opacity-50"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            handleSubmit()
          }
        }}
      />
      <label className="flex items-center gap-1 text-xs text-mv-ink/65 cursor-pointer shrink-0">
        <input
          type="checkbox"
          checked={isAnonymous}
          onChange={(e) => setIsAnonymous(e.target.checked)}
          className="rounded border-mv-ink/20"
        />
        <Lock className="w-3 h-3" />
      </label>
      <button
        type="button"
        onClick={handleSubmit}
        disabled={submitting || !content.trim()}
        className="text-xs font-semibold px-3 py-2 rounded-lg bg-mv-plum text-mv-mist disabled:opacity-50 shrink-0"
      >
        Reply
      </button>
    </div>
  )
}
