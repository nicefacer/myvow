'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Lock, CheckCircle2 } from 'lucide-react'
import { createCovenantCommunityPost } from '@/app/actions/covenant-community'
import { PostMediaAttach, type AttachedMedia } from '@/components/community/PostMediaAttach'

export function GeneralAnonymousPostForm({ roomId }: { roomId: string }) {
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [media, setMedia] = useState<AttachedMedia[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [isAnonymous, setIsAnonymous] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit() {
    if (!content.trim()) return
    setIsSubmitting(true)
    setError(null)
    try {
      await createCovenantCommunityPost({
        roomId,
        content,
        title: title.trim() || undefined,
        isAnonymous,
        mediaIds: media.map((m) => m.id),
      })
      setIsSuccess(true)
      setTitle('')
      setContent('')
      setMedia([])
      setTimeout(() => setIsSuccess(false), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post. Please try again.')
      console.error(err)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="bg-mv-mist-soft rounded-2xl p-4 border border-mv-mist mb-8 transition-all">
      {isSuccess ? (
        <div className="flex flex-col items-center justify-center py-6 animate-in fade-in zoom-in duration-300 text-mv-plum">
          <CheckCircle2 className="w-10 h-10 mb-2 text-mv-rose-ink" />
          <p className="font-bold">Your post has been shared safely.</p>
        </div>
      ) : (
        <>
          <input aria-label="Post title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={isSubmitting}
            placeholder="Title (optional)"
            className="w-full bg-transparent border-none focus:ring-0 p-0 text-mv-ink font-semibold placeholder:text-mv-ink/40 disabled:opacity-50 mb-2"
          />
          <textarea aria-label="Post body"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            disabled={isSubmitting}
            placeholder="Share an encouragement, a struggle, or ask a question. This is a safe space."
            className="w-full bg-transparent border-none focus:ring-0 p-0 text-mv-ink resize-none placeholder:text-mv-ink/40 disabled:opacity-50"
            rows={3}
          />
          <div className="mt-3">
            <PostMediaAttach roomId={roomId} media={media} onChange={setMedia} />
          </div>
          {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
          <div className="flex justify-between items-center mt-4 pt-4 border-t border-mv-plum/5">
            <label className="flex items-center gap-2 cursor-pointer text-xs text-mv-ink/70">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="rounded border-mv-ink/20 text-mv-plum focus:ring-mv-plum"
              />
              <span className="flex items-center gap-1">
                <Lock className="w-3 h-3" /> Post Anonymously
              </span>
            </label>
            <Button
              onClick={handleSubmit}
              disabled={isSubmitting || !content.trim()}
              className="bg-mv-plum hover:bg-mv-plum-soft text-mv-mist"
            >
              {isSubmitting ? 'Posting...' : 'Post to Room'}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
