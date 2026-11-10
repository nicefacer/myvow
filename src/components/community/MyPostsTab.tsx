'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Heart, Loader2, MessageSquare, Repeat2 } from 'lucide-react'

type MyPost = {
  id: string
  roomId: string
  roomName: string
  title: string | null
  snippet: string
  likeCount: number
  repostCount: number
  commentCount: number
  moderationStatus: string
  createdAt: string
}

/** Fetches GET /api/community/my-posts (T9): the caller's own posts across every room, with engagement counts. */
export function MyPostsTab({ communityBasePath = '/community' }: { communityBasePath?: string }) {
  const [posts, setPosts] = useState<MyPost[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function load(next?: string | null) {
    setLoading(true)
    setError(null)
    try {
      const qs = next ? `?cursor=${encodeURIComponent(next)}` : ''
      const res = await fetch(`/api/community/my-posts${qs}`)
      if (!res.ok) throw new Error('Could not load your posts.')
      const data = await res.json()
      setPosts((prev) => (next ? [...prev, ...data.posts] : data.posts))
      setCursor(data.nextCursor ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your posts.')
    } finally {
      setLoading(false)
      setLoaded(true)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="bg-white rounded-3xl p-6 shadow-sm border border-mv-plum/10">
      <h3 className="text-xl font-serif font-bold text-mv-plum mb-4">My Posts</h3>
      {!loaded && loading && <p className="text-sm text-mv-ink/65">Loading your posts...</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {loaded && posts.length === 0 && !error && (
        <p className="text-sm text-mv-ink/65 italic">You have not posted yet.</p>
      )}
      <div className="space-y-3">
        {posts.map((p) => (
          <Link
            key={p.id}
            href={`${communityBasePath}/${p.roomId}`}
            className="block rounded-xl border border-mv-plum/5 p-4 hover:border-mv-plum/20 transition-colors"
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-semibold text-mv-plum text-sm">{p.title || p.roomName}</span>
              <span className="text-xs text-mv-ink/65 shrink-0">{p.roomName}</span>
            </div>
            <p className="text-sm text-mv-ink/70 line-clamp-2 mb-2">{p.snippet}</p>
            <div className="flex items-center gap-4 text-xs text-mv-ink/65">
              <span className="flex items-center gap-1">
                <Heart className="w-3.5 h-3.5" /> {p.likeCount}
              </span>
              <span className="flex items-center gap-1">
                <Repeat2 className="w-3.5 h-3.5" /> {p.repostCount}
              </span>
              <span className="flex items-center gap-1">
                <MessageSquare className="w-3.5 h-3.5" /> {p.commentCount}
              </span>
              {p.moderationStatus !== 'APPROVED' && (
                <span className="ml-auto italic text-mv-ink/65">
                  {p.moderationStatus === 'PENDING' ? 'Pending review' : 'Removed'}
                </span>
              )}
            </div>
          </Link>
        ))}
      </div>
      {cursor && (
        <button
          type="button"
          onClick={() => load(cursor)}
          disabled={loading}
          className="mt-4 w-full text-xs font-semibold py-2 rounded-lg border border-mv-plum/10 text-mv-plum hover:bg-mv-mist-soft disabled:opacity-50 flex items-center justify-center gap-1.5"
        >
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Load more
        </button>
      )}
    </div>
  )
}
