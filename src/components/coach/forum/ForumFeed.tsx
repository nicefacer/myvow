'use client'

import { useEffect, useRef, useState } from 'react'
import { Heart, MessageCircle, Repeat2, Pin, Search, Send, Trash2, Check, Loader2 } from 'lucide-react'
import * as api from './forum-api'
import { authorName, type ForumPost, type ForumCategory } from './forum-api'

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

export function ForumFeed({
  forumId,
  role,
  categories,
}: {
  forumId: string
  role: 'OWNER' | 'MEMBER'
  categories: ForumCategory[]
}) {
  const [posts, setPosts] = useState<ForumPost[]>([])
  const [loading, setLoading] = useState(true)
  const [activeCategory, setActiveCategory] = useState<string | ''>('')
  const [error, setError] = useState<string | null>(null)

  // Composer
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [composerCategory, setComposerCategory] = useState<string>('')
  const [posting, setPosting] = useState(false)

  // Search
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<{ id: string; title: string }[]>([])
  const [searching, setSearching] = useState(false)

  async function load(categoryId?: string) {
    setLoading(true)
    try {
      const { posts } = await api.fetchFeed(forumId, categoryId || undefined)
      setPosts(posts)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load posts.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load(activeCategory || undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCategory])

  // Debounced autocomplete.
  useEffect(() => {
    if (query.trim().length < 2) {
      setSuggestions([])
      return
    }
    const t = setTimeout(async () => {
      try {
        const { suggestions } = await api.autocompleteForum(forumId, query)
        setSuggestions(suggestions)
      } catch {
        setSuggestions([])
      }
    }, 200)
    return () => clearTimeout(t)
  }, [query, forumId])

  async function runSearch(q: string) {
    if (!q.trim()) {
      setSearching(false)
      load(activeCategory || undefined)
      return
    }
    setSearching(true)
    setSuggestions([])
    setLoading(true)
    try {
      const { results } = await api.searchForum(forumId, q)
      setPosts(results)
    } finally {
      setLoading(false)
    }
  }

  async function submitPost() {
    if (!title.trim() || !content.trim()) return
    setPosting(true)
    setError(null)
    try {
      await api.createPost(forumId, { title, content, categoryId: composerCategory || null })
      setTitle('')
      setContent('')
      setComposerCategory('')
      await load(activeCategory || undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not post.')
    } finally {
      setPosting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input aria-label="Search discussions"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && runSearch(query)}
          placeholder="Search discussions..."
          className="w-full pl-9 pr-24 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none"
        />
        <button
          onClick={() => runSearch(query)}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-plum-700 hover:text-plum-900 px-2 py-1"
        >
          Search
        </button>
        {suggestions.length > 0 && (
          <ul className="absolute z-10 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
            {suggestions.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() => {
                    setQuery(s.title)
                    runSearch(s.title)
                  }}
                  className="w-full text-left px-4 py-2 text-sm hover:bg-slate-50"
                >
                  {s.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Category filter */}
      {categories.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => {
              setSearching(false)
              setQuery('')
              setActiveCategory('')
            }}
            className={`rounded-full px-3 py-1.5 text-sm ${activeCategory === '' && !searching ? 'bg-plum-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            All
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setSearching(false)
                setQuery('')
                setActiveCategory(c.id)
              }}
              className={`rounded-full px-3 py-1.5 text-sm ${activeCategory === c.id ? 'bg-plum-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}

      {/* Composer */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <input aria-label="Discussion title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Start a discussion..."
          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none"
        />
        <textarea aria-label="Discussion body"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Share your thoughts..."
          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm min-h-[70px] focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none"
        />
        <div className="flex items-center justify-between gap-3">
          {categories.length > 0 ? (
            <select aria-label="Topic"
              value={composerCategory}
              onChange={(e) => setComposerCategory(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : (
            <span />
          )}
          <button
            onClick={submitPost}
            disabled={posting || !title.trim() || !content.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-4 py-2 text-sm font-semibold text-white hover:bg-plum-700 disabled:opacity-50"
          >
            {posting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Post
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-rose-600">{error}</p>}

      {/* Posts */}
      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : posts.length === 0 ? (
        <p className="text-sm text-slate-500">{searching ? 'No matching discussions.' : 'No posts yet. Be the first.'}</p>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              forumId={forumId}
              post={post}
              role={role}
              onChanged={() => load(activeCategory || undefined)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function PostCard({
  forumId,
  post,
  role,
  onChanged,
}: {
  forumId: string
  post: ForumPost
  role: 'OWNER' | 'MEMBER'
  onChanged: () => void
}) {
  const [liked, setLiked] = useState((post.likes?.length ?? 0) > 0)
  const [likeCount, setLikeCount] = useState(post.likeCount)
  const [showComments, setShowComments] = useState(false)
  const [commentText, setCommentText] = useState('')
  const commentRef = useRef<HTMLInputElement>(null)

  async function like() {
    // Optimistic.
    setLiked((v) => !v)
    setLikeCount((n) => (liked ? n - 1 : n + 1))
    try {
      await api.toggleLike(forumId, post.id)
    } catch {
      setLiked((v) => !v)
      setLikeCount((n) => (liked ? n + 1 : n - 1))
    }
  }

  async function comment() {
    if (!commentText.trim()) return
    await api.addComment(forumId, post.id, commentText)
    setCommentText('')
    onChanged()
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            {post.isPinned && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase text-plum-800 bg-plum-50 px-2 py-0.5 rounded">
                <Pin className="w-3 h-3" /> Pinned
              </span>
            )}
            {post.moderationStatus === 'PENDING' && (
              <span className="text-[11px] font-bold uppercase text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                Awaiting approval
              </span>
            )}
            {post.category && (
              <span className="text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded">{post.category.name}</span>
            )}
          </div>
          <h3 className="font-semibold text-slate-900">{post.title}</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {authorName(post.author)} · {timeAgo(post.createdAt)}
          </p>
        </div>
        {role === 'OWNER' && (
          <div className="flex items-center gap-1 shrink-0">
            {post.moderationStatus === 'PENDING' && (
              <button
                onClick={async () => {
                  await api.moderatePost(post.id, { approve: true })
                  onChanged()
                }}
                className="p-1.5 rounded-lg text-slate-500 hover:text-green-600 hover:bg-slate-100"
                title="Approve"
              >
                <Check className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={async () => {
                await api.moderatePost(post.id, { isPinned: !post.isPinned })
                onChanged()
              }}
              className={`p-1.5 rounded-lg hover:bg-slate-100 ${post.isPinned ? 'text-plum-600' : 'text-slate-500 hover:text-plum-600'}`}
              title={post.isPinned ? 'Unpin' : 'Pin'}
            >
              <Pin className="w-4 h-4" />
            </button>
            <button
              onClick={async () => {
                if (confirm('Delete this post?')) {
                  await api.deletePost(post.id)
                  onChanged()
                }
              }}
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-slate-100"
              title="Delete"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      <p className="text-sm text-slate-700 mt-3 whitespace-pre-line leading-relaxed">{post.content}</p>

      <div className="flex items-center gap-5 mt-4 text-slate-500">
        <button onClick={like} className={`flex items-center gap-1.5 text-sm ${liked ? 'text-rose-500' : 'hover:text-rose-500'}`}>
          <Heart className={`w-4 h-4 ${liked ? 'fill-rose-500' : ''}`} /> {likeCount}
        </button>
        <button onClick={() => setShowComments((v) => !v)} className="flex items-center gap-1.5 text-sm hover:text-plum-600">
          <MessageCircle className="w-4 h-4" /> {post.commentCount}
        </button>
        <button
          onClick={async () => {
            await api.repost(forumId, post.id)
            onChanged()
          }}
          className="flex items-center gap-1.5 text-sm hover:text-plum-600"
        >
          <Repeat2 className="w-4 h-4" /> {post.repostCount}
        </button>
      </div>

      {showComments && (
        <div className="mt-4 border-t border-slate-100 pt-4 space-y-3">
          {(post.comments ?? []).map((c) => (
            <div key={c.id} className="text-sm">
              <span className="font-medium text-slate-800">{authorName(c.author)}</span>{' '}
              <span className="text-slate-600">{c.content}</span>
            </div>
          ))}
          <div className="flex gap-2">
            <input aria-label="Comment"
              ref={commentRef}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && comment()}
              placeholder="Write a comment..."
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-plum-500 focus:ring-2 focus:ring-plum-200 outline-none"
            />
            <button onClick={comment} className="rounded-xl bg-plum-600 px-3 text-white hover:bg-plum-700" aria-label="Send comment">
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
