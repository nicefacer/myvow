'use client'

import { useState, useTransition } from 'react'
import { Heart, Repeat2, Bookmark, Loader2 } from 'lucide-react'
import { toggleCommunityPostLike, toggleCommunityPostFollow, repostCommunityPost } from '@/app/actions/covenant-community'

/**
 * Like / repost / follow for one Village post. Optimistic on the client,
 * server actions do the real write (and re-score the post's
 * engagementScore) underneath.
 */
export function PostEngagementBar({
  postId,
  initialLiked,
  initialLikeCount,
  initialFollowing,
  initialRepostCount,
}: {
  postId: string
  initialLiked: boolean
  initialLikeCount: number
  initialFollowing: boolean
  initialRepostCount: number
}) {
  const [liked, setLiked] = useState(initialLiked)
  const [likeCount, setLikeCount] = useState(initialLikeCount)
  const [following, setFollowing] = useState(initialFollowing)
  const [repostCount, setRepostCount] = useState(initialRepostCount)
  const [showRepost, setShowRepost] = useState(false)
  const [repostComment, setRepostComment] = useState('')
  const [pending, startTransition] = useTransition()

  function onLike() {
    setLiked((v) => !v)
    setLikeCount((c) => c + (liked ? -1 : 1))
    startTransition(() => {
      toggleCommunityPostLike(postId).catch(() => {
        setLiked((v) => !v)
        setLikeCount((c) => c + (liked ? 1 : -1))
      })
    })
  }

  function onFollow() {
    setFollowing((v) => !v)
    startTransition(() => {
      toggleCommunityPostFollow(postId).catch(() => setFollowing((v) => !v))
    })
  }

  function onRepost() {
    setRepostCount((c) => c + 1)
    setShowRepost(false)
    const text = repostComment
    setRepostComment('')
    startTransition(() => {
      repostCommunityPost(postId, text).catch(() => setRepostCount((c) => c - 1))
    })
  }

  return (
    <div className="mt-3">
      <div className="flex items-center gap-4 text-xs font-medium text-mv-ink/65">
        <button
          type="button"
          onClick={onLike}
          disabled={pending}
          className={`flex items-center gap-1.5 transition-colors ${liked ? 'text-mv-rose-ink' : 'hover:text-mv-rose-ink'}`}
        >
          <Heart className={`w-4 h-4 ${liked ? 'fill-mv-rose' : ''}`} />
          {likeCount}
        </button>
        <button
          type="button"
          onClick={() => setShowRepost((v) => !v)}
          disabled={pending}
          className="flex items-center gap-1.5 hover:text-mv-leaf transition-colors"
        >
          <Repeat2 className="w-4 h-4" />
          {repostCount}
        </button>
        <button
          type="button"
          onClick={onFollow}
          disabled={pending}
          className={`flex items-center gap-1.5 ml-auto transition-colors ${following ? 'text-mv-plum' : 'hover:text-mv-plum'}`}
        >
          {pending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bookmark className={`w-4 h-4 ${following ? 'fill-mv-plum' : ''}`} />}
          {following ? 'Following' : 'Follow thread'}
        </button>
      </div>
      {showRepost && (
        <div className="mt-2 flex gap-2">
          <input aria-label="Repost note"
            value={repostComment}
            onChange={(e) => setRepostComment(e.target.value)}
            placeholder="Add a note (optional)…"
            className="flex-1 text-sm rounded-lg border border-mv-plum/10 px-3 py-1.5"
          />
          <button
            type="button"
            onClick={onRepost}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-mv-leaf/10 text-mv-leaf hover:bg-mv-leaf/20"
          >
            Repost
          </button>
        </div>
      )}
    </div>
  )
}
