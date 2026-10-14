'use client'

/** Client fetchers for the coach-forum routes (management + participation). */

export class ForumApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'ForumApiError'
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new ForumApiError(res.status, body?.error ?? 'Something went wrong.')
  }
  return res.json() as Promise<T>
}

// Participation
export const fetchFeed = (forumId: string, categoryId?: string) =>
  req<{ posts: ForumPost[] }>(
    `/api/forums/${forumId}/posts${categoryId ? `?categoryId=${encodeURIComponent(categoryId)}` : ''}`
  )
export const createPost = (forumId: string, body: { title: string; content: string; categoryId?: string | null }) =>
  req<{ post: ForumPost }>(`/api/forums/${forumId}/posts`, { method: 'POST', body: JSON.stringify(body) })
export const addComment = (forumId: string, postId: string, content: string) =>
  req(`/api/forums/${forumId}/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ content }) })
export const toggleLike = (forumId: string, postId: string) =>
  req<{ liked: boolean }>(`/api/forums/${forumId}/posts/${postId}/like`, { method: 'POST' })
export const repost = (forumId: string, postId: string, comment = '') =>
  req(`/api/forums/${forumId}/posts/${postId}/repost`, { method: 'POST', body: JSON.stringify({ comment }) })
export const searchForum = (forumId: string, q: string) =>
  req<{ results: ForumPost[] }>(`/api/forums/${forumId}/search?q=${encodeURIComponent(q)}`)
export const autocompleteForum = (forumId: string, q: string) =>
  req<{ suggestions: { id: string; title: string }[] }>(
    `/api/forums/${forumId}/search?autocomplete=1&q=${encodeURIComponent(q)}`
  )

// Coach management
export const patchSettings = (body: Record<string, unknown>) =>
  req(`/api/coach/forum`, { method: 'PATCH', body: JSON.stringify(body) })
export const createCategory = (name: string, description?: string) =>
  req<{ category: ForumCategory }>(`/api/coach/forum/categories`, {
    method: 'POST',
    body: JSON.stringify({ name, description }),
  })
export const deleteCategory = (categoryId: string) =>
  req(`/api/coach/forum/categories/${categoryId}`, { method: 'DELETE' })
export const addMember = (email: string) =>
  req<{ member: ForumMember }>(`/api/coach/forum/members`, { method: 'POST', body: JSON.stringify({ email }) })
export const setMemberStatus = (userId: string, status: 'ACTIVE' | 'BANNED') =>
  req(`/api/coach/forum/members/${userId}`, { method: 'PATCH', body: JSON.stringify({ status }) })
export const removeMember = (userId: string) =>
  req(`/api/coach/forum/members/${userId}`, { method: 'DELETE' })
export const moderatePost = (postId: string, body: { approve?: boolean; isPinned?: boolean }) =>
  req(`/api/coach/forum/posts/${postId}`, { method: 'PATCH', body: JSON.stringify(body) })
export const deletePost = (postId: string) =>
  req(`/api/coach/forum/posts/${postId}`, { method: 'DELETE' })
export const fetchPending = () => req<{ posts: ForumPost[] }>(`/api/coach/forum/pending`)

// Shapes (loose; the server owns the source of truth).
export interface ForumAuthor {
  firstName: string | null
  lastName: string | null
}
export interface ForumComment {
  id: string
  content: string
  createdAt: string
  author: ForumAuthor
}
export interface ForumPost {
  id: string
  title: string
  content: string
  moderationStatus: string
  isPinned: boolean
  likeCount: number
  repostCount: number
  commentCount: number
  createdAt: string
  author: ForumAuthor
  category?: { id: string; name: string } | null
  comments?: ForumComment[]
  likes?: { id: string }[]
}
export interface ForumCategory {
  id: string
  name: string
  slug: string
  description: string | null
  sortOrder: number
}
export interface ForumMember {
  id: string
  status: 'ACTIVE' | 'BANNED'
  createdAt: string
  user: { id: string; firstName: string | null; lastName: string | null; email: string }
}

export function authorName(a: ForumAuthor): string {
  const first = a.firstName?.trim()
  const last = a.lastName?.trim()?.[0]
  if (first) return last ? `${first} ${last}.` : first
  return 'Member'
}
